import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { dealParamsSchema } from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import {
  approvalParamsSchema,
  approveSchema,
  historyStartSchema,
  metricsQuerySchema,
  reconcileSchema,
  type ApproveCommand,
  type HistoryStartCommand,
  type MetricsQuery,
  type ReconcileCommand,
} from './metrics.schemas';
import { MetricsService } from './metrics.service';

@Controller('v1/deals/:dealId/metrics')
export class MetricsController {
  constructor(@Inject(MetricsService) private readonly service: MetricsService) {}

  @Get('summary')
  async summary(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Query(new ZodValidationPipe(metricsQuerySchema)) query: MetricsQuery,
  ) {
    return this.service.summary(tenant, params.dealId, query.asOf, requestId);
  }

  /** The deal's pack metrics (labelled figures with formulas); empty for the software pack. */
  @Get('pack')
  async pack(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
  ) {
    return this.service.packMetrics(tenant, params.dealId, requestId);
  }

  /** The pricing-model lens's ARR decomposition (T-219); null with the lens off. Buyer side, like every metric. */
  @Get('pricing-model')
  async pricingModel(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
  ) {
    return { pricingModel: await this.service.pricingModel(tenant, params.dealId, requestId) };
  }

  /** The year the business started (T-185): the pact never asks for years before it. Deal lead or analyst; audited. */
  @Put('history-start')
  async historyStart(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Body(new ZodValidationPipe(historyStartSchema)) body: HistoryStartCommand,
  ) {
    return this.service.setHistoryStart(tenant, params.dealId, body.year, requestId);
  }

  @Get('cohorts')
  async cohorts(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Query(new ZodValidationPipe(metricsQuerySchema)) query: MetricsQuery,
  ) {
    return this.service.cohorts(tenant, params.dealId, query.asOf, requestId);
  }

  @Post('reconcile')
  @HttpCode(200)
  async reconcile(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Body(new ZodValidationPipe(reconcileSchema)) body: ReconcileCommand,
  ) {
    return this.service.reconcile(tenant, params.dealId, body.asOf, requestId);
  }

  @Post('reconcile/:reconciliationId/approve')
  @HttpCode(200)
  async approve(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(approvalParamsSchema))
    params: { dealId: string; reconciliationId: string },
    @Body(new ZodValidationPipe(approveSchema)) body: ApproveCommand,
  ) {
    return this.service.approve(tenant, params.dealId, params.reconciliationId, body, requestId);
  }
}
