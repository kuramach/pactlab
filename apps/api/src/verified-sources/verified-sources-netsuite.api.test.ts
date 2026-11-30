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
type Source = {
  id: string;
  provider: string;
  trustLevel: number;
  accountRef: string;
  provenance: { endpoint: string; sha256: string; requestId: string | null; bodyRetained: boolean }[];
};
type Result = { check: string; outcome: string; detail: string };

/**
 * T-200f acceptance: NetSuite on the T-200 seams. A seller connects a synthetic NetSuite account and
 * Pactlab pulls it server-side through SuiteQL, level 4 with provenance, restricted from the buyer. The
 * same forensics run over it unchanged: the cooked account raises the posting-lag, identity and
 * number-pattern drafts, worded for NetSuite; company age is NOT_AVAILABLE (NetSuite states no account
 * creation date) and the invoices' system notes are read. The clean twin raises none.
 */
describe('verified source extraction: NetSuite (T-200f)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let cooked: SyntheticTenant;
  let clean: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setSubject(subject)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);
  async function call(who: string, url: string, payload?: Body) {
    const response = await app.inject({
      method: payload ? 'POST' : 'GET',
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
  const deal = (dealId: string, path: string) => `/v1/deals/${dealId}${path}`;

  beforeAll(async () => {
    db = await startTestDatabase();
    cooked = await createSyntheticTenant(db.owner, 'Heron');
    clean = await createSyntheticTenant(db.owner, 'Steady');
    for (const tenant of [cooked, clean])
      await db.owner.query(`UPDATE deals SET target_name = 'Heron Logistics Inc (synthetic)' WHERE id = $1`, [tenant.dealId]);
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'silent' }),
      signing: { fixture: true, docusign: null },
      foresightAutoBaseline: false,
      documents: { objectStore: new InMemoryObjectStore(), malwareScanner: new SignatureMalwareScanner() },
      verifiedSources: { keySecret: 'test-disclosure-key-test-disclosure-key', now: () => new Date('2026-11-29T12:00:00Z') },
    });
    tokens['lead'] = await token(cooked.subject, cooked.auth0OrganizationId);
    tokens['cleanLead'] = await token(clean.subject, clean.auth0OrganizationId);
    const seller = await addSyntheticDealMember(db.owner, cooked, 'TARGET_CONTRIBUTOR');
    tokens['seller'] = await token(seller.subject, cooked.auth0OrganizationId);
    const cleanSeller = await addSyntheticDealMember(db.owner, clean, 'TARGET_CONTRIBUTOR');
    tokens['cleanSeller'] = await token(cleanSeller.subject, clean.auth0OrganizationId);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  let sourceId = '';

  it('only the seller connects; the pull is server-side, level 4, with provenance per response', async () => {
    expect((await call('lead', deal(cooked.dealId, '/verified-sources/netsuite'), { account: 'heron-cooked' })).status).toBe(403);
    expect((await call('seller', deal(cooked.dealId, '/verified-sources/netsuite'), { account: '1234567' })).body['code']).toBe('UNKNOWN_FIXTURE');
    expect((await call('seller', deal(cooked.dealId, '/verified-sources/netsuite'), { account: 'heron-cooked', mode: 'LIVE' })).status).toBe(400);
    const connected = await call('seller', deal(cooked.dealId, '/verified-sources/netsuite'), { account: 'heron-cooked' });
    expect(connected.status, connected.text).toBe(201);
    const source = connected.body as unknown as Source;
    sourceId = source.id;
    expect(source).toMatchObject({ provider: 'netsuite', trustLevel: 4, accountRef: '9900002' });
    expect(source.provenance.length).toBeGreaterThan(0);
    // NetSuite documents no request-id header, so none is claimed.
    expect(source.provenance.every((p) => p.endpoint.startsWith('/services/rest/query/v1/suiteql?') && /^[0-9a-f]{64}$/.test(p.sha256) && p.requestId === null && p.bodyRetained)).toBe(true);
    const evidence = await db.owner.query<{ type: string; n: number; lo: number; restricted: boolean }>(
      `SELECT evidence_type AS type, count(*)::int AS n, min(trust_level) AS lo, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted FROM evidence_items WHERE connection_id = $1 GROUP BY evidence_type`,
      [sourceId],
    );
    const byType = new Map(evidence.rows.map((row) => [row.type, row]));
    expect(byType.get('ledger.company')?.n).toBe(1);
    expect(Number(byType.get('ledger.transaction')?.n)).toBeGreaterThan(1000);
    expect(Number(byType.get('ledger.history')?.n)).toBeGreaterThan(0);
    expect(evidence.rows.every((row) => row.lo === 4 && row.restricted)).toBe(true);
    // System notes keep what changed and when, never who or the values.
    const history = await db.owner.query<{ canonical: Record<string, string> }>(`SELECT canonical FROM evidence_items WHERE connection_id = $1 AND evidence_type = 'ledger.history' LIMIT 1`, [sourceId]);
    expect(Object.keys(history.rows[0]?.canonical ?? {}).sort()).toEqual(['changed_at', 'changes', 'field', 'kind', 'record_id']);
  });

  it('the buyer sees the stage view built from NetSuite records the same way', async () => {
    const view = await call('lead', deal(cooked.dealId, `/verified-sources/${sourceId}/disclosure`));
    expect(view.status, view.text).toBe(200);
    expect(view.body).toMatchObject({ stage: 'TEASER', viewer: 'BUYER', customers: [] });
    expect((view.body['revenueByYear'] as unknown[]).length).toBe(4);
    expect(view.text).not.toContain('Customer 01 (synthetic)');
  });

  it('the same forensics raise the posting-lag, identity and number-pattern drafts, worded for NetSuite', async () => {
    const run = await call('lead', deal(cooked.dealId, `/verified-sources/${sourceId}/forensics`), {});
    expect(run.status, run.text).toBe(201);
    const results = run.body['results'] as Result[];
    const outcome = (check: string) => results.find((r) => r.check === check)?.outcome;
    for (const check of ['POSTING_LAG', 'IDENTITY', 'ROUND_AMOUNTS', 'SMOOTH_SERIES', 'DUPLICATE_DOCUMENT_NUMBERS']) expect(outcome(check), check).toBe('FLAG');
    expect(outcome('COMPANY_AGE')).toBe('NOT_AVAILABLE');
    expect(results.find((r) => r.check === 'EDIT_ACTIVITY')?.detail).toBe('The audit log was read but no check is defined for it yet.');
    expect(JSON.stringify(results)).not.toContain('QuickBooks');
    expect(results.find((r) => r.check === 'POSTING_LAG' && r.outcome === 'FLAG')?.detail).toContain('created in NetSuite between');
    const findings = await db.owner.query<{ description: string; status: string }>(
      `SELECT description, status FROM findings WHERE deal_id = $1 AND fingerprint LIKE 'forensics:%'`,
      [cooked.dealId],
    );
    expect(findings.rows.length).toBe(run.body['drafted']);
    expect(findings.rows.every((row) => row.status === 'DRAFT' && row.description.includes('Read from NetSuite server to server'))).toBe(true);
  });

  it("the clean twin's account raises none", async () => {
    const connected = await call('cleanSeller', deal(clean.dealId, '/verified-sources/netsuite'), { account: 'heron-clean' });
    expect(connected.status, connected.text).toBe(201);
    const run = await call('cleanLead', deal(clean.dealId, `/verified-sources/${(connected.body as unknown as Source).id}/forensics`), {});
    expect(run.status, run.text).toBe(201);
    expect((run.body['results'] as Result[]).filter((r) => r.outcome === 'FLAG').map((r) => r.check)).toEqual([]);
    expect(run.body['drafted']).toBe(0);
  });

  it('revoking a fixture stops pulls', async () => {
    const revoked = await call('seller', deal(cooked.dealId, `/verified-sources/${sourceId}/revoke`), {});
    expect(revoked.status, revoked.text).toBe(201);
    expect(revoked.body['status']).toBe('REVOKED');
    expect((await call('seller', deal(cooked.dealId, `/verified-sources/${sourceId}/pull`), {})).body['code']).toBe('CONNECTION_REVOKED');
  });
});
