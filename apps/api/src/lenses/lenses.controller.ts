import { Body, Controller, Get, Inject, Param, Put, Query } from '@nestjs/common';
import {
  dealLensOverrideBodySchema,
  dealLensParamsSchema,
  dealParamsSchema,
  lensesQuerySchema,
  orgLensDefaultBodySchema,
  orgLensDefaultParamsSchema,
  type DealLensOverrideBody,
  type OrgLensDefaultBody,
} from '@pactlab/contracts';
import type { CompanyType, TenantContext } from '@pactlab/domain';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import { LensesService } from './lenses.service';

/** The organization's lens defaults by company type (T-218): org standards are pact defaults. */
@Controller('v1/organization/lenses')
export class OrganizationLensesController {
  constructor(@Inject(LensesService) private readonly service: LensesService) {}

  @Get()
  list(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Query(new ZodValidationPipe(lensesQuerySchema)) query: { companyType?: CompanyType }) {
    return this.service.orgDefaults(tenant, query.companyType, requestId);
  }

  @Put(':companyType/:lensId')
  set(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(orgLensDefaultParamsSchema)) params: { companyType: CompanyType; lensId: string },
    @Body(new ZodValidationPipe(orgLensDefaultBodySchema)) body: OrgLensDefaultBody,
  ) {
    return this.service.setOrgDefault(tenant, params.companyType, params.lensId, body.enabled, requestId);
  }
}

/** A pact's lens selection and its overrides (T-218). Own side only. */
@Controller('v1/deals/:dealId/lenses')
export class DealLensesController {
  constructor(@Inject(LensesService) private readonly service: LensesService) {}

  @Get()
  list(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string }) {
    return this.service.pact(tenant, params.dealId, requestId);
  }

  @Put(':lensId')
  override(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealLensParamsSchema)) params: { dealId: string; lensId: string },
    @Body(new ZodValidationPipe(dealLensOverrideBodySchema)) body: DealLensOverrideBody,
  ) {
    return this.service.override(tenant, params.dealId, params.lensId, body, requestId);
  }
}
