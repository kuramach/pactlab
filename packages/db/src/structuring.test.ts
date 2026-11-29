import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEP_ENTRY_KINDS, STRUCTURING_STEP_KEYS, STRUCTURING_TRACKS, type TenantContext } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TransactionClient } from './client';
import { withTenant } from './tenant';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

const MIGRATION = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../prisma/migrations/20270206000000_seller_structuring/migration.sql'), 'utf8');
const listed = (column: string) => [...(new RegExp(`"${column}" IN \\(([^)]*)\\)`).exec(MIGRATION)?.[1] ?? '').matchAll(/'([A-Z0-9_]+)'/g)].map((match) => match[1]);

describe('structuring: the database CHECK lists match the domain registry (T-122)', () => {
  it('tracks, steps and entry kinds', () => {
    expect(listed('track').sort()).toEqual([...STRUCTURING_TRACKS].sort());
    expect(listed('step').sort()).toEqual([...STRUCTURING_STEP_KEYS].sort());
    expect(listed('kind').sort()).toEqual([...STEP_ENTRY_KINDS].sort());
  });
});

describe('structuring: seller-private under RLS; the seller of record shared (T-122)', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let seller: TenantContext;
  let bCounterparty: TenantContext;
  const inTenant = <T>(context: TenantContext, fn: (tx: TransactionClient) => Promise<T>) => withTenant(db.prisma, context, fn);
  let counter = 0;
  const id = () => `018f0000-0000-7000-8000-${String(++counter).padStart(12, '0')}`;
  const track = (context: TenantContext, tenant: SyntheticTenant) =>
    inTenant(context, (tx) => tx.structuringTrack.create({ data: { id: id(), organizationId: tenant.organizationId, dealId: tenant.dealId, track: 'IDGT_SALE', openedBy: context.userId } }));
  const entry = (context: TenantContext, overrides: Record<string, unknown> = {}) =>
    inTenant(context, (tx) => tx.structuringEntry.create({ data: { id: id(), organizationId: a.organizationId, dealId: a.dealId, track: 'IDGT_SALE', step: 'TRUST_DRAFTED', kind: 'DONE', capacity: 'SELLER', recordedBy: context.userId, ...overrides } }));

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    seller = (await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR')).context;
    bCounterparty = (await addSyntheticDealMember(db.owner, b, 'TARGET_CONTRIBUTOR')).context;
    // Bravo's pact is seller-led: its own side is the seller's party there.
    await db.owner.query(`UPDATE deals SET initiated_by = 'SELLER' WHERE id = $1`, [b.dealId]);
  }, 60_000);
  afterAll(async () => db?.stop());

  it('lets the seller contributor of a buyer-led pact keep its checklist', async () => {
    await track(seller, a);
    await entry(seller);
    expect(await inTenant(seller, (tx) => tx.structuringEntry.count({ where: { dealId: a.dealId } }))).toBe(1);
  });

  it('keeps every structuring row from the buyer side and other tenants, and never updates or deletes', async () => {
    for (const context of [a.context, b.context]) {
      expect(await inTenant(context, (tx) => tx.structuringTrack.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
      expect(await inTenant(context, (tx) => tx.structuringEntry.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
    }
    await expect(track(a.context, a)).rejects.toThrow();
    await expect(entry(a.context)).rejects.toThrow();
    // Recorded as the person themselves, and confirmations only by an advisor seat.
    await expect(entry(seller, { recordedBy: a.userId })).rejects.toThrow();
    await expect(entry(seller, { kind: 'CONFIRMED', capacity: 'SELLER' })).rejects.toThrow();
    for (const sql of [`UPDATE structuring_entries SET note = 'changed'`, 'DELETE FROM structuring_entries', 'DELETE FROM structuring_tracks']) {
      await expect(inTenant(seller, (tx) => tx.$executeRawUnsafe(sql))).rejects.toThrow(/permission denied/);
    }
  });

  it('on a seller-led pact, the own side is the seller party and a counterparty is not', async () => {
    await track(b.context, b);
    expect(await inTenant(b.context, (tx) => tx.structuringTrack.count({ where: { dealId: b.dealId } }))).toBe(1);
    expect(await inTenant(bCounterparty, (tx) => tx.structuringTrack.count({ where: { dealId: b.dealId } }))).toBe(0);
    await expect(track(bCounterparty, b)).rejects.toThrow();
  });

  it('shares the seller of record with both sides; only the seller party records it', async () => {
    const record = (context: TenantContext) => inTenant(context, (tx) => tx.pactSellerOfRecord.create({ data: { id: id(), organizationId: a.organizationId, dealId: a.dealId, kind: 'TRUST', name: 'Rowan Family Trust (synthetic)', trusteeName: 'Pat Doe', recordedBy: context.userId } }));
    await record(seller);
    await expect(record(a.context)).rejects.toThrow();
    expect((await inTenant(a.context, (tx) => tx.pactSellerOfRecord.findFirst({ where: { dealId: a.dealId } })))?.name).toBe('Rowan Family Trust (synthetic)');
    expect(await inTenant(b.context, (tx) => tx.pactSellerOfRecord.count({ where: { dealId: a.dealId } }))).toBe(0);
    await expect(inTenant(seller, (tx) => tx.pactSellerOfRecord.create({ data: { id: id(), organizationId: a.organizationId, dealId: a.dealId, kind: 'ORIGINAL', name: 'x', trusteeName: '', recordedBy: seller.userId } }))).rejects.toThrow();
  });
});
