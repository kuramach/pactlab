import { describe, expect, it } from 'vitest';
import { MemorySecretStore } from '../credentials';
import { LEDGER_COMPANY_EVIDENCE, LEDGER_TRANSACTION_EVIDENCE, sha256 } from './quickbooks';
import { LEDGER_HISTORY_EVIDENCE, XERO_HISTORY_MAX_PER_PULL, XeroError, normalizeInvoiceHistory, normalizeOrganisation, normalizeXeroPage, pullXero, xeroTime, type XeroTransport } from './xero';
import { XeroFixtureTransport } from './xero.fixture';
import { XeroLiveTransport } from './xero.live';
import { XERO_DISCOVERY_URL, XeroOAuth, xeroAccessToken } from './xero.oauth';

const now = () => new Date('2026-11-29T12:00:00Z');
const TENANT = '5e4b1c2a-0000-4000-8000-0000000000aa';

describe('Xero normalization', () => {
  it('reads msdate and ISO times', () => {
    expect(xeroTime('/Date(1539993600000+0000)/')).toBe(Date.UTC(2018, 9, 20));
    expect(xeroTime('/Date(1455827393000)/')).toBe(1455827393000);
    expect(xeroTime('2018-11-08T15:01:21')).toBe(Date.UTC(2018, 10, 8, 15, 1, 21));
    expect(xeroTime('2019-02-21T16:29:47.96-08:00')).toBe(Date.parse('2019-02-21T16:29:47.96-08:00'));
    expect(xeroTime('soon')).toBeNull();
  });
  it('keeps the organisation creation date, legal name and only the last four of the tax number', () => {
    const body = JSON.stringify({ Organisations: [{ Name: 'A', LegalName: 'A Ltd', TaxNumber: '071-138-054', CountryCode: 'NZ', CreatedDateUTC: '/Date(1455827393000)/' }] });
    const record = normalizeOrganisation(TENANT, body, 'r1');
    expect(record).toMatchObject({ evidenceType: LEDGER_COMPANY_EVIDENCE, sourceSystem: 'xero' });
    expect(record.canonical).toMatchObject({ company_name: 'A', legal_name: 'A Ltd', created_on: '2016-02-18', tax_id_last4: '8054', country: 'NZ' });
    expect(JSON.stringify(record)).not.toContain('138-054');
  });
  it('reads invoices as decimal strings with no record-created time, marks voids, and reports rows it cannot read', () => {
    const body = JSON.stringify({
      Invoices: [
        { InvoiceID: 'i1', InvoiceNumber: 'INV-1', Contact: { ContactID: 'c1', Name: 'C' }, DateString: '2018-10-20T00:00:00', Date: '/Date(1539993600000+0000)/', Status: 'VOIDED', Total: 46.5, CurrencyCode: 'NZD', UpdatedDateUTC: '/Date(1541176592690+0000)/' },
        { InvoiceID: 'i2' },
      ],
    });
    const page = normalizeXeroPage(TENANT, 'Invoices', body, 'r2');
    expect(page).toMatchObject({ count: 2, skipped: 1 });
    expect(page.records[0]?.canonical).toMatchObject({ kind: 'INVOICE', doc_number: 'INV-1', customer_ref: 'c1', txn_date: '2018-10-20', amount: '46.5', currency: 'NZD', created_at: null, updated_at: '2018-11-02T16:36:32.690Z', voided: 'true' });
    expect(page.records[0]?.evidenceType).toBe(LEDGER_TRANSACTION_EVIDENCE);
  });
  it('keeps what changed and when from history, never who or the free text', () => {
    const body = JSON.stringify({ HistoryRecords: [{ Changes: 'Approved', DateUTC: '/Date(1541689281470+0000)/', User: 'Jane Person', Details: 'Approved by Jane for 40.00' }] });
    const [record] = normalizeInvoiceHistory(TENANT, 'i1', body, 'r3');
    expect(record).toMatchObject({ evidenceType: LEDGER_HISTORY_EVIDENCE, canonical: { changes: 'Approved', changed_at: '2018-11-08T15:01:21.470Z', record_id: 'i1' } });
    expect(JSON.stringify(record)).not.toMatch(/Jane/);
  });
  it('refuses a response without its envelope', () => {
    expect(() => normalizeXeroPage(TENANT, 'Payments', '{}', 'r')).toThrow(XeroError);
    expect(() => normalizeOrganisation(TENANT, '{"Organisations":[]}', 'r')).toThrow(XeroError);
  });
});

describe('the fixture pull', () => {
  it('records every response with its hash, pages past 100, and every record names one', async () => {
    const pull = await pullXero(new XeroFixtureTransport('kestrel-cooked', { now }));
    const keys = new Set(pull.responses.map((r) => r.key));
    expect(pull.records.every((r) => r.responseKey && keys.has(r.responseKey))).toBe(true);
    for (const response of pull.responses) expect(response.sha256).toBe(sha256(response.body));
    expect(pull.records.filter((r) => r.evidenceType === LEDGER_COMPANY_EVIDENCE)).toHaveLength(1);
    expect(pull.responses.filter((r) => r.endpoint.startsWith('/api.xro/2.0/Invoices?')).length).toBeGreaterThan(1);
    expect(pull.records.filter((r) => r.evidenceType === LEDGER_TRANSACTION_EVIDENCE).length).toBeGreaterThan(1000);
  });
  it('reads history for the most recently changed invoices only, and says how many it left', async () => {
    const pull = await pullXero(new XeroFixtureTransport('kestrel-clean', { now }));
    expect(pull.responses.filter((r) => r.endpoint.endsWith('/History'))).toHaveLength(XERO_HISTORY_MAX_PER_PULL);
    expect(pull.records.filter((r) => r.evidenceType === LEDGER_HISTORY_EVIDENCE)).toHaveLength(XERO_HISTORY_MAX_PER_PULL);
    expect(pull.issues.find((i) => i.dataset === 'xero:Invoices/History')?.detail).toMatch(/^History read for 50 of \d+ invoices/);
  });
  it('a rate limit ends the history read, not the pull', async () => {
    const fixture = new XeroFixtureTransport('kestrel-clean', { now });
    let calls = 0;
    const limited: XeroTransport = {
      version: fixture.version,
      tenantId: fixture.tenantId,
      organisation: () => fixture.organisation(),
      page: (entity, page) => fixture.page(entity, page),
      invoiceHistory: (id) => (++calls > 3 ? Promise.reject(new XeroError('RATE_LIMITED', 'slow down')) : fixture.invoiceHistory(id)),
    };
    const pull = await pullXero(limited);
    expect(pull.records.filter((r) => r.evidenceType === LEDGER_HISTORY_EVIDENCE)).toHaveLength(3);
    expect(pull.issues.find((i) => i.dataset === 'xero:Invoices/History')?.detail).toMatch(/^History read for 3 of/);
  });
});

describe('the live transport', () => {
  it('reads only GET endpoints on api.xero.com with the tenant header, never follows redirects, and keeps the token out of the endpoint', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: URL | string, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      const path = new URL(String(url)).pathname;
      const body = path.endsWith('/Organisation')
        ? { Organisations: [{ Name: 'A' }] }
        : path.endsWith('/History')
          ? { HistoryRecords: [] }
          : path.endsWith('/Invoices')
            ? { Invoices: [{ InvoiceID: '11111111-2222-4333-8444-555555555555', Date: '/Date(1539993600000+0000)/', Total: 1 }] }
            : { Payments: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Xero-Correlation-Id': 'cid-1' } });
    }) as typeof fetch;
    const pull = await pullXero(new XeroLiveTransport({ tenantId: TENANT, accessToken: async () => 'secret-token', fetch: fake, now }));
    expect(calls.every((c) => c.url.startsWith('https://api.xero.com/api.xro/2.0/'))).toBe(true);
    expect(calls.every((c) => c.init.method === 'GET' && c.init.redirect === 'manual')).toBe(true);
    expect(calls.every((c) => (c.init.headers as Record<string, string>)['xero-tenant-id'] === TENANT)).toBe(true);
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/api.xro/2.0/Organisation', '/api.xro/2.0/Invoices', '/api.xro/2.0/Payments', '/api.xro/2.0/Invoices/11111111-2222-4333-8444-555555555555/History']);
    expect(new URL(calls[1]!.url).searchParams.get('where')).toBe('Type=="ACCREC"');
    expect(pull.responses[0]).toMatchObject({ requestId: 'cid-1', httpStatus: 200 });
    expect(JSON.stringify(pull.responses.map((r) => r.endpoint))).not.toContain('secret-token');
  });
  it('refuses a tenant or invoice id that could reshape the URL', async () => {
    expect(() => new XeroLiveTransport({ tenantId: '1/../x', accessToken: async () => 't' })).toThrow(XeroError);
    const transport = new XeroLiveTransport({ tenantId: TENANT, accessToken: async () => 't', fetch: (async () => new Response('{}')) as typeof fetch });
    expect(() => transport.invoiceHistory('../Contacts')).toThrow(XeroError);
  });
  it('maps refusals and redirects to errors', async () => {
    const transport = (status: number) => new XeroLiveTransport({ tenantId: TENANT, accessToken: async () => 't', fetch: (async () => new Response('', { status })) as typeof fetch });
    await expect(transport(401).organisation()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(transport(429).organisation()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(transport(302).organisation()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});

describe('Xero consent', () => {
  const discovery = { authorization_endpoint: 'https://login.xero.com/identity/connect/authorize', token_endpoint: 'https://identity.xero.com/connect/token', revocation_endpoint: 'https://identity.xero.com/connect/revocation' };
  const client = (respond: (url: string, init: RequestInit) => Response, seen: { url: string; init: RequestInit }[] = []) =>
    new XeroOAuth({
      clientId: 'id',
      clientSecret: 'sec',
      now: () => 1_000,
      fetch: (async (url: string, init: RequestInit) => {
        seen.push({ url: String(url), init });
        return String(url) === XERO_DISCOVERY_URL ? new Response(JSON.stringify(discovery), { status: 200 }) : respond(String(url), init);
      }) as unknown as typeof fetch,
    });

  it('asks for the read-only scopes and a refresh token', async () => {
    const url = new URL(await client(() => new Response('', { status: 500 })).authorizeUrl('https://app.example/cb', 'st'));
    expect(url.origin + url.pathname).toBe('https://login.xero.com/identity/connect/authorize');
    expect(url.searchParams.get('scope')).toBe('offline_access accounting.settings.read accounting.transactions.read');
    expect(url.searchParams.get('state')).toBe('st');
  });
  it('refuses a discovery document naming another host', async () => {
    const bad = new XeroOAuth({ clientId: 'id', clientSecret: 'sec', fetch: (async () => new Response(JSON.stringify({ ...discovery, token_endpoint: 'https://evil.example/token' }), { status: 200 })) as unknown as typeof fetch });
    await expect(bad.exchangeCode('c', 'https://app.example/cb')).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
  });
  it('exchanges with HTTP Basic client authentication, and maps a refused grant to REVOKED', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const tokens = await client(() => new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 1800 }), { status: 200 }), seen).exchangeCode('code', 'https://app.example/cb');
    expect(tokens).toEqual({ accessToken: 'a', refreshToken: 'r', expiresAt: 1_000 + 1_800_000 });
    const call = seen.find((c) => c.url === discovery.token_endpoint)!;
    expect((call.init.headers as Record<string, string>)['authorization']).toBe(`Basic ${Buffer.from('id:sec').toString('base64')}`);
    expect(String(call.init.body)).toContain('grant_type=authorization_code');
    await expect(client(() => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })).refresh('r')).rejects.toMatchObject({ reason: 'REVOKED' });
  });
  it('lists the organisations a grant reaches and revokes at Xero', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const oauth = client((url) => (url.endsWith('/connections') ? new Response(JSON.stringify([{ id: 'conn-1', tenantId: TENANT, tenantType: 'ORGANISATION' }]), { status: 200 }) : new Response('', { status: 200 })), seen);
    expect(await oauth.connections('a')).toEqual([{ connectionId: 'conn-1', tenantId: TENANT, tenantType: 'ORGANISATION' }]);
    expect(await oauth.revoke('refresh')).toBe(true);
    const revoke = seen.find((c) => c.url === discovery.revocation_endpoint)!;
    expect(revoke.init.method).toBe('POST');
    expect(String(revoke.init.body)).toBe('token=refresh');
  });
  it('refreshes a stored token a minute early and keeps the replacement', async () => {
    const secrets = new MemorySecretStore();
    await secrets.put('secretref:o/d/verified-source/c', JSON.stringify({ accessToken: 'old', refreshToken: 'r1', expiresAt: 30_000 }));
    const oauth = client(() => new Response(JSON.stringify({ access_token: 'new', refresh_token: 'r2', expires_in: 1800 }), { status: 200 }));
    expect(await xeroAccessToken(oauth, secrets, 'secretref:o/d/verified-source/c', () => 0)()).toBe('new');
    expect(JSON.parse(await secrets.get('secretref:o/d/verified-source/c'))).toMatchObject({ refreshToken: 'r2' });
  });
});
