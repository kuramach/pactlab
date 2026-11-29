import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { dealParamsSchema, waiveItemBodySchema, withdrawWaiverBodySchema, type WaiveItemBody, type WithdrawWaiverBody } from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import { ConfirmationService } from './confirmation.service';

type DealParams = { dealId: string };

/** Buyer protection at close (T-197): the confirmation pass and the closing checklist. Buyer-confidential. */
@Controller('v1/deals/:dealId/confirmation')
export class ConfirmationController {
  constructor(@Inject(ConfirmationService) private readonly service: ConfirmationService) {}

  @Get()
  view(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams) {
    return this.service.view(tenant, params.dealId, requestId);
  }

  @Post('run')
  @HttpCode(200)
  run(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams) {
    return this.service.run(tenant, params.dealId, requestId);
  }

  @Post('waivers')
  @HttpCode(201)
  waive(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams, @Body(new ZodValidationPipe(waiveItemBodySchema)) body: WaiveItemBody) {
    return this.service.waive(tenant, params.dealId, body, requestId);
  }

  @Post('waivers/withdraw')
  @HttpCode(200)
  withdraw(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams, @Body(new ZodValidationPipe(withdrawWaiverBodySchema)) body: WithdrawWaiverBody) {
    return this.service.withdraw(tenant, params.dealId, body.itemKey, requestId);
  }
}
