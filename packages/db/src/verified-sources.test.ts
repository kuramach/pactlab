import type { EvidenceSource, TenantContext } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TransactionClient } from './client';
import { syncRuns } from './evidence';
import { executeSyncRun } from './sync';
import { withTenant } from './tenant';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';
import { verifiedSources } from './verified-sources';

const SHA = 'a'.repeat(64);

function source(amount: string): EvidenceSource {
  return {
    provider: 'quickbooks',
    version: 'quickbooks-fixture-1',
    pull: async () => ({
      records: [
        {
          evidenceType: 'ledger.transaction',
          sourceSystem: 'quickbooks',
          sourceRecordId: 'Invoice:1',
          observedAt: null,
          canonical: { amount, customer_name: 'Customer 01 (synthetic)' },
          locator: { kind: 'provider_record', system: 'quickbooks', site: '1', resource: 'Invoice', id: '1' },
          quote: '{}',
          responseKey: 'r1',
        },
      ],
      issues: [],
      responses: [{ key: 'r1', provider: 'quickbooks', accountRef: '1', endpoint: '/v3/company/1/query', pulledAt: '2026-11-29T00:00:00Z', requestId: 'tid', httpStatus: 200, bytes: 2, sha256: SHA, body: '{}' }],
    }),
  };
}

describe('verified sources: provenance, trust level and the seller-restricted wall (T-200)', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let seller: { userId: string; context: TenantContext };
  let connectionId: string;
  const inTenant = <T>(context: TenantContext, fn: (tx: TransactionClient) => Promise<T>) => withTenant(db.prisma, context, fn);

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    seller = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    const connection = await inTenant(seller.context, (tx) =>
      verifiedSources.create(tx, { organizationId: a.organizationId, dealId: a.dealId, provider: 'quickbooks', displayName: 'QuickBooks (synthetic)', mode: 'FIXTURE', credentialRef: null, config: { company: 'northwind-cooked' }, externalAccountRef: '1', connectedVia: 'PACT', rinseBindingId: null, createdBy: seller.userId }),
    );
    connectionId = connection.id;
    const run = await inTenant(seller.context, (tx) => syncRuns.request(tx, { organizationId: a.organizationId, dealId: a.dealId, connectionId, connectorVersion: 'quickbooks-fixture-1', idempotencyKey: 'pull-1', requestedBy: seller.userId, correlationId: 'c' }));
    await executeSyncRun(db.prisma, { organizationId: a.organizationId, dealId: a.dealId, requestedBy: seller.userId, syncRunId: run.run.id }, source('100.00'));
  }, 60_000);
  afterAll(async () => db?.stop());

  it('writes level 4 with the provider response it came from', async () => {
    const [item] = await inTenant(seller.context, (tx) => tx.evidenceItem.findMany({ where: { connectionId }, take: 5 }));
    expect(item).toMatchObject({ visibility: 'SELLER_RESTRICTED', trustLevel: 4 });
    const pulls = await inTenant(a.context, (tx) => verifiedSources.pulls(tx, a.dealId, connectionId, 10));
    expect(pulls).toHaveLength(1);
    expect(pulls[0]).toMatchObject({ responseSha256: SHA, requestId: 'tid', endpoint: '/v3/company/1/query' });
    expect(item?.providerPullId).toBe(pulls[0]?.id);
  });

  it('keeps restricted rows from the buyer side and other tenants, who read them only through the verification function', async () => {
    expect(await inTenant(a.context, (tx) => tx.evidenceItem.count({ where: { connectionId } }))).toBe(0);
    const through = await inTenant(a.context, (tx) => verifiedSources.records(tx, a.dealId, connectionId));
    expect(through).toHaveLength(1);
    expect(through[0]).toMatchObject({ evidenceType: 'ledger.transaction', trustLevel: 4 });
    expect(await inTenant(b.context, (tx) => verifiedSources.records(tx, a.dealId, connectionId))).toEqual([]);
    expect(await inTenant(b.context, (tx) => tx.providerPull.count({ where: { dealId: a.dealId } }))).toBe(0);
  });

  it('refuses a buyer-side write of restricted evidence and a buyer-side provider pull', async () => {
    await expect(
      inTenant(a.context, (tx) => tx.providerPull.create({ data: { id: '018f0000-0000-7000-8000-000000000001', organizationId: a.organizationId, dealId: a.dealId, connectionId, syncRunId: connectionId, pullKey: 'x', provider: 'quickbooks', accountRef: '1', endpoint: '/', pulledAt: new Date(), httpStatus: 200, bytes: 0, responseSha256: SHA } })),
    ).rejects.toThrow();
  });

  it('refuses level 4 without a provider response, and a verified source that is not seller-restricted', async () => {
    await expect(inTenant(seller.context, (tx) => tx.$executeRawUnsafe(`UPDATE evidence_items SET trust_level = 4, provider_pull_id = NULL WHERE connection_id = '${connectionId}'`))).rejects.toThrow();
    await expect(
      inTenant(a.context, (tx) => tx.connection.create({ data: { organizationId: a.organizationId, dealId: a.dealId, provider: 'quickbooks', displayName: 'x', mode: 'FIXTURE', credentialRef: null, config: {}, origin: 'VERIFIED_SOURCE', externalAccountRef: '1', connectedVia: 'PACT', evidenceVisibility: 'BUYER_ONLY', createdBy: a.userId } })),
    ).rejects.toThrow();
  });

  it('revokes: no further pull, and the data stays', async () => {
    expect(await inTenant(seller.context, (tx) => verifiedSources.revoke(tx, connectionId, seller.userId))).toBe(true);
    expect(await inTenant(seller.context, (tx) => verifiedSources.revoke(tx, connectionId, seller.userId))).toBe(false);
    const run = await inTenant(seller.context, (tx) => syncRuns.request(tx, { organizationId: a.organizationId, dealId: a.dealId, connectionId, connectorVersion: 'quickbooks-fixture-1', idempotencyKey: 'pull-2', requestedBy: seller.userId, correlationId: 'c' }));
    await expect(executeSyncRun(db.prisma, { organizationId: a.organizationId, dealId: a.dealId, requestedBy: seller.userId, syncRunId: run.run.id }, source('200.00'))).rejects.toThrow(/disabled/);
    expect(await inTenant(a.context, (tx) => verifiedSources.records(tx, a.dealId, connectionId))).toHaveLength(1);
  });
});
