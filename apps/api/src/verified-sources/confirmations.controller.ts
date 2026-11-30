import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  cleanTeamParamsSchema,
  confirmationAnswerBodySchema,
  confirmationConsentBodySchema,
  confirmationTokenParamsSchema,
  nameCleanTeamMemberBodySchema,
  pageQuerySchema,
  proposeConfirmationBodySchema,
  thirdPartyConfirmationParamsSchema,
  verifiedSourceParamsSchema,
  type ConfirmationAnswerBody,
  type ConfirmationConsentBody,
  type ConfirmationTokenParams,
  type NameCleanTeamMemberBody,
  type PageQuery,
  type ProposeConfirmationBody,
} from '@pactlab/contracts';
import type { TenantContext } from '@pactlab/domain';
import { Public } from '../auth/auth.guard';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import { CleanTeamService } from './clean-team.service';
import { ThirdPartyConfirmationsService } from './third-party-confirmations.service';

type DealParams = { dealId: string };
type MemberParams = DealParams & { memberId: string };
type ConfirmationParams = DealParams & { confirmationId: string };

/** The clean team (T-200h, ADR 0078 §4): named and approved by both sides; readable detail for active members only. */
@Controller('v1/deals/:dealId/clean-team')
export class CleanTeamController {
  constructor(@Inject(CleanTeamService) private readonly service: CleanTeamService) {}

  @Get()
  view(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams) {
    return this.service.view(tenant, params.dealId, requestId);
  }

  @Post()
  @HttpCode(201)
  name(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(nameCleanTeamMemberBodySchema)) body: NameCleanTeamMemberBody,
  ) {
    return this.service.name(tenant, params.dealId, body.userId, requestId);
  }

  @Post(':memberId/approve')
  approve(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(cleanTeamParamsSchema)) params: MemberParams) {
    return this.service.approve(tenant, params.dealId, params.memberId, requestId);
  }

  @Post(':memberId/end')
  end(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(cleanTeamParamsSchema)) params: MemberParams) {
    return this.service.end(tenant, params.dealId, params.memberId, requestId);
  }
}

/** Independent confirmations (T-200h, ADR 0078 §3e): proposed by the buyer, consented by the seller, answered directly. */
@Controller('v1/deals/:dealId/third-party-confirmations')
export class ThirdPartyConfirmationsController {
  constructor(@Inject(ThirdPartyConfirmationsService) private readonly service: ThirdPartyConfirmationsService) {}

  @Get()
  list(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ) {
    return this.service.list(tenant, params.dealId, query, requestId);
  }

  @Post()
  @HttpCode(201)
  propose(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(verifiedSourceParamsSchema)) params: DealParams,
    @Body(new ZodValidationPipe(proposeConfirmationBodySchema)) body: ProposeConfirmationBody,
  ) {
    return this.service.propose(tenant, params.dealId, body, requestId);
  }

  @Post(':confirmationId/consent')
  consent(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(thirdPartyConfirmationParamsSchema)) params: ConfirmationParams,
    @Body(new ZodValidationPipe(confirmationConsentBodySchema)) body: ConfirmationConsentBody,
  ) {
    return this.service.consent(tenant, params.dealId, params.confirmationId, body, requestId);
  }

  @Post(':confirmationId/send')
  send(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(thirdPartyConfirmationParamsSchema)) params: ConfirmationParams) {
    return this.service.send(tenant, params.dealId, params.confirmationId, requestId);
  }

  @Post(':confirmationId/withdraw')
  withdraw(@Tenant() tenant: TenantContext, @RequestId() requestId: string, @Param(new ZodValidationPipe(thirdPartyConfirmationParamsSchema)) params: ConfirmationParams) {
    return this.service.withdraw(tenant, params.dealId, params.confirmationId, requestId);
  }
}

/**
 * The counterparty's single-use form, signed out (T-200h): the emailed link's token is the only key. Reading
 * marks the request opened; answering works once, until the request expires.
 */
@Controller('v1/public/third-party-confirmations')
export class PublicConfirmationsController {
  constructor(@Inject(ThirdPartyConfirmationsService) private readonly service: ThirdPartyConfirmationsService) {}

  @Public()
  @Get(':token')
  form(@Param(new ZodValidationPipe(confirmationTokenParamsSchema)) params: ConfirmationTokenParams) {
    return this.service.form(params.token);
  }

  @Public()
  @Post(':token')
  @HttpCode(200)
  answer(
    @Param(new ZodValidationPipe(confirmationTokenParamsSchema)) params: ConfirmationTokenParams,
    @Body(new ZodValidationPipe(confirmationAnswerBodySchema)) body: ConfirmationAnswerBody,
  ) {
    return this.service.answer(params.token, body);
  }
}
