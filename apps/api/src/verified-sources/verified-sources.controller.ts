import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  completeBankLinkBodySchema,
  connectBankBodySchema,
  startBankLinkBodySchema,
  type CompleteBankLinkBody,
  type ConnectBankBody,
  type StartBankLinkBody,
  connectQuickBooksBodySchema,
  disclosureQuerySchema,
  disclosureReleaseBodySchema,
  quickBooksCallbackBodySchema,
  startQuickBooksConsentBodySchema,
  recordNdaBodySchema,
  verifiedSourceConnectionParamsSchema,
  verifiedSourceParamsSchema,
  type ConnectQuickBooksBody,
  type DisclosureQuery,
  type DisclosureReleaseBody,
  type QuickBooksCallbackBody,
  type RecordNdaBody,
  type StartQuickBooksConsentBody,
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
