import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  connectPropertyManagementBodySchema,
  connectQuickBooksBodySchema,
  disclosureReleaseBodySchema,
  recordNdaBodySchema,
  verifiedSourceConnectionParamsSchema,
  verifiedSourceParamsSchema,
  type ConnectPropertyManagementBody,
  type ConnectQuickBooksBody,
  type DisclosureReleaseBody,
  type RecordNdaBody,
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
  ) {
    return this.service.disclosure(tenant, params.dealId, params.connectionId, requestId);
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
