import type { TenantContext } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TransactionClient } from './client';
import { withTenant } from './tenant';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

/** T-218 (ADR 0083): pack lens defaults and pact choices are configuration the buyer side keeps to itself. */
describe('organization_lens_defaults and deal_lens_choices: persistence and RLS', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let contributor: TenantContext;
  const inTenant = <T>(context: TenantContext, fn: (tx: TransactionClient) => Promise<T>) => withTenant(db.prisma, context, fn);
  let counter = 0;
  const id = () => `018f0000-0000-7000-8000-${String(++counter).padStart(12, '0')}`;
  const orgDefault = (context: TenantContext, overrides: Record<string, unknown> = {}, tenant = a) =>
    inTenant(context, (tx) => tx.organizationLensDefault.create({ data: { id: id(), organizationId: tenant.organizationId, companyType: 'ENERGY_GENERATION', lensId: 'energy.abs', enabled: true, setBy: context.userId, ...overrides } }));
  const choice = (context: TenantContext, overrides: Record<string, unknown> = {}, tenant = a) =>
    inTenant(context, (tx) => tx.dealLensChoice.create({ data: { id: id(), organizationId: tenant.organizationId, dealId: tenant.dealId, lensId: 'energy.abs', lensVersion: 1, enabled: false, origin: 'OVERRIDE', reason: 'Selling outright now (synthetic)', setBy: context.userId, ...overrides } }));

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    contributor = (await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR')).context;
  }, 60_000);
  afterAll(async () => db?.stop());

  it('stores the organization default, the starting selection and an override for the buyer side', async () => {
    await orgDefault(a.context);
    await choice(a.context, { origin: 'CREATION', reason: null, enabled: true });
    await choice(a.context);
    expect(await inTenant(a.context, (tx) => tx.organizationLensDefault.count())).toBe(1);
    expect(await inTenant(a.context, (tx) => tx.dealLensChoice.count())).toBe(2);
  });

  it('refuses an override without a reason, an unknown origin and a malformed lens id', async () => {
    await expect(choice(a.context, { reason: null })).rejects.toThrow();
    await expect(choice(a.context, { reason: '  ' })).rejects.toThrow();
    await expect(choice(a.context, { origin: 'MODEL' })).rejects.toThrow();
    await expect(choice(a.context, { lensId: 'ABS' })).rejects.toThrow();
    await expect(orgDefault(a.context, { lensId: 'energy' })).rejects.toThrow();
  });

  it('keeps defaults and choices from the seller and other tenants, and never updates or deletes', async () => {
    for (const context of [contributor, b.context]) {
      expect(await inTenant(context, (tx) => tx.organizationLensDefault.findMany({ where: { organizationId: a.organizationId }, take: 10 }))).toEqual([]);
      expect(await inTenant(context, (tx) => tx.dealLensChoice.findMany({ where: { dealId: a.dealId }, take: 10 }))).toEqual([]);
    }
    await expect(choice(contributor)).rejects.toThrow();
    await expect(choice(b.context, {}, a)).rejects.toThrow();
    await expect(orgDefault(contributor, {}, a)).rejects.toThrow();
    await expect(choice(a.context, { setBy: contributor.userId })).rejects.toThrow();
    for (const sql of [`UPDATE deal_lens_choices SET enabled = true`, 'DELETE FROM deal_lens_choices', `UPDATE organization_lens_defaults SET enabled = false`, 'DELETE FROM organization_lens_defaults']) {
      await expect(inTenant(a.context, (tx) => tx.$executeRawUnsafe(sql))).rejects.toThrow(/permission denied/);
    }
  });
});
