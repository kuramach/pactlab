import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId, SELLER_MOVE_KINDS, SELLER_POSTURES, type DealId, type OrganizationId, type TenantContext, type UserId } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TransactionClient } from './client';
import { withTenant } from './tenant';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

const MIGRATION = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../prisma/migrations/20270204000000_seller_success/migration.sql'), 'utf8');
const listed = (pattern: RegExp) => [...(pattern.exec(MIGRATION)?.[1] ?? '').matchAll(/'([A-Z_]+)'/g)].map((match) => match[1]).sort();

describe('seller tables: the database CHECK lists match the domain registries', () => {
  it('postures and moves', () => {
    expect(listed(/seller_postures_posture_check" CHECK \("posture" IN \(([^)]*)\)/)).toEqual([...SELLER_POSTURES].sort());
    expect(listed(/seller_positions_move_check" CHECK \("move_key" IN \(([^)]*)\)/)).toEqual([...SELLER_MOVE_KINDS].sort());
  });
});

/**
 * T-196: the seller's layer is seller-confidential. On a seller-led pact the seller's own side reads and
 * writes it; a bidder (the buyer side), another tenant, and the own side of a buyer-led pact never do.
 */
describe('seller guidance, posture, position and pack: persistence and RLS (seller-confidential)', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let bidder: TenantContext;
  const inTenant = <T>(context: TenantContext, fn: (tx: TransactionClient) => Promise<T>) => withTenant(db.prisma, context, fn);
  const guidance = (context: TenantContext, dealId = a.dealId, overrides: Record<string, unknown> = {}) =>
    inTenant(context, (tx) => tx.sellerGuidanceRun.create({ data: { id: newId(), organizationId: a.organizationId, dealId, engineVersion: 'seller-guidance-1', outcome: 'READY', derivedFrom: [], guidance: {}, runBy: context.userId, ...overrides } }));
  const posture = (context: TenantContext, value = 'SELL_FAST') => inTenant(context, (tx) => tx.sellerPosture.create({ data: { id: newId(), organizationId: a.organizationId, dealId: a.dealId, posture: value, setBy: context.userId } }));

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    await db.owner.query(`UPDATE deals SET initiated_by = 'SELLER' WHERE id = $1`, [a.dealId]);
    const bidId = newId();
    await db.owner.query(`INSERT INTO bids (id, organization_id, deal_id, firm_name, created_by) VALUES ($1, $2, $3, 'Harbor Capital (synthetic)', $4)`, [bidId, a.organizationId, a.dealId, a.context.userId]);
    const userId = newId();
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name) VALUES ($1, $2, 'Bidder (synthetic)')`, [userId, `auth0|bidder-${userId.slice(-8)}`]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'MEMBER')`, [newId(), a.organizationId, userId]);
    await db.owner.query(`INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role, bid_id) VALUES ($1, $2, $3, $4, 'BIDDER', $5)`, [newId(), a.organizationId, a.dealId, userId, bidId]);
    bidder = { organizationId: a.organizationId as OrganizationId, userId: userId as UserId, organizationRole: 'MEMBER', dealIds: [a.dealId as DealId] };
  }, 60_000);
  afterAll(async () => db?.stop());

  it("stores the seller's guidance, posture, position and pack on a seller-led pact", async () => {
    const run = await guidance(a.context);
    await posture(a.context);
    await inTenant(a.context, (tx) =>
      tx.sellerPosition.create({ data: { id: newId(), organizationId: a.organizationId, dealId: a.dealId, version: 1, posture: 'SELL_FAST', moveKey: 'WIDEN_POOL', guidanceRunId: run.id, terms: [{ lever: 'ASKING_PRICE' }], bridge: [], createdBy: a.context.userId } }),
    );
    await inTenant(a.context, (tx) => tx.sellerPackDraft.create({ data: { id: newId(), organizationId: a.organizationId, dealId: a.dealId, version: 1, guidanceRunId: run.id, items: [], createdBy: a.context.userId } }));
    expect(await inTenant(a.context, (tx) => tx.sellerPosition.count())).toBe(1);
  });

  it('refuses values the registries do not know, a position without terms, and guidance without its outcome', async () => {
    await expect(posture(a.context, 'DESPERATE')).rejects.toThrow();
    await expect(guidance(a.context, a.dealId, { outcome: 'NO_VALUATION_RUN', guidance: {} })).rejects.toThrow();
    const run = await guidance(a.context);
    await expect(inTenant(a.context, (tx) => tx.sellerPosition.create({ data: { id: newId(), organizationId: a.organizationId, dealId: a.dealId, version: 2, posture: 'SELL_FAST', moveKey: 'WIDEN_POOL', guidanceRunId: run.id, terms: [], bridge: [], createdBy: a.context.userId } }))).rejects.toThrow();
  });

  it('keeps every row from the bidders and other tenants, and never updates or deletes', async () => {
    for (const context of [bidder, b.context]) {
      expect(await inTenant(context, (tx) => tx.sellerGuidanceRun.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
      expect(await inTenant(context, (tx) => tx.sellerPosture.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
      expect(await inTenant(context, (tx) => tx.sellerPosition.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
      expect(await inTenant(context, (tx) => tx.sellerPackDraft.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
      await expect(guidance(context)).rejects.toThrow();
      await expect(posture(context)).rejects.toThrow();
    }
    for (const sql of [`UPDATE seller_postures SET posture = 'BALANCED'`, 'DELETE FROM seller_postures', `UPDATE seller_pack_drafts SET items = '[]'`, 'DELETE FROM seller_positions', 'DELETE FROM seller_guidance_runs']) {
      await expect(inTenant(a.context, (tx) => tx.$executeRawUnsafe(sql))).rejects.toThrow(/permission denied/);
    }
  });

  it("is no layer at all on a buyer-led pact: neither the buyer's own side nor the seller's contributor reaches it", async () => {
    const contributor = (await addSyntheticDealMember(db.owner, b, 'TARGET_CONTRIBUTOR')).context;
    for (const context of [b.context, contributor]) {
      await expect(inTenant(context, (tx) => tx.sellerPosture.create({ data: { id: newId(), organizationId: b.organizationId, dealId: b.dealId, posture: 'SELL_FAST', setBy: context.userId } }))).rejects.toThrow();
    }
  });
});
