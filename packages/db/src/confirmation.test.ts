import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WAIVER_ACTIONS, type TenantContext } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TransactionClient } from './client';
import { withTenant } from './tenant';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

const MIGRATION = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../prisma/migrations/20270203000000_buyer_confirmation/migration.sql'), 'utf8');

describe('closing_waivers: the database CHECK list matches the domain registry', () => {
  it('waiver actions', () => {
    const listed = [...(/"action" IN \(([^)]*)\)/.exec(MIGRATION)?.[1] ?? '').matchAll(/'([A-Z_]+)'/g)].map((match) => match[1]);
    expect(listed.sort()).toEqual([...WAIVER_ACTIONS].sort());
  });
});

describe('confirmation_runs and closing_waivers: persistence and RLS (buyer-confidential, T-197)', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let contributor: TenantContext;
  const inTenant = <T>(context: TenantContext, fn: (tx: TransactionClient) => Promise<T>) => withTenant(db.prisma, context, fn);
  let counter = 0;
  const id = () => `018f0000-0000-7000-8000-${String(++counter).padStart(12, '0')}`;
  const run = (context: TenantContext, overrides: Record<string, unknown> = {}) =>
    inTenant(context, (tx) => tx.confirmationRun.create({ data: { id: id(), organizationId: a.organizationId, dealId: a.dealId, engineVersion: 'confirmation-1', figures: [], integrity: [], inputs: {}, evidenceMark: 'm', runBy: context.userId, ...overrides } }));
  const waiver = (context: TenantContext, overrides: Record<string, unknown> = {}) =>
    inTenant(context, (tx) => tx.closingWaiver.create({ data: { id: id(), organizationId: a.organizationId, dealId: a.dealId, itemKey: 'figure:basis:revenue', itemTitle: 'Trailing revenue', action: 'WAIVED', reason: 'Accepted on the seller warranty (synthetic)', actor: context.userId, ...overrides } }));

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    contributor = (await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR')).context;
  }, 60_000);
  afterAll(async () => db?.stop());

  it('stores runs and waivers for the buyer side', async () => {
    await run(a.context);
    await waiver(a.context);
    await waiver(a.context, { action: 'WITHDRAWN', reason: null });
    expect(await inTenant(a.context, (tx) => tx.closingWaiver.count())).toBe(2);
  });

  it('refuses a waiver without a reason, and a reason on a withdrawal', async () => {
    await expect(waiver(a.context, { reason: null })).rejects.toThrow();
    await expect(waiver(a.context, { reason: 'short' })).rejects.toThrow();
    await expect(waiver(a.context, { action: 'WITHDRAWN' })).rejects.toThrow();
    await expect(waiver(a.context, { action: 'IGNORED' })).rejects.toThrow();
  });

  it('keeps every run and waiver from the seller and other tenants, and never updates or deletes', async () => {
    for (const context of [contributor, b.context]) {
      expect(await inTenant(context, (tx) => tx.confirmationRun.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
      expect(await inTenant(context, (tx) => tx.closingWaiver.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
      await expect(run(context)).rejects.toThrow();
      await expect(waiver(context)).rejects.toThrow();
    }
    await expect(waiver(a.context, { actor: contributor.userId })).rejects.toThrow();
    for (const sql of [`UPDATE closing_waivers SET reason = 'changed afterwards'`, 'DELETE FROM closing_waivers', `UPDATE confirmation_runs SET evidence_mark = 'x'`, 'DELETE FROM confirmation_runs']) {
      await expect(inTenant(a.context, (tx) => tx.$executeRawUnsafe(sql))).rejects.toThrow(/permission denied/);
    }
  });
});
