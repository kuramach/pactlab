import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemorySecretStore } from '../credentials';
import { LEDGER_COMPANY_EVIDENCE, LEDGER_TRANSACTION_EVIDENCE, sha256 } from './quickbooks';
import { LEDGER_HISTORY_EVIDENCE } from './xero';
import { NETSUITE_QUERIES, NetSuiteError, netSuiteHostLabel, normalizeNetSuitePage, normalizeSubsidiaries, normalizeSystemNotes, pullNetSuite, type NetSuiteTransport } from './netsuite';
import { NetSuiteFixtureTransport } from './netsuite.fixture';
import { NetSuiteLiveTransport } from './netsuite.live';
import { NetSuiteOAuth, netSuiteAccessToken, netSuitePkce, storedNetSuiteRefreshToken } from './netsuite.oauth';

const now = () => new Date('2026-11-29T12:00:00Z');
const page = (items: object[], hasMore = false) => JSON.stringify({ links: [], count: items.length, hasMore, offset: 0, totalResults: items.length, items });

describe('NetSuite normalization', () => {
  it('reads the top-level subsidiary as the company, with no creation date and only the last four of the federal id', () => {
    const body = page([
      { id: '2', name: 'Child', legalname: 'Child Ltd', parent: '1' },
      { id: '1', name: 'A', legalname: 'A Inc', federalidnumber: '12-3456789', country: 'US', parent: null },
    ]);
    const { record, others } = normalizeSubsidiaries('123', body, 'r1');
    expect(record).toMatchObject({ evidenceType: LEDGER_COMPANY_EVIDENCE, sourceSystem: 'netsuite', canonical: { company_name: 'A', legal_name: 'A Inc', created_on: null, tax_id_last4: '6789', country: 'US' } });
    expect(others).toBe(1);
    expect(JSON.stringify(record)).not.toContain('3456789');
  });
  it('reads transactions as decimal strings with their created time, marks voids, and reports rows it cannot read', () => {
    const body = page([
      { id: '7', tranid: 'INV7', trandate: '2026-01-05', createddate: '2026-01-06T10:00:00', lastmodifieddate: '2026-02-01T09:00:00', entity: '55', entityname: 'Buyer', foreigntotal: 1234.5, currency: 'USD', voided: 'T' },
      { id: '8', trandate: '01/05/2026', foreigntotal: 1 },
      { id: '9', trandate: '2026-01-05' },
    ]);
    const read = normalizeNetSuitePage('123', 'invoices', body, 'r2');
    expect(read.skipped).toBe(2);
    expect(read.records[0]).toMatchObject({ evidenceType: LEDGER_TRANSACTION_EVIDENCE, sourceRecordId: 'transaction:7', canonical: { kind: 'INVOICE', amount: '1234.5', created_at: '2026-01-06T10:00:00.000Z', voided: 'true', doc_number: 'INV7', customer_ref: '55' } });
  });
  it('keeps what changed and when from system notes, never who or the values', () => {
    const body = page([{ recordid: '7', field: 'TRANDATE', type: 4, noted_at: '2026-09-21T10:00:00', name: 'Jane Person', oldvalue: '1/1/2024', newvalue: '1/1/2023' }]);
    const { records } = normalizeSystemNotes('123', body, 'r3', 0);
    expect(records[0]).toMatchObject({ evidenceType: LEDGER_HISTORY_EVIDENCE, canonical: { kind: 'INVOICE_HISTORY', record_id: '7', changes: 'Changed', field: 'TRANDATE', changed_at: '2026-09-21T10:00:00.000Z' } });
    expect(JSON.stringify(records)).not.toMatch(/Jane|1\/1\/202/);
  });
  it('refuses a response without its envelope', () => {
    expect(() => normalizeNetSuitePage('1', 'payments', '{}', 'r')).toThrow(NetSuiteError);
    expect(() => normalizeSubsidiaries('1', page([]), 'r')).toThrow(NetSuiteError);
  });
  it('every query is a constant SELECT, and system notes never ask for who or the values', () => {
    for (const q of Object.values(NETSUITE_QUERIES)) expect(q).toMatch(/^SELECT /);
    expect(NETSUITE_QUERIES.invoiceNotes).not.toMatch(/\bname\b|oldvalue|newvalue/);
  });
});

describe('the fixture pull', () => {
  it('records every response with its hash, pages past 1000, and every record names one', async () => {
    const pull = await pullNetSuite(new NetSuiteFixtureTransport('heron-cooked', { now }));
    const keys = new Set(pull.responses.map((r) => r.key));
    expect(pull.records.every((r) => r.responseKey && keys.has(r.responseKey))).toBe(true);
    for (const response of pull.responses) expect(response.sha256).toBe(sha256(response.body));
    expect(pull.records.filter((r) => r.evidenceType === LEDGER_COMPANY_EVIDENCE)).toHaveLength(1);
    expect(pull.responses.filter((r) => r.endpoint.endsWith('#invoices')).length).toBeGreaterThan(1);
    expect(pull.records.filter((r) => r.evidenceType === LEDGER_TRANSACTION_EVIDENCE).length).toBeGreaterThan(1000);
    expect(pull.records.filter((r) => r.evidenceType === LEDGER_HISTORY_EVIDENCE).length).toBeGreaterThan(1000);
    expect(pull.issues.map((i) => i.dataset)).toEqual(['netsuite:subsidiary']);
  });
  it('says so when no system notes come back (the role may lack the permission)', async () => {
    const fixture = new NetSuiteFixtureTransport('heron-clean', { now });
    const noNotes: NetSuiteTransport = { version: fixture.version, accountId: fixture.accountId, query: async (name, p) => (name === 'invoiceNotes' ? { ...(await fixture.query(name, p)), body: page([]) } : fixture.query(name, p)) };
    const pull = await pullNetSuite(noNotes);
    expect(pull.records.some((r) => r.evidenceType === LEDGER_HISTORY_EVIDENCE)).toBe(false);
    expect(pull.issues.find((i) => i.dataset === 'netsuite:systemnote')).toMatchObject({ code: 'PERMISSION_DENIED' });
  });
});

describe('the live transport', () => {
  it('sends only allowlisted SELECTs to SuiteQL on the account host, never follows redirects, and keeps the token out of the endpoint', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: URL | string, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      const q = (JSON.parse(String(init?.body)) as { q: string }).q;
      const items = q.includes('FROM subsidiary') ? [{ id: '1', name: 'A', parent: null }] : [];
      return new Response(page(items), { status: 200 });
    }) as typeof fetch;
    const pull = await pullNetSuite(new NetSuiteLiveTransport({ accountId: '1234567_SB1', accessToken: async () => 'secret-token', fetch: fake, now }));
    expect(calls.every((c) => c.url.startsWith('https://1234567-sb1.suitetalk.api.netsuite.com/services/rest/query/v1/suiteql?limit=1000&offset=0'))).toBe(true);
    expect(calls.every((c) => c.init.method === 'POST' && c.init.redirect === 'manual' && (c.init.headers as Record<string, string>)['Prefer'] === 'transient')).toBe(true);
    const sent = calls.map((c) => (JSON.parse(String(c.init.body)) as { q: string }).q);
    expect(sent).toEqual([NETSUITE_QUERIES.subsidiaries, NETSUITE_QUERIES.invoices, NETSUITE_QUERIES.payments, NETSUITE_QUERIES.invoiceNotes]);
    expect(pull.responses[0]).toMatchObject({ requestId: null, httpStatus: 200 });
    expect(JSON.stringify(pull.responses.map((r) => r.endpoint))).not.toContain('secret-token');
  });
  it('refuses an account id that could reshape the host, and any query not on the list', async () => {
    expect(() => new NetSuiteLiveTransport({ accountId: 'evil.example/x', accessToken: async () => 't' })).toThrow(NetSuiteError);
    expect(() => netSuiteHostLabel('123.evil')).toThrow(NetSuiteError);
    const transport = new NetSuiteLiveTransport({ accountId: '123', accessToken: async () => 't', fetch: (async () => new Response(page([]))) as typeof fetch });
    await expect(transport.query('DELETE FROM transaction' as never, 1)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(transport.query('invoices', 101)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
  it('maps refusals and redirects to errors', async () => {
    const transport = (status: number) => new NetSuiteLiveTransport({ accountId: '123', accessToken: async () => 't', fetch: (async () => new Response('', { status })) as typeof fetch });
    await expect(transport(401).query('invoices', 1)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(transport(429).query('invoices', 1)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(transport(302).query('invoices', 1)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});

describe('NetSuite consent', () => {
  const client = (respond: (url: string, init: RequestInit) => Response, seen: { url: string; init: RequestInit }[] = []) =>
    new NetSuiteOAuth({
      clientId: 'id',
      clientSecret: 'sec',
      now: () => 1_000,
      fetch: (async (url: string, init: RequestInit) => {
        seen.push({ url: String(url), init });
        return respond(String(url), init);
      }) as unknown as typeof fetch,
    });
  const state = 's'.repeat(32);

  it('keeps a given PKCE verifier (derived server side) and refuses one outside RFC 7636', () => {
    const verifier = 'v'.repeat(43);
    expect(netSuitePkce(verifier)).toEqual({ verifier, challenge: createHash('sha256').update(verifier).digest('base64url') });
    expect(() => netSuitePkce('short')).toThrow(NetSuiteError);
    expect(() => netSuitePkce(`${'v'.repeat(43)}/`)).toThrow(NetSuiteError);
  });

  it('reads the stored refresh token for revoking, and null when nothing usable is stored', async () => {
    const values = new Map([['secretref:o/d/verified-source/c', JSON.stringify({ accessToken: 'a', refreshToken: 'rt', expiresAt: 0 })], ['secretref:o/d/verified-source/e', '']]);
    const store = { put: async () => undefined, get: async (ref: string) => values.get(ref) ?? Promise.reject(new Error('missing')) };
    expect(await storedNetSuiteRefreshToken(store, 'secretref:o/d/verified-source/c')).toBe('rt');
    expect(await storedNetSuiteRefreshToken(store, 'secretref:o/d/verified-source/e')).toBeNull();
    expect(await storedNetSuiteRefreshToken(store, 'secretref:o/d/verified-source/x')).toBeNull();
  });

  it('asks for REST web services only, with PKCE S256, on the account host when known', () => {
    const { verifier, challenge } = netSuitePkce();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    const url = new URL(client(() => new Response('')).authorizeUrl('https://app.example/cb', state, challenge, '1234567'));
    expect(url.origin + url.pathname).toBe('https://1234567.app.netsuite.com/app/login/oauth2/authorize.nl');
    expect(url.searchParams.get('scope')).toBe('rest_webservices');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(new URL(client(() => new Response('')).authorizeUrl('https://app.example/cb', state, challenge)).host).toBe('system.netsuite.com');
    expect(() => client(() => new Response('')).authorizeUrl('https://app.example/cb', 'short', challenge)).toThrow(NetSuiteError);
  });
  it('exchanges with HTTP Basic client authentication on the account host, and maps a refused grant to REVOKED', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const tokens = await client(() => new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: '3600', token_type: 'bearer' }), { status: 200 }), seen).exchangeCode('1234567', 'code', 'https://app.example/cb', 'v'.repeat(43));
    expect(tokens).toEqual({ accessToken: 'a', refreshToken: 'r', expiresAt: 1_000 + 3_600_000 });
    expect(seen[0]!.url).toBe('https://1234567.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/token');
    expect((seen[0]!.init.headers as Record<string, string>)['authorization']).toBe(`Basic ${Buffer.from('id:sec').toString('base64')}`);
    expect(String(seen[0]!.init.body)).toContain('code_verifier=');
    await expect(client(() => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })).refresh('1234567', 'r')).rejects.toMatchObject({ reason: 'REVOKED' });
    await expect(client(() => new Response('')).exchangeCode('1/../x', 'c', 'u', 'v')).rejects.toThrow(NetSuiteError);
  });
  it('revokes the refresh token at NetSuite', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    expect(await client(() => new Response('', { status: 200 }), seen).revoke('1234567', 'refresh')).toBe(true);
    expect(seen[0]).toMatchObject({ url: 'https://1234567.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/revoke', init: { method: 'POST', body: 'token=refresh' } });
  });
  it('refreshes a stored token a minute early and keeps the refresh token NetSuite does not replace', async () => {
    const secrets = new MemorySecretStore();
    await secrets.put('secretref:o/d/verified-source/c', JSON.stringify({ accessToken: 'old', refreshToken: 'r1', expiresAt: 30_000 }));
    const oauth = client(() => new Response(JSON.stringify({ access_token: 'new', expires_in: 3600 }), { status: 200 }));
    expect(await netSuiteAccessToken(oauth, secrets, 'secretref:o/d/verified-source/c', '1234567', () => 0)()).toBe('new');
    expect(JSON.parse(await secrets.get('secretref:o/d/verified-source/c'))).toMatchObject({ accessToken: 'new', refreshToken: 'r1' });
  });
});
