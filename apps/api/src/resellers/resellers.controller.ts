import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import {
  acceptAgreementSchema,
  claimResellerSchema,
  createRegistrationSchema,
  decideRegistrationSchema,
  decideResellerApplicationSchema,
  pageQuerySchema,
  partnerCodeSchema,
  payoutRequestSchema,
  reassignCustomerSchema,
  registrationParamsSchema,
  registrationsQuerySchema,
  resellerApplicationParamsSchema,
  resellerApplicationSchema,
  resellerApplicationsQuerySchema,
  resellerParamsSchema,
  resellerStandingSchema,
  RESELLER_LANGUAGES,
  type ResellerApplicationInput,
  type ResellerLanguageValue,
} from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { NoDemo, Public, RecentSignIn } from '../auth/auth.guard';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { rateLimitAddress } from '../email-login/client-address';
import { ResellersService } from './resellers.service';

const page = new ZodValidationPipe(pageQuerySchema);
type PageQuery = z.infer<typeof pageQuerySchema>;
const statementQuery = z.strictObject({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() });
const agreementQuery = z.strictObject({ locale: z.enum(RESELLER_LANGUAGES).optional() });

/** The public application on /resellers (Part 4). Always "received"; rate-limited per address. */
@Controller('v1/public/resellers')
export class ResellerApplicationController {
  constructor(@Inject(ResellersService) private readonly service: ResellersService) {}

  @Public()
  @Post('applications')
  @HttpCode(202)
  apply(@Body(new ZodValidationPipe(resellerApplicationSchema)) body: ResellerApplicationInput, @Req() request: FastifyRequest) {
    return this.service.apply(body, rateLimitAddress(request));
  }
}

/** The reseller's own console (Part 3). Every route is 403 to anyone who is not a reseller. */
@Controller('v1/reseller')
export class ResellerPortalController {
  constructor(@Inject(ResellersService) private readonly service: ResellersService) {}

  @NoDemo()
  @Post('claim')
  @HttpCode(200)
  claim(@Tenant() tenant: TenantContext, @Body(new ZodValidationPipe(claimResellerSchema)) body: { token: string }) {
    return this.service.claim(tenant, body.token);
  }

  @Get()
  portal(@Tenant() tenant: TenantContext) {
    return this.service.portal(tenant);
  }

  @Get('customers')
  customers(@Tenant() tenant: TenantContext, @Query(page) query: PageQuery) {
    return this.service.customers(tenant, query);
  }

  @Get('statement')
  statement(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(statementQuery)) query: z.infer<typeof statementQuery>) {
    return this.service.statement(tenant, query.period ?? null);
  }

  @Get('payouts')
  payouts(@Tenant() tenant: TenantContext) {
    return this.service.payouts(tenant);
  }

  @NoDemo()
  @RecentSignIn()
  @Post('payouts')
  @HttpCode(201)
  payout(@Tenant() tenant: TenantContext, @Body(new ZodValidationPipe(payoutRequestSchema)) body: { currency: string }) {
    return this.service.payout(tenant, body.currency);
  }

  @Get('activity')
  activity(@Tenant() tenant: TenantContext, @Query(page) query: PageQuery) {
    return this.service.events(tenant, query);
  }

  @Get('agreement')
  agreement(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(agreementQuery)) query: z.infer<typeof agreementQuery>) {
    return this.service.agreement(tenant, query.locale ?? null);
  }

  @Post('agreement')
  @HttpCode(200)
  accept(@Tenant() tenant: TenantContext, @Body(new ZodValidationPipe(acceptAgreementSchema)) body: { locale: ResellerLanguageValue; version: number }) {
    return this.service.accept(tenant, body.locale, body.version);
  }

  @Get('registrations')
  registrations(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(registrationsQuerySchema)) query: z.infer<typeof registrationsQuerySchema>) {
    return this.service.registrations(tenant, query);
  }

  @Post('registrations')
  @HttpCode(201)
  register(@Tenant() tenant: TenantContext, @Body(new ZodValidationPipe(createRegistrationSchema)) body: z.infer<typeof createRegistrationSchema>) {
    return this.service.register(tenant, body);
  }

  @NoDemo()
  @RecentSignIn()
  @Post('connect')
  @HttpCode(200)
  connect(@Tenant() tenant: TenantContext) {
    return this.service.connectStart(tenant);
  }

  @Post('connect/refresh')
  @HttpCode(200)
  refresh(@Tenant() tenant: TenantContext) {
    return this.service.connectRefresh(tenant);
  }

  /** Local runs and tests only: finish the fixture's Stripe Connect onboarding. */
  @NoDemo()
  @Post('connect/fixture-complete')
  @HttpCode(200)
  fixtureComplete(@Tenant() tenant: TenantContext) {
    return this.service.fixtureCompleteOnboarding(tenant);
  }
}

/** A customer's side: the partner code at checkout or on the billing page (Part 1). */
@Controller('v1/billing/partner')
export class ResellerCustomerController {
  constructor(@Inject(ResellersService) private readonly service: ResellersService) {}

  @Get()
  view(@Tenant() tenant: TenantContext) {
    return this.service.customerView(tenant.organizationId);
  }

  @NoDemo()
  @Post()
  @HttpCode(200)
  async enter(@Tenant() tenant: TenantContext, @Body(new ZodValidationPipe(partnerCodeSchema)) body: { code: string }) {
    if (tenant.organizationRole !== 'ORG_OWNER' && tenant.organizationRole !== 'ORG_ADMIN') throw new ForbiddenException();
    const outcome = await this.service.attribute(tenant.organizationId, body.code, tenant.userId);
    return { outcome, ...(await this.service.customerView(tenant.organizationId)) };
  }
}

/** Program ops in the operator console (Part 5). */
@Controller('v1/admin/resellers')
export class ResellerAdminController {
  constructor(@Inject(ResellersService) private readonly service: ResellersService) {}

  @Get()
  list(@Tenant() tenant: TenantContext, @Query(page) query: PageQuery) {
    return this.service.resellerList(tenant, query);
  }

  @Get('applications')
  applications(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(resellerApplicationsQuerySchema)) query: z.infer<typeof resellerApplicationsQuerySchema>) {
    return this.service.applications(tenant, query);
  }

  @Post('applications/:applicationId/decide')
  @HttpCode(200)
  decide(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(resellerApplicationParamsSchema)) params: { applicationId: string }, @Body(new ZodValidationPipe(decideResellerApplicationSchema)) body: z.infer<typeof decideResellerApplicationSchema>) {
    return this.service.decide(tenant, params.applicationId, body.decision, body.note);
  }

  @Get('registrations')
  registrations(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(registrationsQuerySchema)) query: z.infer<typeof registrationsQuerySchema>) {
    return this.service.registrationsForOperators(tenant, query);
  }

  @Post('registrations/:registrationId/decide')
  @HttpCode(200)
  decideRegistration(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(registrationParamsSchema)) params: { registrationId: string }, @Body(new ZodValidationPipe(decideRegistrationSchema)) body: { approve: boolean }) {
    return this.service.decideRegistration(tenant, params.registrationId, body.approve);
  }

  @Get('flags')
  flags(@Tenant() tenant: TenantContext, @Query(page) query: PageQuery) {
    return this.service.flags(tenant, query);
  }

  @Post('reassign')
  @HttpCode(200)
  reassign(@Tenant() tenant: TenantContext, @Body(new ZodValidationPipe(reassignCustomerSchema)) body: z.infer<typeof reassignCustomerSchema>) {
    return this.service.reassign(tenant, body);
  }

  @Post(':resellerId/standing')
  @HttpCode(200)
  standing(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(resellerParamsSchema)) params: { resellerId: string }, @Body(new ZodValidationPipe(resellerStandingSchema)) body: z.infer<typeof resellerStandingSchema>) {
    return this.service.setStanding(tenant, params.resellerId, body.standing);
  }
}
