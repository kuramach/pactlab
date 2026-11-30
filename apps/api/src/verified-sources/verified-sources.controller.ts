import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  connectHubSpotBodySchema,
  connectNetSuiteBodySchema,
  connectQuickBooksBodySchema,
  connectSalesforceBodySchema,
  connectXeroBodySchema,
  disclosureQuerySchema,
  disclosureReleaseBodySchema,
  netSuiteCallbackBodySchema,
  quickBooksCallbackBodySchema,
  startNetSuiteConsentBodySchema,
  startQuickBooksConsentBodySchema,
  cancelXeroChoiceBodySchema,
  chooseXeroOrganisationBodySchema,
  startXeroConsentBodySchema,
  xeroCallbackBodySchema,
  xeroChoiceQuerySchema,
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
  type NetSuiteCallbackBody,
  type QuickBooksCallbackBody,
  type RecordNdaBody,
  type StartNetSuiteConsentBody,
  type StartQuickBooksConsentBody,
  type CancelXeroChoiceBody,
  type ChooseXeroOrganisationBody,
  type StartXeroConsentBody,
  type XeroCallbackBody,
  type XeroChoiceQuery,
} from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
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

  /** A synthetic Xero organisation (T-200e); a live one through `xero/start` (T-200j). */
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

  /** A synthetic NetSuite account (T-200f); a live account connects through `netsuite/start` (T-200k). */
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

  /** The seller's consent at NetSuite (T-200k): returns NetSuite's sign-in page, with a PKCE challenge. */
  @Post('netsuite/start')
  startNetSuite(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(startNetSuiteConsentBodySchema)) body: StartNetSuiteConsentBody,
  ) {
    return this.service.startNetSuiteConsent(tenant, params.dealId, body, requestId);
  }

  /** The seller's consent at Xero (T-200j): returns Xero's sign-in page, as for QuickBooks. */
  @Post('xero/start')
  startXero(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(startXeroConsentBodySchema)) body: StartXeroConsentBody,
  ) {
    return this.service.startXeroConsent(tenant, params.dealId, body, requestId);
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
 * The providers' registered callbacks: the web app relays what the provider appended here server-side,
 * under the seller's own session. The signed state names the pact.
 */
@Controller('v1/verified-source-sign-ins')
export class VerifiedSourceSignInsController {
  constructor(@Inject(VerifiedSourcesService) private readonly service: VerifiedSourcesService) {}

  /** Intuit (T-200b): `code`, `state` and `realmId`. */
  @Post('quickbooks/callback')
  callback(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Body(new ZodValidationPipe(quickBooksCallbackBodySchema)) body: QuickBooksCallbackBody,
  ) {
    return this.service.completeConsent(tenant, body, requestId);
  }

  /** NetSuite (T-200k): `code`, `state` and `company`, the account id. */
  @Post('netsuite/callback')
  netSuiteCallback(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Body(new ZodValidationPipe(netSuiteCallbackBodySchema)) body: NetSuiteCallbackBody,
  ) {
    return this.service.completeNetSuiteConsent(tenant, body, requestId);
  }
}

/**
 * Xero's one registered callback (T-200j): the web app relays `code` and `state` here server-side, under the
 * seller's own session. When the grant reaches several organisations the seller picks one through `choices`
 * and `choose`, or leaves with `cancel`; the signed choice names the pact.
 */
@Controller('v1/verified-source-sign-ins/xero')
export class XeroSignInsController {
  constructor(@Inject(VerifiedSourcesService) private readonly service: VerifiedSourcesService) {}

  @Post('callback')
  callback(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Body(new ZodValidationPipe(xeroCallbackBodySchema)) body: XeroCallbackBody,
  ) {
    return this.service.completeXeroConsent(tenant, body, requestId);
  }

  @Get('choices')
  choices(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Query(new ZodValidationPipe(xeroChoiceQuerySchema)) query: XeroChoiceQuery,
  ) {
    return this.service.xeroOrganisationChoice(tenant, query, requestId);
  }

  @Post('choose')
  choose(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Body(new ZodValidationPipe(chooseXeroOrganisationBodySchema)) body: ChooseXeroOrganisationBody,
  ) {
    return this.service.chooseXeroOrganisation(tenant, body, requestId);
  }

  @Post('cancel')
  cancel(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Body(new ZodValidationPipe(cancelXeroChoiceBodySchema)) body: CancelXeroChoiceBody,
  ) {
    return this.service.cancelXeroChoice(tenant, body, requestId);
  }
}
