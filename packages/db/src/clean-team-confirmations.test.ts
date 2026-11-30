import { newId, type TenantContext } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TransactionClient } from './client';
import { withTenant } from './tenant';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';
import { thirdPartyConfirmations } from './third-party-confirmations';

const HASH = 'b'.repeat(64);
const NOW = new Date('2026-11-29T12:00:00Z');

/**
 * T-200h: the clean team is active only once both the seller's party and the buyer's deal lead approved a
 * member, and CLEAN_TEAM releases are readable only by active members and the seller. A third-party
 * confirmation moves one step at a time, each step one side's; the signed-out form reaches it by token only.
 */
describe('the clean team and third-party confirmations under RLS (T-200h)', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let seller: { userId: string; context: TenantContext };
  let analyst: { userId: string; context: TenantContext };
  let viewer: { userId: string; context: TenantContext };
  let connectionId: string;
  const inTenant = <T>(context: TenantContext, fn: (tx: TransactionClient) => Promise<T>) => withTenant(db.prisma, context, fn);
  const member = (by: string, side: 'SELLER' | 'BUYER', userId: string) => ({
    id: newId(),
    organizationId: a.organizationId,
    dealId: a.dealId,
    userId,
    namedSide: side,
    namedBy: by,
    ...(side === 'SELLER' ? { sellerApprovedBy: by, sellerApprovedAt: NOW } : { buyerApprovedBy: by, buyerApprovedAt: NOW }),
  });
  const cleanReleases = (context: TenantContext) => inTenant(context, (tx) => tx.disclosureRelease.count({ where: { dealId: a.dealId, audience: 'CLEAN_TEAM' } }));

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    seller = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    analyst = await addSyntheticDealMember(db.owner, a, 'ANALYST');
    viewer = await addSyntheticDealMember(db.owner, a, 'VIEWER');
    connectionId = newId();
    await db.owner.query(
      `INSERT INTO connections (id, organization_id, deal_id, provider, display_name, mode, config, created_by, origin, external_account_ref, connected_via, evidence_visibility, updated_at)
       VALUES ($1, $2, $3, 'quickbooks', 'QuickBooks (synthetic)', 'FIXTURE', '{}'::jsonb, $4, 'VERIFIED_SOURCE', '1', 'PACT', 'SELLER_RESTRICTED', now())`,
      [connectionId, a.organizationId, a.dealId, seller.userId],
    );
    await inTenant(seller.context, (tx) =>
      tx.disclosureRelease.create({ data: { id: newId(), organizationId: a.organizationId, dealId: a.dealId, connectionId, audience: 'CLEAN_TEAM', scope: 'ALL', recordKeys: [], releasedBy: seller.userId } }),
    );
  }, 60_000);
  afterAll(async () => db?.stop());

  it('lets only the seller and the deal lead name members, each approving for their own side', async () => {
    await expect(inTenant(analyst.context, (tx) => tx.cleanTeamMember.create({ data: member(analyst.userId, 'BUYER', analyst.userId) }))).rejects.toThrow();
    await expect(inTenant(seller.context, (tx) => tx.cleanTeamMember.create({ data: { ...member(seller.userId, 'SELLER', analyst.userId), buyerApprovedBy: seller.userId, buyerApprovedAt: NOW } }))).rejects.toThrow();
    await expect(inTenant(b.context, (tx) => tx.cleanTeamMember.create({ data: member(b.userId, 'BUYER', analyst.userId) }))).rejects.toThrow();
    const named = await inTenant(seller.context, (tx) => tx.cleanTeamMember.create({ data: member(seller.userId, 'SELLER', analyst.userId) }));
    expect(named.buyerApprovedAt).toBeNull();
  });

  it('keeps clean-team releases from everyone but active members and the seller', async () => {
    expect(await cleanReleases(seller.context)).toBe(1);
    // Named by the seller, not yet approved by the deal lead: not a member yet.
    expect(await cleanReleases(analyst.context)).toBe(0);
    expect(await cleanReleases(a.context)).toBe(0);
    const row = await inTenant(a.context, (tx) => tx.cleanTeamMember.findFirstOrThrow({ where: { userId: analyst.userId } }));
    // The seller cannot give the buyer's approval, and the analyst cannot approve for anyone.
    await expect(inTenant(seller.context, (tx) => tx.cleanTeamMember.update({ where: { id: row.id }, data: { buyerApprovedBy: seller.userId, buyerApprovedAt: NOW } }))).rejects.toThrow();
    expect(await inTenant(analyst.context, (tx) => tx.cleanTeamMember.updateMany({ where: { id: row.id }, data: { buyerApprovedBy: analyst.userId, buyerApprovedAt: NOW } }))).toMatchObject({ count: 0 });
    await inTenant(a.context, (tx) => tx.cleanTeamMember.update({ where: { id: row.id }, data: { buyerApprovedBy: a.userId, buyerApprovedAt: NOW } }));
    expect(await cleanReleases(analyst.context)).toBe(1);
    expect(await cleanReleases(viewer.context)).toBe(0);
    expect(await cleanReleases(b.context)).toBe(0);
    // An approval is given once.
    await expect(inTenant(a.context, (tx) => tx.cleanTeamMember.update({ where: { id: row.id }, data: { buyerApprovedAt: new Date() } }))).rejects.toThrow();
    // Ended by either side, for good: the release closes to the analyst again.
    await inTenant(seller.context, (tx) => tx.cleanTeamMember.update({ where: { id: row.id }, data: { endedBy: seller.userId, endedAt: NOW } }));
    expect(await cleanReleases(analyst.context)).toBe(0);
    await expect(inTenant(a.context, (tx) => tx.cleanTeamMember.update({ where: { id: row.id }, data: { endedBy: null, endedAt: null } }))).rejects.toThrow();
  });

  it('moves a confirmation one step at a time, each step one side’s', async () => {
    const id = newId();
    const request = { id, organizationId: a.organizationId, dealId: a.dealId, kind: 'BANK_BALANCE', counterpartyName: 'First Synthetic Bank', counterpartyEmail: 'confirmations@bank.example', contactSource: 'Bank website, confirmations page', asOf: new Date('2026-09-30'), currency: 'USD', statedAmount: '1250000.00', status: 'PROPOSED' };
    await expect(inTenant(seller.context, (tx) => tx.thirdPartyConfirmation.create({ data: { ...request, proposedBy: seller.userId } }))).rejects.toThrow();
    await inTenant(a.context, (tx) => tx.thirdPartyConfirmation.create({ data: { ...request, proposedBy: a.userId } }));
    expect(await inTenant(b.context, (tx) => tx.thirdPartyConfirmation.count())).toBe(0);
    // The buyer cannot consent for the seller, nor send before consent.
    await expect(inTenant(a.context, (tx) => tx.thirdPartyConfirmation.update({ where: { id }, data: { status: 'CONSENTED', consentBy: a.userId, consentAt: NOW } }))).rejects.toThrow();
    await inTenant(seller.context, (tx) => tx.thirdPartyConfirmation.update({ where: { id }, data: { status: 'CONSENTED', consentBy: seller.userId, consentAt: NOW } }));
    const sent = { status: 'SENT', sentBy: a.userId, sentAt: NOW, expiresAt: new Date('2026-12-13T12:00:00Z'), tokenHash: HASH, language: 'en', subjectName: 'Northwind (synthetic)', requestedByName: 'Alpha' };
    await expect(inTenant(seller.context, (tx) => tx.thirdPartyConfirmation.update({ where: { id }, data: { ...sent, sentBy: seller.userId } }))).rejects.toThrow();
    await inTenant(a.context, (tx) => tx.thirdPartyConfirmation.update({ where: { id }, data: sent }));
    // Nobody signed in answers for the counterparty.
    await expect(inTenant(a.context, (tx) => tx.thirdPartyConfirmation.update({ where: { id }, data: { status: 'ANSWERED', answer: 'AGREED', answeredAt: NOW } }))).rejects.toThrow();
  });

  it('lets the form reach a request only by its token, and answer it once', async () => {
    expect(await thirdPartyConfirmations.form(db.prisma, 'c'.repeat(64), NOW)).toBeNull();
    const form = await thirdPartyConfirmations.form(db.prisma, HASH, NOW);
    expect(form).toMatchObject({ kind: 'BANK_BALANCE', counterpartyName: 'First Synthetic Bank', status: 'SENT', language: 'en', statedAmount: '1250000' });
    expect(JSON.stringify(form)).not.toContain('bank.example');
    expect(await thirdPartyConfirmations.answer(db.prisma, { tokenHash: HASH, answer: 'AGREED', amount: null, note: null, now: new Date('2026-12-14T00:00:00Z') })).toBeNull();
    const answered = await thirdPartyConfirmations.answer(db.prisma, { tokenHash: HASH, answer: 'DISAGREED', amount: '1200.50', note: ' Balance differs ', now: NOW });
    expect(answered).toMatchObject({ organizationId: a.organizationId, dealId: a.dealId, proposedBy: a.userId });
    expect(await thirdPartyConfirmations.answer(db.prisma, { tokenHash: HASH, answer: 'AGREED', amount: null, note: null, now: NOW })).toBeNull();
    const events = await inTenant(a.context, (tx) => tx.thirdPartyConfirmationEvent.findMany({ where: { confirmationId: answered!.id }, orderBy: { at: 'asc' }, select: { event: true, actorUserId: true } }));
    expect(events).toEqual([
      { event: 'OPENED', actorUserId: null },
      { event: 'ANSWERED', actorUserId: null },
    ]);
    const row = await inTenant(a.context, (tx) => tx.thirdPartyConfirmation.findUniqueOrThrow({ where: { id: answered!.id } }));
    expect(row).toMatchObject({ status: 'ANSWERED', answer: 'DISAGREED', answerNote: 'Balance differs' });
    expect(row.answerAmount?.toFixed(2)).toBe('1200.50');
  });
});
