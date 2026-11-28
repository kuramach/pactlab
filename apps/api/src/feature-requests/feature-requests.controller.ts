import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  askFeatureRequestSchema,
  featureRequestParamsSchema,
  featureRequestsQuerySchema,
  featureTaskDraftSchema,
  linkTaskSchema,
  mergeFeatureRequestSchema,
  pageQuerySchema,
  rejectFeatureRequestSchema,
  reopenFeatureRequestSchema,
  replyFeatureRequestSchema,
  shipFeatureRequestSchema,
  taskFiledCallbackSchema,
  type FeatureTaskDraftInput,
} from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import type { z } from 'zod';
import { Public } from '../auth/auth.guard';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { FeatureRequestsService } from './feature-requests.service';

const params = new ZodValidationPipe(featureRequestParamsSchema);
type Params = { requestId: string };

/** The operator's triage queue (T-176, in the T-072 console). Every route answers 403 to anyone who is not a platform operator. */
@Controller('v1/admin/feature-requests')
export class AdminFeatureRequestsController {
  constructor(@Inject(FeatureRequestsService) private readonly requests: FeatureRequestsService) {}

  @Get()
  list(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(featureRequestsQuerySchema)) query: z.infer<typeof featureRequestsQuerySchema>) {
    return this.requests.list(tenant, query);
  }

  @Get(':requestId')
  get(@Tenant() tenant: TenantContext, @Param(params) p: Params) {
    return this.requests.get(tenant, p.requestId);
  }

  @Post(':requestId/start')
  @HttpCode(200)
  start(@Tenant() tenant: TenantContext, @Param(params) p: Params) {
    return this.requests.start(tenant, p.requestId);
  }

  @Post(':requestId/reject')
  @HttpCode(200)
  reject(@Tenant() tenant: TenantContext, @Param(params) p: Params, @Body(new ZodValidationPipe(rejectFeatureRequestSchema)) body: z.infer<typeof rejectFeatureRequestSchema>) {
    return this.requests.reject(tenant, p.requestId, body.reason);
  }

  @Post(':requestId/ask')
  @HttpCode(200)
  ask(@Tenant() tenant: TenantContext, @Param(params) p: Params, @Body(new ZodValidationPipe(askFeatureRequestSchema)) body: z.infer<typeof askFeatureRequestSchema>) {
    return this.requests.ask(tenant, p.requestId, body.question);
  }

  @Post(':requestId/reopen')
  @HttpCode(200)
  reopen(@Tenant() tenant: TenantContext, @Param(params) p: Params, @Body(new ZodValidationPipe(reopenFeatureRequestSchema)) body: z.infer<typeof reopenFeatureRequestSchema>) {
    return this.requests.reopen(tenant, p.requestId, body.reply);
  }

  @Post(':requestId/merge')
  @HttpCode(200)
  merge(@Tenant() tenant: TenantContext, @Param(params) p: Params, @Body(new ZodValidationPipe(mergeFeatureRequestSchema)) body: z.infer<typeof mergeFeatureRequestSchema>) {
    return this.requests.merge(tenant, p.requestId, body.into);
  }

  @Post(':requestId/approve')
  @HttpCode(200)
  approve(@Tenant() tenant: TenantContext, @Param(params) p: Params, @Body(new ZodValidationPipe(featureTaskDraftSchema)) body: FeatureTaskDraftInput) {
    return this.requests.approve(tenant, p.requestId, body);
  }

  @Post(':requestId/task')
  @HttpCode(200)
  linkTask(@Tenant() tenant: TenantContext, @Param(params) p: Params, @Body(new ZodValidationPipe(linkTaskSchema)) body: z.infer<typeof linkTaskSchema>) {
    return this.requests.linkTask(tenant, p.requestId, body);
  }

  @Post(':requestId/ship')
  @HttpCode(200)
  ship(@Tenant() tenant: TenantContext, @Param(params) p: Params, @Body(new ZodValidationPipe(shipFeatureRequestSchema)) body: z.infer<typeof shipFeatureRequestSchema>) {
    return this.requests.ship(tenant, p.requestId, body);
  }
}

/** A signed-in person's own feature requests and their answers to the team's questions. */
@Controller('v1/feature-requests')
export class FeatureRequestsController {
  constructor(@Inject(FeatureRequestsService) private readonly requests: FeatureRequestsService) {}

  @Get('mine')
  mine(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(pageQuerySchema.strict())) query: z.infer<typeof pageQuerySchema>) {
    return this.requests.mine(tenant, query);
  }

  @Post('mine/:requestId/reply')
  @HttpCode(200)
  reply(@Tenant() tenant: TenantContext, @Param(params) p: Params, @Body(new ZodValidationPipe(replyFeatureRequestSchema)) body: z.infer<typeof replyFeatureRequestSchema>) {
    return this.requests.reply(tenant, p.requestId, body.message);
  }
}

/** The triage-to-task workflow's signed callback: the approved proposal's task file now exists. */
@Controller('v1/public/feature-requests')
export class FeatureRequestCallbackController {
  constructor(@Inject(FeatureRequestsService) private readonly requests: FeatureRequestsService) {}

  @Public()
  @Post('task-filed')
  @HttpCode(200)
  taskFiled(@Body(new ZodValidationPipe(taskFiledCallbackSchema)) body: z.infer<typeof taskFiledCallbackSchema>, @Headers('x-pactlab-signature') signature: string | undefined) {
    return this.requests.taskFiled(body, signature);
  }
}
