import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  addSyntheticDealMember,
  createSyntheticTenant,
  startTestDatabase,
  type SyntheticTenant,
  type TestDatabase,
} from '@pactlab/db/testing';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
type Body = Record<string, unknown>;
type Method = 'GET' | 'POST' | 'PUT';
type Disclosure = {
  stage: string;
  viewer: string;
  revoked: { label: string } | null;
  trust: { level: number; label: string };
  revenueByYear: { year: string; amount: string }[];
  concentration: { largest: string; top5: string };
  customers: { key: string; label: string; name: string | null; share: string }[];
};
type Source = {
  id: string;
  trustLevel: number;
  status: string;
  revokedLabel: string | null;
  accountRef: string;
  provenance: {
    endpoint: string;
    sha256: string;
    requestId: string | null;
    bodyRetained: boolean;
  }[];
};

/**
 * T-200 slice 1 acceptance: a seller connects QuickBooks (the fixture) and Pactlab pulls server-side;
 * evidence carries provenance and level 4, restricted from the buyer. The buyer sees aggregates at the
 * teaser, pseudonyms after the NDA and names only once the seller releases them after the LOI; every earlier
 * stage is denied. The cooked-books company raises the account-history, number-pattern and identity drafts;
 * its clean twin raises none. Revoking stops pulls and labels the data.
 */
describe('verified source extraction: the ledger (T-200)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let clean: SyntheticTenant;
  let b: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let sourceId = '';

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setSubject(subject)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);
  async function call(who: string, method: Method, url: string, payload?: Body) {
    const response = await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${tokens[who]!}` },
      ...(payload ? { payload } : {}),
    });
    return {
      status: response.statusCode,
      body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body,
      text: response.body,
    };
  }
  const deal = (path: string, dealId = a.dealId) => `/v1/deals/${dealId}${path}`;
  const disclosure = async (who: string) => {
    const response = await call(who, 'GET', deal(`/verified-sources/${sourceId}/disclosure`));
    expect(response.status, response.text).toBe(200);
    return response.body as unknown as Disclosure;
  };

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Closer');
    clean = await createSyntheticTenant(db.owner, 'Honest');
    b = await createSyntheticTenant(db.owner, 'Other');
    for (const tenant of [a, clean])
      await db.owner.query(
        `UPDATE deals SET target_name = 'Northwind Analytics, Inc. (synthetic)' WHERE id = $1`,
        [tenant.dealId],
      );
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({
        issuer: ISSUER,
        audience: AUDIENCE,
        keys: createLocalJWKSet({ keys: [jwk] }),
      }),
      logger: createLogger('api-test', { level: 'silent' }),
      signing: { fixture: true, docusign: null },
      foresightAutoBaseline: false,
      documents: {
        objectStore: new InMemoryObjectStore(),
        malwareScanner: new SignatureMalwareScanner(),
      },
      verifiedSources: {
        keySecret: 'test-disclosure-key-test-disclosure-key',
        now: () => new Date('2026-11-29T12:00:00Z'),
      },
    });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    ids['lead'] = a.userId;
    tokens['cleanLead'] = await token(clean.subject, clean.auth0OrganizationId);
    tokens['other'] = await token(b.subject, b.auth0OrganizationId);
    for (const [name, role] of [
      ['analyst', 'ANALYST'],
      ['seller', 'TARGET_CONTRIBUTOR'],
    ] as const) {
      const member = await addSyntheticDealMember(db.owner, a, role);
      tokens[name] = await token(member.subject, a.auth0OrganizationId);
      ids[name] = member.userId;
    }
    const cleanSeller = await addSyntheticDealMember(db.owner, clean, 'TARGET_CONTRIBUTOR');
    tokens['cleanSeller'] = await token(cleanSeller.subject, clean.auth0OrganizationId);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('only the seller connects; the pull is server-side, level 4, with provenance per response', async () => {
    expect(
      (
        await call('lead', 'POST', deal('/verified-sources/quickbooks'), {
          company: 'northwind-cooked',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call('other', 'POST', deal('/verified-sources/quickbooks'), {
          company: 'northwind-cooked',
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call('seller', 'POST', deal('/verified-sources/quickbooks'), {
          mode: 'LIVE',
          company: 'northwind-cooked',
        })
      ).body['code'],
    ).toBe('LIVE_CONSENT_NOT_CONFIGURED');
    const connected = await call('seller', 'POST', deal('/verified-sources/quickbooks'), {
      company: 'northwind-cooked',
    });
    expect(connected.status, connected.text).toBe(201);
    const source = connected.body as unknown as Source;
    sourceId = source.id;
    expect(source).toMatchObject({
      trustLevel: 4,
      status: 'ACTIVE',
      accountRef: '9130350000000002',
    });
    expect(source.provenance.length).toBeGreaterThan(0);
    expect(
      source.provenance.every(
        (p) => /^[0-9a-f]{64}$/.test(p.sha256) && p.requestId && p.bodyRetained,
      ),
    ).toBe(true);
    // The buyer sees the source and its provenance, never the rows.
    const listed = (await call('lead', 'GET', deal('/verified-sources'))).body['items'] as Source[];
    expect(listed.map((s) => s.id)).toEqual([sourceId]);
    const evidence = await db.owner.query<{ n: number; lo: number; hi: number; cited: boolean; restricted: boolean }>(
      `SELECT count(*)::int AS n, min(trust_level) AS lo, max(trust_level) AS hi, bool_and(provider_pull_id IS NOT NULL) AS cited, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted FROM evidence_items WHERE connection_id = $1`,
      [sourceId],
    );
    expect(evidence.rows[0]).toMatchObject({ lo: 4, hi: 4, cited: true, restricted: true });
    expect(Number(evidence.rows[0]?.n)).toBeGreaterThan(1000);
    const browsed = await call('lead', 'GET', deal('/evidence?limit=100'));
    expect(browsed.text).not.toContain('Customer 01 (synthetic)');
  });

  it('at the teaser the buyer sees aggregates and the trust badge only', async () => {
    const view = await disclosure('lead');
    expect(view).toMatchObject({
      stage: 'TEASER',
      viewer: 'BUYER',
      trust: { level: 4 },
      customers: [],
    });
    expect(view.revenueByYear.map((r) => r.year)).toEqual(['2023', '2024', '2025', '2026']);
    expect(Number(view.concentration.largest)).toBeGreaterThan(0);
    const seller = await disclosure('seller');
    expect(seller.viewer).toBe('SELLER');
    expect(seller.customers[0]?.name).toMatch(/\(synthetic\)/);
  });

  it('after the NDA, pseudonyms; a release before the LOI still names no one', async () => {
    expect(
      (await call('lead', 'POST', deal('/verified-sources/nda'), { signedOn: '2026-11-01' }))
        .status,
    ).toBe(403);
    expect(
      (await call('seller', 'POST', deal('/verified-sources/nda'), { signedOn: '2026-11-01' }))
        .status,
    ).toBe(201);
    const view = await disclosure('lead');
    expect(view.stage).toBe('NDA');
    expect(view.customers[0]).toMatchObject({ label: 'Customer A', name: null });
    expect(JSON.stringify(view)).not.toContain('(synthetic)');
    expect(
      (await call('lead', 'POST', deal(`/verified-sources/${sourceId}/releases`), { scope: 'ALL' }))
        .status,
    ).toBe(403);
    expect(
      (
        await call('seller', 'POST', deal(`/verified-sources/${sourceId}/releases`), {
          scope: 'ALL',
        })
      ).status,
    ).toBe(201);
    expect(JSON.stringify(await disclosure('lead'))).not.toContain('(synthetic)');
  });

  it('after the LOI, names only where the seller released them, audited as unmasked reads', async () => {
    const first = (await disclosure('lead')).customers[0]!;
    // A countersigned letter with exclusivity running (the letter flow is covered by T-119's tests): seeded
    // directly, past the letter's own foreign keys and guards.
    await db.owner.query(`SET session_replication_role = replica`);
    try {
      await db.owner.query(
        `INSERT INTO loi_versions (id, organization_id, deal_id, batch_id, version, status, fields, created_by, sent_at, countersigned_at, exclusivity_ends_at)
         VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 1, 'COUNTERSIGNED', '{}'::jsonb, $3, '2026-11-18T00:00:00Z', '2026-11-20T00:00:00Z', '2027-01-20T00:00:00Z')`,
        [a.organizationId, a.dealId, ids['lead']],
      );
    } finally {
      await db.owner.query(`SET session_replication_role = DEFAULT`);
    }
    const named = await disclosure('lead');
    expect(named.stage).toBe('LOI');
    expect(named.customers.every((c) => c.name?.endsWith('(synthetic)'))).toBe(true);
    // Withdraw the release, then release one customer only.
    const releases = await db.owner.query<{ id: string }>(
      `SELECT id FROM disclosure_releases WHERE deal_id = $1 AND withdraws_id IS NULL`,
      [a.dealId],
    );
    expect(
      (
        await call('seller', 'POST', deal(`/verified-sources/${sourceId}/releases`), {
          scope: 'WITHDRAW',
          withdraws: releases.rows[0]?.id,
        })
      ).status,
    ).toBe(201);
    expect((await disclosure('lead')).customers.every((c) => c.name === null)).toBe(true);
    expect(
      (
        await call('seller', 'POST', deal(`/verified-sources/${sourceId}/releases`), {
          scope: 'RECORDS',
          customerKeys: [first.key],
        })
      ).status,
    ).toBe(201);
    const one = await disclosure('lead');
    expect(one.customers.filter((c) => c.name !== null).map((c) => c.key)).toEqual([first.key]);
    const audit = await db.owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'disclosure.unmasked_read'`,
      [a.dealId],
    );
    expect(audit.rows[0]?.n).toBeGreaterThanOrEqual(2);
    expect(
      (await call('other', 'GET', deal(`/verified-sources/${sourceId}/disclosure`))).status,
    ).toBe(404);
  });

  it('forensics on the cooked books raise the account-history, number-pattern and identity drafts, once', async () => {
    expect(
      (await call('seller', 'POST', deal(`/verified-sources/${sourceId}/forensics`))).status,
    ).toBe(403);
    const run = await call('lead', 'POST', deal(`/verified-sources/${sourceId}/forensics`));
    expect(run.status, run.text).toBe(201);
    const results = run.body['results'] as { check: string; outcome: string }[];
    const flagged = new Set(results.filter((r) => r.outcome === 'FLAG').map((r) => r.check));
    for (const check of [
      'COMPANY_AGE',
      'POSTING_LAG',
      'IDENTITY',
      'BENFORD',
      'ROUND_AMOUNTS',
      'SMOOTH_SERIES',
      'DUPLICATE_DOCUMENT_NUMBERS',
    ])
      expect(flagged, check).toContain(check);
    expect(results.find((r) => r.check === 'EDIT_ACTIVITY')?.outcome).toBe('NOT_AVAILABLE');
    const drafted = run.body['drafted'] as number;
    expect(drafted).toBeGreaterThanOrEqual(7);
    const findings = await db.owner.query<{ title: string; status: string; evidence_item_id: string }>(
      `SELECT f.title, f.status, l.evidence_item_id FROM findings f JOIN finding_evidence_links l ON l.finding_id = f.id WHERE f.deal_id = $1 AND f.fingerprint LIKE 'forensics:%'`,
      [a.dealId],
    );
    expect(findings.rows.length).toBe(drafted);
    expect(findings.rows.every((row) => row.status === 'DRAFT')).toBe(true);
    // Each draft cites buyer-visible evidence the buyer can open.
    const cited = await call('lead', 'GET', deal(`/evidence/${findings.rows[0]?.evidence_item_id}`));
    expect(cited.status, cited.text).toBe(200);
    const again = await call('lead', 'POST', deal(`/verified-sources/${sourceId}/forensics`));
    expect(again.body['drafted']).toBe(0);
    // The seller never sees the drafts.
    const sellerFindings = await call('seller', 'GET', deal('/findings'));
    expect(sellerFindings.text).not.toContain('company file');
  });

  it("the clean twin's ledger raises none", async () => {
    const connected = await call(
      'cleanSeller',
      'POST',
      deal('/verified-sources/quickbooks', clean.dealId),
      { company: 'northwind-clean' },
    );
    expect(connected.status, connected.text).toBe(201);
    const run = await call(
      'cleanLead',
      'POST',
      deal(`/verified-sources/${(connected.body as unknown as Source).id}/forensics`, clean.dealId),
    );
    expect(run.status, run.text).toBe(201);
    const flagged = (run.body['results'] as { check: string; outcome: string }[])
      .filter((r) => r.outcome === 'FLAG')
      .map((r) => r.check);
    expect(flagged).toEqual([]);
    expect(run.body['drafted']).toBe(0);
  });

  it('revoking stops pulls and labels the existing data', async () => {
    expect((await call('lead', 'POST', deal(`/verified-sources/${sourceId}/revoke`))).status).toBe(
      403,
    );
    const revoked = await call('seller', 'POST', deal(`/verified-sources/${sourceId}/revoke`));
    expect(revoked.status, revoked.text).toBe(201);
    expect(revoked.body['status']).toBe('REVOKED');
    expect(revoked.body['revokedLabel']).toMatch(
      /^Connection revoked on \d{4}-\d{2}-\d{2}; data pulled before then$/,
    );
    expect(
      (await call('seller', 'POST', deal(`/verified-sources/${sourceId}/pull`))).body['code'],
    ).toBe('CONNECTION_REVOKED');
    const view = await disclosure('lead');
    expect(view.revoked?.label).toContain('Connection revoked on');
    expect(view.revenueByYear.length).toBeGreaterThan(0);
  });
});
