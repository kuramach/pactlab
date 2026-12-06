import { Controller, Get, Header, HttpException, Inject, Req } from '@nestjs/common';
import type { PublicConnectorStatus } from '@pactlab/contracts';
import type { FastifyRequest } from 'fastify';
import { Public } from '../auth/auth.guard';
import { rateLimitAddress } from '../email-login/client-address';
import { SlidingWindowLimiter } from '../support-chat/rate-limit';

export const CONNECTOR_STATUS = Symbol('CONNECTOR_STATUS');

/** Generous for a build that reads it once, tight enough that it cannot be hammered. */
const PER_MINUTE = 30;

/**
 * Which connectors Pactlab can connect today (T-214j), for the marketing site's build and the app: no sign-in, cached
 * for five minutes like the public price books, and rate-limited per client address. Only yes or no per connector.
 */
@Controller('v1/public/connectors')
export class ConnectorStatusController {
  private readonly limiter = new SlidingWindowLimiter(PER_MINUTE, 60_000);

  constructor(@Inject(CONNECTOR_STATUS) private readonly status: PublicConnectorStatus) {}

  @Public()
  @Get('status')
  @Header('Cache-Control', 'public, max-age=300')
  read(@Req() request: FastifyRequest): PublicConnectorStatus {
    if (!this.limiter.allow(rateLimitAddress(request))) throw new HttpException({ code: 'RATE_LIMITED' }, 429);
    return this.status;
  }
}

/**
 * The same answer for the signed-in app (the Collect step, T-214j): its server calls from one address for everyone,
 * so it reads this route, behind sign-in, rather than the per-address limit of the public one.
 */
@Controller('v1/connectors')
export class SignedInConnectorStatusController {
  constructor(@Inject(CONNECTOR_STATUS) private readonly status: PublicConnectorStatus) {}

  @Get('status')
  read(): PublicConnectorStatus {
    return this.status;
  }
}
