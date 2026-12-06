import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@pactlab/domain';
import { connections, evidence, syncRuns } from './evidence';
import { withTenant } from './tenant';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

/**
 * The evidence screen's type filter (T-204c): the distinct types read one index probe each,
 * not every item. Same answer as before: each type with an item the reader may see and that
 * no live withdrawal voids, once, in order.
 */
describe('evidence types', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;

  async function seed(tenant: SyntheticTenant, items: { type: string; voided?: boolean }[]) {
    const { connectionId, runId } = await withTenant(db.prisma, tenant.context, async (tx) => {
      const connection = await connections.create(tx, {
        organizationId: tenant.organizationId,
        dealId: tenant.dealId,
        provider: 'csv',
        displayName: 'Synthetic export',
        mode: 'FIXTURE',
        credentialRef: null,
        config: {},
        evidenceVisibility: 'BUYER_ONLY',
        createdBy: tenant.userId,
      });
      const { run } = await syncRuns.request(tx, {
        organizationId: tenant.organizationId,
        dealId: tenant.dealId,
        connectionId: connection.id,
        connectorVersion: 'test-1',
        idempotencyKey: newId(),
        requestedBy: tenant.userId,
        correlationId: 'test',
      });
      return { connectionId: connection.id, runId: run.id };
    });
    // The voids' source upload is not under test: foreign keys are off for these synthetic rows.
    await db.owner.exec("SET session_replication_role = 'replica'");
    for (const [index, item] of items.entries()) {
      const id = newId();
      await db.owner.query(
        `INSERT INTO evidence_items (id, organization_id, deal_id, connection_id, first_sync_run_id, last_sync_run_id, evidence_type, source_system, source_record_id, canonical, content_hash, visibility)
         VALUES ($1, $2, $3, $4, $5, $5, $6, 'csv', $7, '{}'::jsonb, $8, 'BUYER_ONLY')`,
        [id, tenant.organizationId, tenant.dealId, connectionId, runId, item.type, `r-${index}`, `${index}`.padStart(64, '0')],
      );
      if (item.voided) {
        await db.owner.query(
          `INSERT INTO evidence_voids (id, organization_id, deal_id, evidence_item_id, source_upload_id, voided_by) VALUES ($1, $2, $3, $4, $5, $6)`,
          [newId(), tenant.organizationId, tenant.dealId, id, newId(), tenant.userId],
        );
      }
    }
    await db.owner.exec("SET session_replication_role = 'origin'");
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    await seed(a, [
      { type: 'finance.pnl_line' },
      { type: 'billing.invoice_line' },
      { type: 'billing.invoice_line' },
      { type: 'delivery.issue', voided: true },
      { type: 'billing.invoice_line', voided: true },
      { type: 'finance.pnl_line' },
    ]);
    await seed(b, [{ type: 'code.contributor_activity' }]);
  }, 60_000);

  afterAll(async () => {
    await db?.stop();
  });

  it('lists each type with a live item once, in order; a type whose only items are voided is left out', async () => {
    const types = await withTenant(db.prisma, a.context, (tx) => evidence.types(tx, a.dealId));
    expect(types).toEqual(['billing.invoice_line', 'finance.pnl_line']);
  });

  it("never lists another tenant's types", async () => {
    expect(await withTenant(db.prisma, a.context, (tx) => evidence.types(tx, b.dealId))).toEqual([]);
    expect(await withTenant(db.prisma, b.context, (tx) => evidence.types(tx, b.dealId))).toEqual(['code.contributor_activity']);
  });

  it('is empty for a pact with no evidence', async () => {
    const empty = await createSyntheticTenant(db.owner, 'Charlie');
    expect(await withTenant(db.prisma, empty.context, (tx) => evidence.types(tx, empty.dealId))).toEqual([]);
  });
});
