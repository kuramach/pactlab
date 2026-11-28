import { Body, Controller, Get, Inject, Put, UnauthorizedException } from '@nestjs/common';
import { setLocaleBodySchema, workingLanguageOf, type MyLocaleView, type SetLocaleBody } from '@pactlab/contracts';
import { readerLanguage, type PrismaClient } from '@pactlab/db';
import type { TenantContext } from '@pactlab/domain';
import { AllowUnscoped, type Principal } from '../auth/auth.guard';
import { CurrentPrincipal } from '../auth/principal.decorator';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import { PRISMA } from '../tokens';
import type { MeResponse } from './me.schemas';
import { MeService } from './me.service';

@Controller('v1/me')
export class MeController {
  constructor(
    @Inject(MeService) private readonly meService: MeService,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
  ) {}

  /** The caller and their organizations. Accepts tokens issued before an organization is picked. */
  @AllowUnscoped()
  @Get()
  async get(@CurrentPrincipal() principal: Principal): Promise<MeResponse> {
    const me = await this.meService.resolve(principal.subject, principal.issuer);
    if (!me) throw new UnauthorizedException();
    return principal.demo ? { ...me, demo: true } : me;
  }

  /**
   * The caller's own language (T-172b), so it follows them across devices; null follows the organization's default.
   * Written for the signed-in person only, by the database (never a user id from the request), and audited.
   */
  @Put('locale')
  async setLocale(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Body(new ZodValidationPipe(setLocaleBodySchema)) body: SetLocaleBody): Promise<MyLocaleView> {
    return { locale: workingLanguageOf(await readerLanguage.setOwn(this.prisma, tenant, body.locale, requestId)) };
  }
}
