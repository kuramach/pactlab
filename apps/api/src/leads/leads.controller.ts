import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { leadRequestSchema, leadTokenSchema, type LeadRequestBody, type LeadTokenBody } from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Public } from '../auth/auth.guard';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { rateLimitAddress } from '../email-login/client-address';
import { LeadsService } from './leads.service';

/** Website guide requests (T-088), signed out. Each answer is the same whether or not an address is known. */
@Controller('v1/leads')
export class LeadsController {
  constructor(@Inject(LeadsService) private readonly leads: LeadsService) {}

  /** 202 "check your email"; 503 MARKETING_OFF while marketing is switched off. */
  @Public()
  @Post()
  @HttpCode(202)
  request(@Body(new ZodValidationPipe(leadRequestSchema)) body: LeadRequestBody, @Req() request: FastifyRequest) {
    return this.leads.request(body, rateLimitAddress(request));
  }

  /** The emailed link's button: confirms the address and answers with the guide's download. */
  @Public()
  @Post('confirm')
  @HttpCode(200)
  confirm(@Body(new ZodValidationPipe(leadTokenSchema)) body: LeadTokenBody) {
    return this.leads.confirm(body.token);
  }

  @Public()
  @Post('unsubscribe')
  @HttpCode(200)
  unsubscribe(@Body(new ZodValidationPipe(leadTokenSchema)) body: LeadTokenBody) {
    return this.leads.unsubscribe(body.token);
  }

  /** RFC 8058 one-click: mail apps POST `List-Unsubscribe=One-Click` to the List-Unsubscribe URL. */
  @Public()
  @Post('unsubscribe/:token')
  @HttpCode(200)
  oneClick(@Param(new ZodValidationPipe(leadTokenSchema)) params: LeadTokenBody) {
    return this.leads.unsubscribe(params.token);
  }
}

/** Leads in the operator console (T-088): counts, and the CSV the pipeline table imports (audited). */
@Controller('v1/admin/leads')
export class LeadsAdminController {
  constructor(@Inject(LeadsService) private readonly leads: LeadsService) {}

  @Get()
  summary(@Tenant() tenant: TenantContext) {
    return this.leads.summary(tenant);
  }

  @Get('export.csv')
  async export(@Tenant() tenant: TenantContext, @Res({ passthrough: true }) reply: FastifyReply) {
    const csv = await this.leads.exportCsv(tenant);
    void reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="pactlab-leads.csv"')
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff');
    return csv;
  }
}
