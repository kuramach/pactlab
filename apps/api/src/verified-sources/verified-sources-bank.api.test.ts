import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PlaidClient, PlaidFixtureTransport, type SecretStore } from '@pactlab/connectors';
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
type Method = 'GET' | 'POST' | 'PATCH';
type Source = { id: string; kind: string; trustLevel: number; status: string; accountRef: string; provenance: { endpoint: string; requestId: string | null; sha256: string }[] };
type Disclosure = {
  stage: string;
  kind: string;
  trust: { level: number; label: string; triangulated: string[] };
  bank: { accountCount: number; accounts: { label: string }[]; depositsByYear: { year: string; amount: string }[] } | null;
};
type Run = { results: { key: string; outcome: string; title: string; periods: unknown[] }[]; drafted: number };

class MemoryStore implements SecretStore {
  readonly values = new Map<string, string>();
  async put(ref: string, value: string) {
    this.values.set(ref, value);
  }
  async get(ref: string) {
    const value = this.values.get(ref);
    if (value === undefined) throw new Error('missing');
    return value;
  }
  async delete(ref: string) {
    this.values.delete(ref);
  }
}

/**
 * T-200d acceptance: the bank feed. The seller connects a bank (a synthetic one, and one through Plaid Link
 * replayed in Plaid's documented shapes); records carry provenance with Plaid's request id, level 4, the
 * bank's mask and an HMAC, never an account id. The buyer compares the bank with the ledger: the honest
 * company agrees (the ledger becomes level 5), the cooked one doesn't (a cited −1 draft). The pact's cap on
 * bank accounts refuses a sixth account. Revoking, and withdrawing the pact, remove the Item at Plaid.
 */
describe('verified sources: the bank feed (T-200d)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let clean: SyntheticTenant;
  let cooked: SyntheticTenant;
  let other: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const secrets = new MemoryStore();
  const plaidCalls: { path: string; body: Body }[] = [];
  const now = () => new Date('2026-11-29T12:00:00Z');
  const replay = new PlaidFixtureTransport('northwind-clean', { now });
  let items = 0;

  /** Plaid replayed: Link and exchange in Plaid's documented shapes, the synthetic bank's accounts and transactions. */
  const plaidFetch = (async (url: URL | string, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const body = JSON.parse(String(init?.body ?? '{}')) as Body;
    plaidCalls.push({ path, body });
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
    if (path === '/link/token/create') return json({ link_token: 'link-sandbox-0000-test', expiration: '2026-11-29T16:00:00Z', request_id: 'req-link' });
    if (path === '/item/public_token/exchange') {
      items += 1;
      return json({ access_token: `access-sandbox-item-${items}`, item_id: `item-live-${items}`, request_id: `req-exchange-${items}` });
    }
    if (path === '/item/remove') return json({ request_id: 'req-remove' });
    if (path === '/identity/get') return new Response((await replay.identity()).body, { status: 200 });
    if (path === '/transactions/get') {
      const options = body['options'] as { offset: number };
      return new Response((await replay.transactions(String(body['start_date']), String(body['end_date']), options.offset)).body, { status: 200 });
    }
    return new Response(JSON.stringify({ error_type: 'INVALID_REQUEST', error_code: 'NOT_FOUND' }), { status: 400 });
  }) as typeof fetch;

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, method: Method, url: string, payload?: Body) {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }
  const at = (tenant: SyntheticTenant, path: string) => `/v1/deals/${tenant.dealId}/verified-sources${path}`;

  beforeAll(async () => {
    db = await startTestDatabase();
    clean = await createSyntheticTenant(db.owner, 'Honest');
    cooked = await createSyntheticTenant(db.owner, 'Cooked');
    other = await createSyntheticTenant(db.owner, 'Other');
    for (const tenant of [clean, cooked]) await db.owner.query(`UPDATE deals SET target_name = 'Northwind Analytics, Inc. (synthetic)' WHERE id = $1`, [tenant.dealId]);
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
      verifiedSources: {
        keySecret: 'test-disclosure-key-test-disclosure-key',
        now,
        plaid: { client: new PlaidClient({ clientId: 'clientid0000000000000000', secret: 'secret00000000000000000000000000', environment: 'sandbox', fetch: plaidFetch, now }), secrets },
      },
    });
    tokens['cleanLead'] = await token(clean.subject, clean.auth0OrganizationId);
    tokens['cookedLead'] = await token(cooked.subject, cooked.auth0OrganizationId);
    tokens['other'] = await token(other.subject, other.auth0OrganizationId);
    for (const [name, tenant] of [['cleanSeller', clean], ['cookedSeller', cooked]] as const) {
      const member = await addSyntheticDealMember(db.owner, tenant, 'TARGET_CONTRIBUTOR');
      tokens[name] = await token(member.subject, tenant.auth0OrganizationId);
    }
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('only the seller connects a bank; records carry Plaid request ids, level 4, the mask and an HMAC', async () => {
    expect((await call('cleanLead', 'POST', at(clean, '/bank'), { bank: 'northwind-clean' })).status).toBe(403);
    expect((await call('other', 'POST', at(clean, '/bank'), { bank: 'northwind-clean' })).status).toBe(404);
    expect((await call('cleanSeller', 'POST', at(clean, '/bank'), { bank: 'not-a-bank' })).body['code']).toBe('UNKNOWN_FIXTURE');
    const connected = await call('cleanSeller', 'POST', at(clean, '/bank'), { bank: 'northwind-clean' });
    expect(connected.status, connected.text).toBe(201);
    const source = connected.body as unknown as Source;
    expect(source).toMatchObject({ kind: 'BANK', trustLevel: 4, status: 'ACTIVE', accountRef: 'item-synthetic-northwind-clean' });
    expect(source.provenance.every((p) => p.requestId?.startsWith('fixture-') && /^[0-9a-f]{64}$/.test(p.sha256))).toBe(true);
    const rows = await db.owner.query<{ evidence_type: string; canonical: Record<string, string>; trust_level: number; visibility: string }>(
      `SELECT evidence_type, canonical, trust_level, visibility FROM evidence_items WHERE connection_id = $1`,
      [source.id],
    );
    expect(rows.rows.every((r) => r.trust_level === 4 && r.visibility === 'SELLER_RESTRICTED')).toBe(true);
    const accounts = rows.rows.filter((r) => r.evidence_type === 'bank.account');
    expect(accounts.map((a) => a.canonical['mask']).sort()).toEqual(['4321', '5432']);
    expect(accounts.every((a) => /^[0-9a-f]{32}$/.test(a.canonical['account_key'] ?? ''))).toBe(true);
    expect(JSON.stringify(rows.rows)).not.toMatch(/acc-northwind|finance@example\.com|555 555/);
  });

  it('at the teaser the buyer sees deposits by year and an account count, after the NDA the accounts by mask', async () => {
    const [source] = (await call('cleanLead', 'GET', at(clean, ''))).body['items'] as Source[];
    const teaser = (await call('cleanLead', 'GET', at(clean, `/${source!.id}/disclosure`))).body as unknown as Disclosure;
    expect(teaser).toMatchObject({ stage: 'TEASER', kind: 'BANK' });
    expect(teaser.bank).toMatchObject({ accountCount: 2, accounts: [] });
    expect(teaser.bank!.depositsByYear.map((y) => y.year)).toEqual(['2024', '2025', '2026']);
    expect((await call('cleanSeller', 'POST', at(clean, '/nda'), { signedOn: '2026-11-01' })).status).toBe(201);
    const nda = (await call('cleanLead', 'GET', at(clean, `/${source!.id}/disclosure`))).body as unknown as Disclosure;
    expect(nda.bank!.accounts.map((a) => a.label).sort()).toEqual(['Business Checking ••4321', 'Business Savings ••5432']);
  });

  it('the honest ledger agrees with the bank: a pass, and the ledger reads level 5', async () => {
    expect((await call('cleanSeller', 'POST', at(clean, '/quickbooks'), { company: 'northwind-clean' })).status).toBe(201);
    expect((await call('cleanSeller', 'POST', at(clean, '/triangulate'))).status).toBe(403);
    const run = await call('cleanLead', 'POST', at(clean, '/triangulate'));
    expect(run.status, run.text).toBe(201);
    const result = run.body as unknown as Run;
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({ key: 'triangulation:ledger-bank', outcome: 'PASS' });
    expect(result.results[0]!.periods.length).toBeGreaterThanOrEqual(6);
    expect(result.drafted).toBe(0);
    const ledger = ((await call('cleanLead', 'GET', at(clean, ''))).body['items'] as Source[]).find((s) => s.kind === 'LEDGER')!;
    const view = (await call('cleanLead', 'GET', at(clean, `/${ledger.id}/disclosure`))).body as unknown as Disclosure;
    expect(view.trust.level).toBe(5);
    expect(view.trust.label).toMatch(/^Triangulated: Ledger revenue \(QuickBooks Online\) verified against bank deposits \(Plaid\): matches within /);
  });

  it('the cooked ledger claims more than the bank received: a cited −1 draft, and the ledger stays level 4', async () => {
    expect((await call('cookedSeller', 'POST', at(cooked, '/quickbooks'), { company: 'northwind-cooked' })).status).toBe(201);
    expect((await call('cookedSeller', 'POST', at(cooked, '/bank'), { bank: 'northwind-cooked' })).status).toBe(201);
    const run = (await call('cookedLead', 'POST', at(cooked, '/triangulate'))).body as unknown as Run;
    expect(run.results[0]).toMatchObject({ key: 'triangulation:ledger-bank', outcome: 'FLAG' });
    expect(run.results[0]!.title).toBe("Ledger revenue (QuickBooks Online) doesn't match bank deposits (Plaid)");
    expect(run.drafted).toBe(1);
    const again = (await call('cookedLead', 'POST', at(cooked, '/triangulate'))).body as unknown as Run;
    expect(again.drafted).toBe(0);
    const findings = await db.owner.query<{ status: string; direction: number }>(`SELECT status, direction FROM findings WHERE deal_id = $1 AND fingerprint LIKE 'forensics:%triangulation:ledger-bank%'`, [cooked.dealId]);
    expect(findings.rows).toEqual([{ status: 'DRAFT', direction: -1 }]);
    const ledger = ((await call('cookedLead', 'GET', at(cooked, ''))).body['items'] as Source[]).find((s) => s.kind === 'LEDGER')!;
    const view = (await call('cookedLead', 'GET', at(cooked, `/${ledger.id}/disclosure`))).body as unknown as Disclosure;
    expect(view.trust.level).toBe(4);
  });

  it('the cap on bank accounts refuses a connection past it, and says so', async () => {
    const listed = (await call('cleanSeller', 'GET', at(clean, ''))).body;
    expect(listed).toMatchObject({ bankAccountCap: 5, bankAccountsConnected: 2, bankLink: true });
    const over = await call('cleanSeller', 'POST', at(clean, '/bank'), { bank: 'northwind-many-accounts' });
    expect(over.status).toBe(422);
    expect(over.body['code']).toBe('BANK_ACCOUNT_CAP');
  });

  it('a live bank through Link: the token stays in the credential store, and revoking removes the Item at Plaid', async () => {
    const start = await call('cookedSeller', 'POST', at(cooked, '/bank/start'), {});
    expect(start.status, start.text).toBe(201);
    expect(start.body['linkToken']).toBe('link-sandbox-0000-test');
    expect(plaidCalls.find((c) => c.path === '/link/token/create')?.body['products']).toEqual(['transactions', 'identity']);
    expect((await call('cookedSeller', 'POST', at(cooked, '/bank/complete'), { publicToken: 'not-a-token' })).status).toBe(400);
    const done = await call('cookedSeller', 'POST', at(cooked, '/bank/complete'), { publicToken: 'public-sandbox-00000000-test' });
    expect(done.status, done.text).toBe(201);
    const source = done.body as unknown as Source;
    expect(source).toMatchObject({ kind: 'BANK', accountRef: 'item-live-1' });
    expect([...secrets.values.values()].some((v) => v.includes('access-sandbox-item-1'))).toBe(true);
    expect(JSON.stringify(source)).not.toContain('access-sandbox');
    const revoked = await call('cookedSeller', 'POST', at(cooked, `/${source.id}/revoke`));
    expect(revoked.body['status']).toBe('REVOKED');
    expect(plaidCalls.some((c) => c.path === '/item/remove' && c.body['access_token'] === 'access-sandbox-item-1')).toBe(true);
    expect([...secrets.values.values()].some((v) => v.includes('access-sandbox-item-1'))).toBe(false);
  });

  it('withdrawing the pact removes every bank feed at Plaid, so billing stops', async () => {
    const done = (await call('cookedSeller', 'POST', at(cooked, '/bank/complete'), { publicToken: 'public-sandbox-00000000-again' })).body as unknown as Source;
    const updated = await call('cookedLead', 'PATCH', `/v1/deals/${cooked.dealId}`, { status: 'ARCHIVED' });
    expect(updated.status, updated.text).toBe(200);
    expect(plaidCalls.some((c) => c.path === '/item/remove' && c.body['access_token'] === 'access-sandbox-item-2')).toBe(true);
    const rows = await db.owner.query<{ id: string; revoked: boolean }>(`SELECT id, revoked_at IS NOT NULL AS revoked FROM connections WHERE deal_id = $1 AND provider = 'plaid'`, [cooked.dealId]);
    expect(rows.rows.every((r) => r.revoked)).toBe(true);
    expect(rows.rows.map((r) => r.id)).toContain(done.id);
    const audit = await db.owner.query<{ target_id: string }>(`SELECT target_id FROM audit_events WHERE deal_id = $1 AND action = 'verified_source.revoked'`, [cooked.dealId]);
    expect(audit.rows.some((r) => r.target_id.includes('pact withdrawn · removed at Plaid: confirmed'))).toBe(true);
  });
});
