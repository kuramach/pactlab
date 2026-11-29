import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Res } from '@nestjs/common';
import { chooseMoveBodySchema, dealParamsSchema, editPackBodySchema, setPostureBodySchema, type ChooseMoveBody, type EditPackBody, type SetPostureBody } from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import type { FastifyReply } from 'fastify';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import { SellerService } from './seller.service';

type DealParams = { dealId: string };

/** Seller success (T-196): price guidance, the justification pack and the sell-fast posture. Seller-confidential. */
@Controller('v1/deals/:dealId/seller')
export class SellerController {
  constructor(@Inject(SellerService) private readonly service: SellerService) {}

  @Get()
  view(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams) {
    return this.service.view(tenant, params.dealId, requestId);
  }

  @Post('guidance/run')
  @HttpCode(200)
  run(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams) {
    return this.service.run(tenant, params.dealId, requestId);
  }

  @Put('posture')
  posture(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams, @Body(new ZodValidationPipe(setPostureBodySchema)) body: SetPostureBody) {
    return this.service.setPosture(tenant, params.dealId, body, requestId);
  }

  @Post('position')
  @HttpCode(201)
  choose(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams, @Body(new ZodValidationPipe(chooseMoveBodySchema)) body: ChooseMoveBody) {
    return this.service.choose(tenant, params.dealId, body.moveKey, requestId);
  }

  @Post('pack')
  @HttpCode(201)
  draft(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams) {
    return this.service.draftPack(tenant, params.dealId, requestId);
  }

  @Put('pack')
  edit(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams, @Body(new ZodValidationPipe(editPackBodySchema)) body: EditPackBody) {
    return this.service.editPack(tenant, params.dealId, body, requestId);
  }

  @Get('pack/export')
  async export(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(dealParamsSchema)) params: DealParams, @Res() reply: FastifyReply): Promise<void> {
    const { bytes, fileName } = await this.service.exportPack(tenant, params.dealId, requestId);
    await reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `attachment; filename="${fileName}"`)
      .header('cache-control', 'private, no-store')
      .send(Buffer.from(bytes));
  }
}
