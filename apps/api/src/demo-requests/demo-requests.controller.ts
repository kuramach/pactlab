import { Body, Controller, Get, HttpCode, Inject, Post, Query, Req } from '@nestjs/common';
import { demoRequestSchema, pageQuerySchema, type DemoRequestBody } from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { Public } from '../auth/auth.guard';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { rateLimitAddress } from '../email-login/client-address';
import { DemoRequestsService } from './demo-requests.service';

/** The website's Book a demo form (T-214g), signed out. The answer is the same whether or not it was stored. */
@Controller('v1/demo-requests')
export class DemoRequestsController {
  constructor(@Inject(DemoRequestsService) private readonly requests: DemoRequestsService) {}

  /** 202 "received". */
  @Public()
  @Post()
  @HttpCode(202)
  request(@Body(new ZodValidationPipe(demoRequestSchema)) body: DemoRequestBody, @Req() request: FastifyRequest) {
    return this.requests.request(body, rateLimitAddress(request));
  }
}

/** Book a demo requests in the operator console (T-214g). */
@Controller('v1/admin/demo-requests')
export class DemoRequestsAdminController {
  constructor(@Inject(DemoRequestsService) private readonly requests: DemoRequestsService) {}

  @Get()
  page(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(pageQuerySchema.strict())) query: z.infer<typeof pageQuerySchema>) {
    return this.requests.page(tenant, query);
  }
}
