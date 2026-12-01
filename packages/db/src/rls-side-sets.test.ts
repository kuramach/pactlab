import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@pactlab/domain';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

/**
 * T-204b (ADR 0080): the RLS side checks are asked once per statement. Policies test
 * `deal_id IN (SELECT app_<side>_deals())` instead of calling `app_is_<side>(deal_id)` per row; each set
 * must hold exactly the pacts the old function answered true for.
 */
const SIDES = [
  ['app_is_buyer_side', 'app_buyer_side_deals'],
  ['app_is_own_side', 'app_own_side_deals'],
  ['app_is_seller_party', 'app_seller_party_deals'],
  ['app_is_seller_contributor', 'app_seller_contributor_deals'],
  ['app_is_seller_side', 'app_seller_side_deals'],
] as const;

describe('RLS side sets', () => {
  let db: TestDatabase;
  let tenant: SyntheticTenant;
  const buyerLed = () => tenant.dealId;
  const sellerLed = newId();
  const hidden = newId();
  const people: Record<string, string> = {};

  beforeAll(async () => {
    db = await startTestDatabase();
    tenant = await createSyntheticTenant(db.owner, 'Sides');
    for (const [dealId, initiatedBy] of [[sellerLed, 'SELLER'], [hidden, 'SELLER']] as const) {
      await db.owner.query(
        `INSERT INTO deals (id, organization_id, name, target_name, transaction_type, created_by, updated_at, initiated_by)
         VALUES ($1, $2, 'Side pact (synthetic)', 'Side Target', 'PRIVATE_ACQUIRER', $3, now(), $4)`,
        [dealId, tenant.organizationId, tenant.userId, initiatedBy],
      );
    }
    // Each person: their role on each pact (absent: no membership), and whether it is active.
    const seats: Record<string, [string, string, string][]> = {
      lead: [[buyerLed(), 'DEAL_LEAD', 'ACTIVE'], [sellerLed, 'DEAL_LEAD', 'ACTIVE'], [hidden, 'ANALYST', 'ACTIVE']],
      contributor: [[buyerLed(), 'TARGET_CONTRIBUTOR', 'ACTIVE'], [sellerLed, 'TARGET_CONTRIBUTOR', 'ACTIVE']],
      viewer: [[buyerLed(), 'VIEWER', 'ACTIVE'], [sellerLed, 'TARGET_CONTRIBUTOR', 'REVOKED']],
      revoked: [[buyerLed(), 'ANALYST', 'REVOKED'], [sellerLed, 'ANALYST', 'SUSPENDED']],
    };
    for (const [name, rows] of Object.entries(seats)) {
      const userId = newId();
      people[name] = userId;
      await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name) VALUES ($1, $2, $3)`, [userId, `auth0|sides-${userId}`, `Sides ${name}`]);
      for (const [dealId, role, status] of rows) {
        await db.owner.query(
          `INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role, status) VALUES ($1, $2, $3, $4, $5::deal_role, $6::membership_status)`,
          [newId(), tenant.organizationId, dealId, userId, role, status],
        );
      }
    }
  }, 60_000);

  afterAll(async () => {
    await db?.stop();
  });

  it('no policy calls a side function, or parses the caller\'s pact list, per row', async () => {
    const rows = await db.owner.query<{ policy: string }>(
      `SELECT tablename || '.' || policyname AS policy FROM pg_policies
        WHERE coalesce(qual, '') || ' ' || coalesce(with_check, '')
              ~ '(app_is_(buyer_side|own_side|seller_party|seller_contributor|seller_side)\\(|ANY \\(app_current_(investor_)?deal_ids\\(\\)\\))'`,
    );
    expect(rows.rows.map((row) => row.policy)).toEqual([]);
  });

  it('no policy asks the argument-free membership checks per row: each is read once, in a subquery', async () => {
    const rows = await db.owner.query<{ policy: string; text: string }>(
      `SELECT tablename || '.' || policyname AS policy, coalesce(qual, '') || ' ' || coalesce(with_check, '') AS text FROM pg_policies`,
    );
    const perRow = rows.rows.filter((row) => /app_is_(org_member|buyer_analyst)\(\)/.test(row.text.replace(/SELECT app_is_(org_member|buyer_analyst)\(\)/g, '')));
    expect(perRow.map((row) => row.policy)).toEqual([]);
    expect(rows.rows.some((row) => row.text.includes('SELECT app_is_org_member()'))).toBe(true);
  });

  it('each set answers exactly as the old per-row function did, for every person, pact and context', async () => {
    const deals = [buyerLed(), sellerLed, hidden];
    // The pact the caller can see decides whether it counts as seller-led: try with and without the hidden one.
    const contexts = [deals, [buyerLed(), sellerLed]];
    let compared = 0;
    for (const [name, userId] of Object.entries(people)) {
      for (const visible of contexts) {
        await db.owner.exec('BEGIN');
        try {
          await db.owner.exec('SET LOCAL ROLE pactlab_app');
          await db.owner.query(
            `SELECT set_config('app.organization_id', $1, true), set_config('app.user_id', $2, true), set_config('app.deal_ids', $3, true)`,
            [tenant.organizationId, userId, `{${visible.join(',')}}`],
          );
          for (const [oldFunction, set] of SIDES) {
            for (const dealId of deals) {
              const row = await db.owner.query<{ old: boolean; now: boolean }>(
                `SELECT ${oldFunction}($1::uuid) AS old, $1::uuid IN (SELECT ${set}()) AS now`,
                [dealId],
              );
              expect({ name, oldFunction, dealId, visible: visible.length, answer: row.rows[0]?.now }).toEqual({
                name, oldFunction, dealId, visible: visible.length, answer: row.rows[0]?.old,
              });
              compared++;
            }
          }
        } finally {
          await db.owner.exec('ROLLBACK');
        }
      }
    }
    expect(compared).toBe(4 * 2 * SIDES.length * 3);
  });

  it('the sets say something: the lead is on the own side of both pacts, the contributor is the seller party of the buyer-led one', async () => {
    await db.owner.exec('BEGIN');
    try {
      await db.owner.exec('SET LOCAL ROLE pactlab_app');
      const read = async (userId: string, set: string) => {
        await db.owner.query(
          `SELECT set_config('app.organization_id', $1, true), set_config('app.user_id', $2, true), set_config('app.deal_ids', $3, true)`,
          [tenant.organizationId, userId, `{${[buyerLed(), sellerLed].join(',')}}`],
        );
        const rows = await db.owner.query<{ id: string }>(`SELECT id::text FROM ${set}() AS id ORDER BY 1`);
        return rows.rows.map((row) => row.id).sort();
      };
      expect(await read(people['lead']!, 'app_seller_side_deals')).toEqual([sellerLed]);
      expect(await read(people['lead']!, 'app_seller_party_deals')).toEqual([sellerLed]);
      expect(await read(people['contributor']!, 'app_seller_party_deals')).toEqual([buyerLed()]);
      expect(await read(people['revoked']!, 'app_own_side_deals')).toEqual([]);
    } finally {
      await db.owner.exec('ROLLBACK');
    }
  });

  it('the runtime role cannot read memberships through the sets beyond its own', async () => {
    await db.owner.exec('BEGIN');
    try {
      await db.owner.exec('SET LOCAL ROLE pactlab_app');
      await db.owner.query(
        `SELECT set_config('app.organization_id', $1, true), set_config('app.user_id', $2, true), set_config('app.deal_ids', $3, true)`,
        [newId(), people['lead']!, `{${buyerLed()}}`],
      );
      const rows = await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM app_own_side_deals()`);
      expect(rows.rows[0]?.n).toBe(0);
    } finally {
      await db.owner.exec('ROLLBACK');
    }
  });
});
