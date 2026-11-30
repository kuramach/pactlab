import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  connectHubSpotBodySchema,
  connectNetSuiteBodySchema,
  connectQuickBooksBodySchema,
  connectSalesforceBodySchema,
  connectXeroBodySchema,
  disclosureQuerySchema,
  disclosureReleaseBodySchema,
  quickBooksCallbackBodySchema,
  startQuickBooksConsentBodySchema,
  startRinseQuickBooksConsentBodySchema,
  recordNdaBodySchema,
  verifiedSourceConnectionParamsSchema,
  verifiedSourceParamsSchema,
  type ConnectHubSpotBody,
  type ConnectNetSuiteBody,
  type ConnectQuickBooksBody,
  type ConnectSalesforceBody,
  type ConnectXeroBody,
  type DisclosureQuery,
  type DisclosureReleaseBody,
  type QuickBooksCallbackBody,
  type RecordNdaBody,
  type StartQuickBooksConsentBody,
  type StartRinseQuickBooksConsentBody,
} from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import { AllowUnscoped, NoDemo, Public, type Principal } from '../auth/auth.guard';
import { CurrentPrincipal } from '../auth/principal.decorator';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import { VerifiedSourcesService } from './verified-sources.service';

type DealParams = { dealId: string };
type ConnectionParams = DealParams & { connectionId: string };

/** Verified source extraction (T-200, ADR 0078): seller-granted, server-to-server pulls, forensics and staged disclosure. */
@Controller('v1/deals/:dealId/verified-sources')
export class VerifiedSourcesController {
  constructor(@Inject(VerifiedSourcesService) private readonly service: VerifiedSourcesService) {}

  @Get()
  list(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
  ) {
    return this.service.list(tenant, params.dealId, requestId);
  }

  @Post('quickbooks')
  @HttpCode(201)
  connect(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(connectQuickBooksBodySchema)) body: ConnectQuickBooksBody,
  ) {
    return this.service.connect(tenant, params.dealId, body, requestId);
  }

  /** A synthetic Xero organisation (T-200e); live Xero consent is T-200j. */
  @Post('xero')
  @HttpCode(201)
  connectXero(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(connectXeroBodySchema)) body: ConnectXeroBody,
  ) {
    return this.service.connectXero(tenant, params.dealId, body, requestId);
  }

  /** A synthetic NetSuite account (T-200f); live NetSuite consent is T-200k. */
  @Post('netsuite')
  @HttpCode(201)
  connectNetSuite(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(connectNetSuiteBodySchema)) body: ConnectNetSuiteBody,
  ) {
    return this.service.connectNetSuite(tenant, params.dealId, body, requestId);
  }

  /** A synthetic HubSpot portal (T-200g); live CRM consent is T-200l. */
  @Post('hubspot')
  @HttpCode(201)
  connectHubSpot(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(connectHubSpotBodySchema)) body: ConnectHubSpotBody,
  ) {
    return this.service.connectHubSpot(tenant, params.dealId, body, requestId);
  }

  /** A synthetic Salesforce org (T-200g); live CRM consent is T-200l. */
  @Post('salesforce')
  @HttpCode(201)
  connectSalesforce(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(connectSalesforceBodySchema)) body: ConnectSalesforceBody,
  ) {
    return this.service.connectSalesforce(tenant, params.dealId, body, requestId);
  }

  /** The seller's consent at Intuit: returns Intuit's sign-in page (opened in the browser, or the system browser from Rinse). */
  @Post('quickbooks/start')
  start(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(startQuickBooksConsentBodySchema)) body: StartQuickBooksConsentBody,
  ) {
    return this.service.startConsent(tenant, params.dealId, body, requestId);
  }

  @Post('nda')
  @HttpCode(201)
  nda(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(recordNdaBodySchema)) body: RecordNdaBody,
  ) {
    return this.service.recordNda(tenant, params.dealId, body, requestId);
  }

  @Post(':connectionId/pull')
  pull(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceConnectionParamsSchema)) params: ConnectionParams,
  ) {
    return this.service.pull(tenant, params.dealId, params.connectionId, requestId);
  }

  @Post(':connectionId/revoke')
  revoke(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceConnectionParamsSchema)) params: ConnectionParams,
  ) {
    return this.service.revoke(tenant, params.dealId, params.connectionId, requestId);
  }

  @Post(':connectionId/forensics')
  forensics(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceConnectionParamsSchema)) params: ConnectionParams,
  ) {
    return this.service.runForensics(tenant, params.dealId, params.connectionId, requestId);
  }

  @Get(':connectionId/disclosure')
  disclosure(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceConnectionParamsSchema)) params: ConnectionParams,
    @Query(new ZodValidationPipe(disclosureQuerySchema)) query: DisclosureQuery,
  ) {
    return this.service.disclosure(tenant, params.dealId, params.connectionId, query, requestId);
  }

  @Post(':connectionId/releases')
  @HttpCode(201)
  release(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceConnectionParamsSchema)) params: ConnectionParams,
    @Body(new ZodValidationPipe(disclosureReleaseBodySchema)) body: DisclosureReleaseBody,
  ) {
    return this.service.release(tenant, params.dealId, params.connectionId, body, requestId);
  }
}

/**
 * Intuit's one registered callback (T-200b): the web app relays `code`, `state` and `realmId` here
 * server-side, under the seller's own session. The signed state names the pact.
 */
@Controller('v1/verified-source-sign-ins/quickbooks')
export class VerifiedSourceSignInsController {
  constructor(@Inject(VerifiedSourcesService) private readonly service: VerifiedSourcesService) {}

  @Post('callback')
  callback(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Body(new ZodValidationPipe(quickBooksCallbackBodySchema)) body: QuickBooksCallbackBody,
  ) {
    return this.service.completeConsent(tenant, body, requestId);
  }
}

/**
 * Pactlab Rinse (T-200i, ADR 0078 §2): a bound preparer connects the seller's QuickBooks from the desktop.
 * Start runs under the preparer's own session (they hold no membership in the pact's organization); the
 * callback is relayed by the Rinse callback page, signed out: the signed state is its authentication.
 */
@Controller('v1/rinse/verified-sources/quickbooks')
export class RinseVerifiedSourcesController {
  constructor(@Inject(VerifiedSourcesService) private readonly service: VerifiedSourcesService) {}

  @AllowUnscoped()
  @NoDemo()
  @Post('start')
  @HttpCode(200)
  start(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(startRinseQuickBooksConsentBodySchema)) body: StartRinseQuickBooksConsentBody) {
    return this.service.startRinseConsent(principal.sessionId, principal.subject, body.bindingId);
  }

  @Public()
  @Post('callback')
  @HttpCode(200)
  callback(@RequestId() requestId: string, @Body(new ZodValidationPipe(quickBooksCallbackBodySchema)) body: QuickBooksCallbackBody) {
    return this.service.completeRinseConsent(body, requestId);
  }
}
