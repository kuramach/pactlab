import { workingLanguageOf } from '@pactlab/contracts';
import { ConflictException, Inject, Injectable, NotFoundException, Optional, ForbiddenException } from '@nestjs/common';
import type { DealSummary, Page } from '@pactlab/contracts';
import {
  appendAuditEvent,
  askingPrices,
  createDealWithLead,
  dealMemberships,
  dealParties,
  deals,
  withTenant,
  type DealMemberRecord,
  type DealRecord,
  type PrismaClient,
  type TransactionClient,
} from '@pactlab/db';
import { isPackModuleId, livePeriodEnded, phaseOf, stagesOf, type DealPhase, type TenantContext } from '@pactlab/domain';
import { PRISMA } from '../tokens';
import { PhasesService } from '../phases/phases.service';
import { memberAddedNotice } from '../notifications/notices';
import { DealAccess } from './deal-access';
import { PactEndHooks } from './pact-end';
import type {
  AddMemberCommand,
  CreateDealCommand,
  DealMemberView,
  UpdateDealCommand,
} from './deals.schemas';

function toSummary(deal: DealRecord): DealSummary {
  return {
    ...deal,
    phase: phaseOf(deal.stage),
    workingLanguage: workingLanguageOf(deal.workingLanguage),
    packModules: deal.packModules.filter(isPackModuleId),
    liveUntil: deal.liveUntil?.toISOString() ?? null,
    readOnly: livePeriodEnded(deal.liveUntil),
    createdAt: deal.createdAt.toISOString(),
  };
}

function toMemberView(member: DealMemberRecord): DealMemberView {
  return { ...member, createdAt: member.createdAt.toISOString() };
}

/** Deal access. Scope comes only from the verified tenant context; RLS enforces it. */
@Injectable()
export class DealsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Optional() @Inject(PhasesService) private readonly phases: PhasesService | null,
    @Optional() @Inject(PactEndHooks) private readonly pactEnd?: PactEndHooks,
  ) {}

  /** Summaries for some deal rows: parties, the buyer-side asking price, and the caller's role. */
  private async summaries(tx: TransactionClient, tenant: TenantContext, rows: readonly DealRecord[]): Promise<DealSummary[]> {
    const parties = await dealParties.forDeals(tx, rows.map((row) => row.id));
    // RLS returns asking prices only on the buyer side.
    const asking = await askingPrices.currentFor(tx, rows.map((row) => row.id));
    // bounded: the deals of one page
    const mine = await tx.dealMembership.findMany({ where: { userId: tenant.userId, status: 'ACTIVE', dealId: { in: rows.map((row) => row.id) } }, select: { dealId: true, role: true } });
    const roles = new Map(mine.map((membership) => [membership.dealId, membership.role]));
    return rows.map((row) => ({
      ...toSummary(row),
      myRole: roles.get(row.id) ?? null,
      parties: (parties.get(row.id) ?? []).map(({ role, name, ownership, ticker }) => ({ role, name, ownership, ticker })),
      askingPrice: (() => {
        const price = asking.get(row.id);
        return price ? { amount: price.amount, currency: price.currency, basis: price.basis } : null;
      })(),
    }));
  }

  /** The caller's pacts, newest first, a page at a time (T-126); searched by name or target, narrowed by phase. */
  async list(tenant: TenantContext, query: { q?: string | undefined; phase?: DealPhase | undefined; cursor?: string | undefined; limit: number }): Promise<Page<DealSummary>> {
    return withTenant(this.prisma, tenant, async (tx) => {
      const page = await deals.page(tx, { query: query.q, stages: query.phase ? stagesOf(query.phase) : undefined }, query);
      return { ...page, items: await this.summaries(tx, tenant, page.items) };
    });
  }

  /** Every pact, for whole-portfolio work (the executive report); read a page at a time, never a screen. */
  async all(tenant: TenantContext): Promise<DealSummary[]> {
    return withTenant(this.prisma, tenant, async (tx) => this.summaries(tx, tenant, await deals.all(tx)));
  }

  /** Counts for the home page, across every pact (not one page). */
  async summary(tenant: TenantContext): Promise<{ total: number; active: number; byStage: Record<string, number> }> {
    return withTenant(this.prisma, tenant, (tx) => deals.summary(tx));
  }

  async get(tenant: TenantContext, dealId: string): Promise<DealSummary | null> {
    const row = await withTenant(this.prisma, tenant, (tx) => deals.get(tx, dealId));
    return row ? toSummary(row) : null;
  }

  /** Any active organization member may open a deal; they become its DEAL_LEAD. */
  async create(
    tenant: TenantContext,
    command: CreateDealCommand,
    requestId: string,
  ): Promise<DealSummary> {
    // Guests work inside the pacts they were invited to; they never start one in another organization (ADR 0014).
    if (tenant.organizationRole === 'GUEST') throw new ForbiddenException();
    const deal = await createDealWithLead(this.prisma, tenant, command, async (tx, created) => {
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId: created.id,
        actorUserId: tenant.userId,
        action: 'deal.created',
        targetType: 'deal',
        targetId: created.id,
        outcome: 'SUCCEEDED',
        requestId,
      });
    });
    return toSummary(deal);
  }

  async update(
    tenant: TenantContext,
    dealId: string,
    command: UpdateDealCommand,
    requestId: string,
  ): Promise<DealSummary> {
    await this.access.require(tenant, dealId, 'DEAL_WRITE', { action: 'deal.updated', requestId });
    // Once terms are negotiated on Pactlab, a pact closes only two-sided, from the Close tab (T-107).
    if (command.stage === 'CLOSED') {
      const negotiated = await withTenant(this.prisma, tenant, (tx) => tx.termProposalBatch.count({ where: { dealId, proposedAt: { not: null } } }));
      if (negotiated > 0) throw new ConflictException({ code: 'CLOSE_TWO_SIDED' });
    }
    const deal = await withTenant(this.prisma, tenant, async (tx) => {
      const updated = await deals.update(tx, dealId, command);
      if (updated) {
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: 'deal.updated',
          targetType: 'deal',
          targetId: dealId,
          outcome: 'SUCCEEDED',
          requestId,
        });
        if (command.workingLanguage !== undefined) {
          await appendAuditEvent(tx, {
            organizationId: tenant.organizationId,
            dealId,
            actorUserId: tenant.userId,
            action: command.workingLanguage === null ? 'deal.working_language_cleared' : 'deal.working_language_set',
            targetType: 'deal',
            targetId: dealId,
            outcome: 'SUCCEEDED',
            requestId,
          });
        }
      }
      return updated;
    });
    if (!deal) throw new NotFoundException();
    // Closing opens Post-Close: its registers come from diligence output, by reference.
    if (command.stage === 'CLOSED' && this.phases) await this.phases.generatePostClose(tenant, dealId, requestId);
    // A closed or withdrawn pact needs no bank feed: it is removed at Plaid so its monthly billing stops (T-200d).
    if (command.stage === 'CLOSED') await this.pactEnd?.run(tenant, dealId, 'CLOSED', requestId);
    else if (command.status === 'ARCHIVED') await this.pactEnd?.run(tenant, dealId, 'WITHDRAWN', requestId);
    return toSummary(deal);
  }

  async members(
    tenant: TenantContext,
    dealId: string,
    requestId: string,
  ): Promise<DealMemberView[]> {
    await this.access.require(tenant, dealId, 'DEAL_READ', {
      action: 'deal.members.list',
      requestId,
    });
    const rows = await withTenant(this.prisma, tenant, (tx) => dealMemberships.list(tx, dealId));
    return rows.map(toMemberView);
  }

  async addMember(
    tenant: TenantContext,
    dealId: string,
    command: AddMemberCommand,
    requestId: string,
  ): Promise<DealMemberView> {
    await this.access.require(tenant, dealId, 'DEAL_MEMBERS_MANAGE', {
      action: 'deal.member.added',
      requestId,
    });
    const member = await withTenant(this.prisma, tenant, async (tx) => {
      const added = await dealMemberships.upsert(tx, {
        organizationId: tenant.organizationId,
        dealId,
        ...command,
      });
      if (added) {
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: 'deal.member.added',
          targetType: 'user',
          targetId: command.userId,
          outcome: 'SUCCEEDED',
          requestId,
          notify: memberAddedNotice({ userId: command.userId, role: command.role }, requestId),
        });
      }
      return added;
    });
    // Users outside the organization are not addressable.
    if (!member) throw new NotFoundException();
    return toMemberView(member);
  }
}
