import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Res } from '@nestjs/common';
import {
  burnReserveBodySchema,
  pageQuerySchema,
  seatAdvisorBodySchema,
  stepEntryBodySchema,
  structuringAdvisorParamsSchema,
  structuringDocumentBodySchema,
  structuringDocumentParamsSchema,
  structuringParamsSchema,
  structuringStepParamsSchema,
  structuringTrackParamsSchema,
  type BurnReserveBody,
  type PageQuery,
  type SeatAdvisorBody,
  type StepEntryBody,
  type StructuringDocumentBody,
} from '@pactlab/contracts';
import type { StructuringTrack, TenantContext } from '@pactlab/domain';
import type { FastifyReply } from 'fastify';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import { StructuringService } from './structuring.service';

type DealParams = { dealId: string };
type TrackParams = { dealId: string; track: StructuringTrack };
type StepParams = TrackParams & { step: string };

/** Seller pre-sale structuring readiness (T-122): the seller's party only. Pactlab gives no tax or legal advice. */
@Controller('v1/deals/:dealId/structuring')
export class StructuringController {
  constructor(@Inject(StructuringService) private readonly service: StructuringService) {}

  @Get()
  view(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringParamsSchema)) params: DealParams) {
    return this.service.view(tenant, params.dealId, requestId);
  }

  @Get('events')
  events(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringParamsSchema)) params: DealParams, @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery) {
    return this.service.events(tenant, params.dealId, query, requestId);
  }

  @Post('tracks/:track')
  @HttpCode(201)
  open(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringTrackParamsSchema)) params: TrackParams) {
    return this.service.openTrack(tenant, params.dealId, params.track, requestId);
  }

  @Post('tracks/:track/steps/:step/entries')
  @HttpCode(201)
  record(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringStepParamsSchema)) params: StepParams, @Body(new ZodValidationPipe(stepEntryBodySchema)) body: StepEntryBody) {
    return this.service.record(tenant, params.dealId, params.track, params.step, body, requestId);
  }

  @Post('tracks/:track/steps/:step/documents')
  @HttpCode(201)
  attach(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringStepParamsSchema)) params: StepParams, @Body(new ZodValidationPipe(structuringDocumentBodySchema)) body: StructuringDocumentBody) {
    return this.service.attach(tenant, params.dealId, params.track, params.step, body, requestId);
  }

  @Get('documents/:documentId')
  async download(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringDocumentParamsSchema)) params: { dealId: string; documentId: string }, @Res({ passthrough: true }) reply: FastifyReply) {
    const file = await this.service.download(tenant, params.dealId, params.documentId, requestId);
    void reply
      .header('content-type', file.contentType)
      .header('content-disposition', `attachment; filename="${file.fileName.replace(/[^\w.-]/g, '_')}"`)
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', 'private, no-store');
    return Buffer.from(file.bytes);
  }

  @Post('advisors')
  @HttpCode(201)
  seat(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringParamsSchema)) params: DealParams, @Body(new ZodValidationPipe(seatAdvisorBodySchema)) body: SeatAdvisorBody) {
    return this.service.seat(tenant, params.dealId, body, requestId);
  }

  @Post('advisors/:advisorId/end')
  @HttpCode(200)
  endSeat(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringAdvisorParamsSchema)) params: { dealId: string; advisorId: string }) {
    return this.service.endSeat(tenant, params.dealId, params.advisorId, requestId);
  }

  @Put('burn-reserve')
  burnReserve(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(structuringParamsSchema)) params: DealParams, @Body(new ZodValidationPipe(burnReserveBodySchema)) body: BurnReserveBody) {
    return this.service.recordBurnReserve(tenant, params.dealId, body, requestId);
  }
}
