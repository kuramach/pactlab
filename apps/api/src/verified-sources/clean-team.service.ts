import { ForbiddenException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { CleanTeamMemberView, CleanTeamView } from '@pactlab/contracts';
import { appendAuditEvent, withTenant, type PrismaClient, type TransactionClient } from '@pactlab/db';
import { approvalOwed, cleanTeamStatus, isCounterpartyRole, newId, type DealRole, type TenantContext } from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { PRISMA } from '../tokens';

const MAX_MEMBERS = 50;
const refused = (code: string, message: string) => new UnprocessableEntityException({ code, message });

interface Caller {
  readonly role: DealRole;
  readonly sellerParty: boolean;
  readonly buyerDealLead: boolean;
}

/**
 * The clean team (T-200h, ADR 0078 §4, decision 9). For a strategic or competitor buyer, a few people on the
 * buyer's side read what the seller marks competitively sensitive (CLEAN_TEAM releases). The seller's party
 * and the buyer's deal lead each name members; a member is active only once both have approved them; either
 * may end it. RLS enforces every step again; every change is audited. Buyer-led pacts only in this slice.
 */
@Injectable()
export class CleanTeamService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
  ) {}

  async view(tenant: TenantContext, dealId: string, requestId: string): Promise<CleanTeamView> {
    const caller = await this.caller(tenant, dealId, 'clean_team.viewed', requestId);
    return withTenant(this.prisma, tenant, async (tx) => this.read(tx, dealId, tenant, caller));
  }

  async name(tenant: TenantContext, dealId: string, userId: string, requestId: string): Promise<CleanTeamView> {
    const caller = await this.caller(tenant, dealId, 'clean_team.named', requestId);
    if (!caller.sellerParty && !caller.buyerDealLead) return this.deny(tenant, dealId, 'clean_team.named', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const membership = await tx.dealMembership.findFirst({ where: { dealId, userId, status: 'ACTIVE' }, select: { role: true } });
      // Only people on the buyer's own side join its clean team.
      if (!membership || isCounterpartyRole(membership.role)) throw refused('NOT_BUYER_SIDE', 'Only people on the buyer side join its clean team.');
      if (await tx.cleanTeamMember.findFirst({ where: { dealId, userId, endedAt: null }, select: { id: true } }))
        throw refused('ALREADY_NAMED', 'This person is already on the clean team, or named for it.');
      const now = new Date();
      const id = newId();
      const side = caller.sellerParty ? 'SELLER' : 'BUYER';
      await tx.cleanTeamMember.create({
        data: {
          id,
          organizationId: tenant.organizationId,
          dealId,
          userId,
          namedSide: side,
          namedBy: tenant.userId,
          namedAt: now,
          ...(side === 'SELLER' ? { sellerApprovedBy: tenant.userId, sellerApprovedAt: now } : { buyerApprovedBy: tenant.userId, buyerApprovedAt: now }),
        },
      });
      await this.audit(tx, tenant, dealId, 'clean_team.named', `${id} · user ${userId} · by ${side.toLowerCase()}`, requestId);
      return this.read(tx, dealId, tenant, caller);
    });
  }

  async approve(tenant: TenantContext, dealId: string, memberId: string, requestId: string): Promise<CleanTeamView> {
    const caller = await this.caller(tenant, dealId, 'clean_team.approved', requestId);
    if (!caller.sellerParty && !caller.buyerDealLead) return this.deny(tenant, dealId, 'clean_team.approved', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const member = await this.member(tx, dealId, memberId);
      const owed = approvalOwed(member, caller);
      if (!owed) throw refused('NOTHING_TO_APPROVE', 'There is no approval for you to give on this member.');
      const now = new Date();
      await tx.cleanTeamMember.update({
        where: { id: memberId },
        data: owed === 'SELLER' ? { sellerApprovedBy: tenant.userId, sellerApprovedAt: now } : { buyerApprovedBy: tenant.userId, buyerApprovedAt: now },
      });
      await this.audit(tx, tenant, dealId, 'clean_team.approved', `${memberId} · by ${owed.toLowerCase()} · now active`, requestId);
      return this.read(tx, dealId, tenant, caller);
    });
  }

  async end(tenant: TenantContext, dealId: string, memberId: string, requestId: string): Promise<CleanTeamView> {
    const caller = await this.caller(tenant, dealId, 'clean_team.ended', requestId);
    if (!caller.sellerParty && !caller.buyerDealLead) return this.deny(tenant, dealId, 'clean_team.ended', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const member = await this.member(tx, dealId, memberId);
      if (member.endedAt) throw refused('ALREADY_ENDED', 'This membership has already ended.');
      await tx.cleanTeamMember.update({ where: { id: memberId }, data: { endedBy: tenant.userId, endedAt: new Date() } });
      await this.audit(tx, tenant, dealId, 'clean_team.ended', memberId, requestId);
      return this.read(tx, dealId, tenant, caller);
    });
  }

  private async read(tx: TransactionClient, dealId: string, tenant: TenantContext, caller: Caller): Promise<CleanTeamView> {
    const rows = await tx.cleanTeamMember.findMany({
      where: { dealId },
      orderBy: [{ endedAt: { sort: 'desc', nulls: 'first' } }, { namedAt: 'asc' }, { id: 'asc' }],
      take: MAX_MEMBERS,
    });
    const canManage = caller.sellerParty || caller.buyerDealLead;
    // bounded: the pact's buyer-side people, MAX_MEMBERS at most.
    const people = await tx.dealMembership.findMany({
      where: { dealId, status: 'ACTIVE', role: { notIn: ['TARGET_CONTRIBUTOR', 'BIDDER', 'INVESTOR'] } },
      select: { userId: true },
      take: MAX_MEMBERS,
    });
    const ids = [...new Set([...rows.map((r) => r.userId), ...people.map((p) => p.userId)])];
    const users = new Map((await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true }, take: ids.length })).map((u) => [u.id, u.displayName]));
    const live = new Set(rows.filter((r) => !r.endedAt).map((r) => r.userId));
    const members: CleanTeamMemberView[] = rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      name: users.get(row.userId) ?? '',
      status: cleanTeamStatus(row),
      namedSide: row.namedSide as 'SELLER' | 'BUYER',
      namedAt: row.namedAt.toISOString(),
      sellerApprovedAt: row.sellerApprovedAt?.toISOString() ?? null,
      buyerApprovedAt: row.buyerApprovedAt?.toISOString() ?? null,
      endedAt: row.endedAt?.toISOString() ?? null,
      canApprove: approvalOwed(row, caller) !== null,
      canEnd: canManage && !row.endedAt,
    }));
    return {
      members,
      candidates: canManage ? people.filter((p) => !live.has(p.userId)).map((p) => ({ userId: p.userId, name: users.get(p.userId) ?? '' })) : [],
      canName: canManage,
      member: members.some((m) => m.userId === tenant.userId && m.status === 'ACTIVE'),
    };
  }

  private async member(tx: TransactionClient, dealId: string, memberId: string) {
    const member = await tx.cleanTeamMember.findFirst({ where: { id: memberId, dealId } });
    if (!member) throw new NotFoundException();
    return member;
  }

  private async caller(tenant: TenantContext, dealId: string, action: string, requestId: string): Promise<Caller> {
    const role = await this.access.require(tenant, dealId, (r) => r !== 'INVESTOR' && r !== 'BIDDER', { action, requestId });
    const deal = await withTenant(this.prisma, tenant, (tx) => tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true } }));
    if (!deal) throw new NotFoundException();
    if (deal.initiatedBy === 'SELLER') throw refused('SELLER_LED_NOT_YET', 'The clean team runs on buyer-led pacts for now.');
    return { role, sellerParty: role === 'TARGET_CONTRIBUTOR', buyerDealLead: role === 'DEAL_LEAD' };
  }

  private async deny(tenant: TenantContext, dealId: string, action: string, requestId: string): Promise<never> {
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action, targetType: 'deal', targetId: dealId, outcome: 'DENIED', requestId }),
    );
    throw new ForbiddenException({ code: 'CLEAN_TEAM_APPROVERS_ONLY', message: "Only the seller's side and the buyer's deal lead name and approve the clean team." });
  }

  private async audit(tx: TransactionClient, tenant: TenantContext, dealId: string, action: string, targetId: string, requestId: string) {
    await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action, targetType: 'clean_team_member', targetId, outcome: 'SUCCEEDED', requestId });
  }
}
