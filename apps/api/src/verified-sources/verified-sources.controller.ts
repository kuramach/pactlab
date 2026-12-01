import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  connectPropertyManagementBodySchema,
  completeBankLinkBodySchema,
  connectBankBodySchema,
  startBankLinkBodySchema,
  type CompleteBankLinkBody,
  type ConnectBankBody,
  type StartBankLinkBody,
  connectHubSpotBodySchema,
  connectNetSuiteBodySchema,
  connectQuickBooksBodySchema,
  connectSalesforceBodySchema,
  connectXeroBodySchema,
  crmCallbackBodySchema,
  startCrmConsentBodySchema,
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
  startRinseQuickBooksConsentBodySchema,
  recordNdaBodySchema,
  verifiedSourceConnectionParamsSchema,
  verifiedSourceParamsSchema,
  type ConnectPropertyManagementBody,
  type ConnectHubSpotBody,
  type ConnectNetSuiteBody,
  type ConnectQuickBooksBody,
  type ConnectSalesforceBody,
  type ConnectXeroBody,
  type CrmCallbackBody,
  type StartCrmConsentBody,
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

  /** A property-management system (T-201): Buildium's synthetic accounts until the live adapter is verified. */
  @Post('buildium')
  @HttpCode(201)
  connectBuildium(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(connectPropertyManagementBodySchema)) body: ConnectPropertyManagementBody,
  ) {
    return this.service.connectPropertyManagement(tenant, params.dealId, body, requestId);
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

  /** A synthetic HubSpot portal (T-200g); a live portal connects through `hubspot/start` (T-200l). */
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

  /** A synthetic Salesforce org (T-200g); a live org connects through `salesforce/start` (T-200l). */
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

  /** The seller's consent at HubSpot (T-200l): returns HubSpot's sign-in page. */
  @Post('hubspot/start')
  startHubSpot(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(startCrmConsentBodySchema)) body: StartCrmConsentBody,
  ) {
    return this.service.startHubSpotConsent(tenant, params.dealId, body, requestId);
  }

  /** The seller's consent at Salesforce (T-200l): returns Salesforce's sign-in page, with a PKCE challenge. */
  @Post('salesforce/start')
  startSalesforce(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(startCrmConsentBodySchema)) body: StartCrmConsentBody,
  ) {
    return this.service.startSalesforceConsent(tenant, params.dealId, body, requestId);
  }

  /** A synthetic bank (fixture mode): connected and pulled at once. */
  @Post('bank')
  @HttpCode(201)
  connectBank(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(connectBankBodySchema)) body: ConnectBankBody,
  ) {
    return this.service.connectBank(tenant, params.dealId, body, requestId);
  }

  /** The seller's own bank: Plaid's Link token for the seller's browser. */
  @Post('bank/start')
  startBank(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(startBankLinkBodySchema)) body: StartBankLinkBody,
  ) {
    return this.service.startBankLink(tenant, params.dealId, body, requestId);
  }

  /** Link finished in the seller's browser: its public token, exchanged server side. */
  @Post('bank/complete')
  @HttpCode(201)
  completeBank(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(completeBankLinkBodySchema)) body: CompleteBankLinkBody,
  ) {
    return this.service.completeBankLink(tenant, params.dealId, body, requestId);
  }

  /** The buyer side compares the bank with the ledger and with Stripe, by quarter. */
  @Post('triangulate')
  triangulate(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
  ) {
    return this.service.runTriangulation(tenant, params.dealId, requestId);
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

  @Get(':connectionId/property-disclosure')
  propertyDisclosure(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceConnectionParamsSchema)) params: ConnectionParams,
  ) {
    return this.service.propertyDisclosure(tenant, params.dealId, params.connectionId, requestId);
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

  /** HubSpot (T-200l): `code` and `state`. */
  @Post('hubspot/callback')
  hubSpotCallback(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Body(new ZodValidationPipe(crmCallbackBodySchema)) body: CrmCallbackBody,
  ) {
    return this.service.completeHubSpotConsent(tenant, body, requestId);
  }

  /** Salesforce (T-200l): `code` and `state`. */
  @Post('salesforce/callback')
  salesforceCallback(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Body(new ZodValidationPipe(crmCallbackBodySchema)) body: CrmCallbackBody,
  ) {
    return this.service.completeSalesforceConsent(tenant, body, requestId);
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
