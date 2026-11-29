import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Res } from '@nestjs/common';
import {
  attemptParamsSchema,
  certificationActionSchema,
  certificationAdminQuerySchema,
  kitAssetParamsSchema,
  moduleWatchedSchema,
  partnerCodeSchema,
  publishExamSchema,
  resellerParamsSchema,
  submitAttemptSchema,
  trainingModuleParamsSchema,
  trainingVideoSchema,
} from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import type { FastifyReply } from 'fastify';
import type { z } from 'zod';
import { Public } from '../../auth/auth.guard';
import { Tenant } from '../../auth/tenant.decorator';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CertificationService, type KIT_ASSETS } from './certification.service';

/** The reseller's onboarding (T-191): modules, the exam, the certificate and the kit. 403 to anyone not a reseller. */
@Controller('v1/reseller/certification')
export class CertificationController {
  constructor(@Inject(CertificationService) private readonly service: CertificationService) {}

  @Get()
  view(@Tenant() tenant: TenantContext) {
    return this.service.view(tenant);
  }

  @Post('modules/:module/watched')
  @HttpCode(200)
  watched(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(trainingModuleParamsSchema)) params: { module: number }, @Body(new ZodValidationPipe(moduleWatchedSchema)) body: { via: 'PLAYER' | 'MANUAL' }) {
    return this.service.watched(tenant, params.module, body.via);
  }

  @Post('attempts')
  @HttpCode(201)
  start(@Tenant() tenant: TenantContext) {
    return this.service.start(tenant);
  }

  @Get('attempts/:attemptId')
  attempt(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(attemptParamsSchema)) params: { attemptId: string }) {
    return this.service.attempt(tenant, params.attemptId);
  }

  @Post('attempts/:attemptId/submit')
  @HttpCode(200)
  submit(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(attemptParamsSchema)) params: { attemptId: string }, @Body(new ZodValidationPipe(submitAttemptSchema)) body: z.infer<typeof submitAttemptSchema>) {
    return this.service.submit(tenant, params.attemptId, body.answers);
  }

  @Get('certificate')
  async certificate(@Tenant() tenant: TenantContext, @Res() reply: FastifyReply) {
    const { bytes, fileName } = await this.service.certificate(tenant);
    await reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${fileName}"`).header('cache-control', 'private, no-store').send(Buffer.from(bytes));
  }

  @Get('kit')
  kit(@Tenant() tenant: TenantContext) {
    return this.service.kit(tenant);
  }

  @Get('kit/:asset')
  async asset(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(kitAssetParamsSchema)) params: { asset: (typeof KIT_ASSETS)[number] }, @Res() reply: FastifyReply) {
    const bytes = await this.service.kitAsset(tenant, params.asset);
    await reply.header('content-type', 'image/png').header('content-disposition', `attachment; filename="${params.asset}"`).header('x-content-type-options', 'nosniff').send(bytes);
  }
}

/** The referral link resolves only for a code that attributes now (certified, active). Says nothing else. */
@Controller('v1/public/reseller-codes')
export class ResellerCodeController {
  constructor(@Inject(CertificationService) private readonly service: CertificationService) {}

  @Public()
  @Get(':code')
  active(@Param(new ZodValidationPipe(partnerCodeSchema)) params: { code: string }) {
    return this.service.codeActive(params.code);
  }
}

/** Kumar-only certification console: versions, resellers by state with attempts, revoke, reinstate, exempt, videos. */
@Controller('v1/admin/reseller-certification')
export class CertificationAdminController {
  constructor(@Inject(CertificationService) private readonly service: CertificationService) {}

  @Get()
  overview(@Tenant() tenant: TenantContext) {
    return this.service.overview(tenant);
  }

  @Get('resellers')
  list(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(certificationAdminQuerySchema)) query: z.infer<typeof certificationAdminQuerySchema>) {
    return this.service.list(tenant, query);
  }

  @Get('resellers/:resellerId/attempts')
  attempts(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(resellerParamsSchema)) params: { resellerId: string }) {
    return this.service.attemptsFor(tenant, params.resellerId);
  }

  @Post('resellers/:resellerId')
  @HttpCode(200)
  set(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(resellerParamsSchema)) params: { resellerId: string }, @Body(new ZodValidationPipe(certificationActionSchema)) body: z.infer<typeof certificationActionSchema>) {
    return this.service.set(tenant, params.resellerId, body.action, body.reason);
  }

  @Post('publish')
  @HttpCode(200)
  publish(@Tenant() tenant: TenantContext, @Body(new ZodValidationPipe(publishExamSchema)) body: { version: number }) {
    return this.service.publish(tenant, body.version);
  }

  @Put('modules/:module')
  video(@Tenant() tenant: TenantContext, @Param(new ZodValidationPipe(trainingModuleParamsSchema)) params: { module: number }, @Body(new ZodValidationPipe(trainingVideoSchema)) body: { url: string | null }) {
    return this.service.setVideo(tenant, params.module, body.url);
  }
}
