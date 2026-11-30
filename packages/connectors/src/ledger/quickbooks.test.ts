import { describe, expect, it } from 'vitest';
import { LEDGER_COMPANY_EVIDENCE, normalizeCompanyInfo, normalizeQueryPage, pullQuickBooks, QUICKBOOKS_REVOKE_URL, sha256 } from './quickbooks';
import { QuickBooksFixtureTransport, quickBooksFixtureStripeExport, STRIPE_TWIN_COLUMNS, type QuickBooksFixtureCompany } from './quickbooks.fixture';
import { QuickBooksLiveTransport, revokeQuickBooksToken } from './quickbooks.live';

const now = () => new Date('2026-11-29T12:00:00Z');

describe('QuickBooks normalization', () => {
  it('keeps only the last four characters of the employer id', () => {
    const record = normalizeCompanyInfo('1', JSON.stringify({ CompanyInfo: { CompanyName: 'A', LegalName: 'A Inc', CompanyStartDate: '2020-01-02', EmployerId: '12-3456789' } }), 'r1');
    expect(record.canonical).toMatchObject({ legal_name: 'A Inc', created_on: '2020-01-02', tax_id_last4: '6789' });
    expect(JSON.stringify(record)).not.toContain('3456789');
  });
  it('reads amounts as decimal strings and reports rows it cannot read', () => {
    const body = JSON.stringify({ QueryResponse: { Invoice: [{ Id: '7', TxnDate: '2025-01-02', TotalAmt: 1234.5, DocNumber: 'X', MetaData: { CreateTime: '2025-01-02T10:00:00-08:00' } }, { Id: '8' }] } });
    const page = normalizeQueryPage('1', 'Invoice', body, 'r2');
    expect(page.records).toHaveLength(1);
    expect(page.skipped).toBe(1);
    expect(page.records[0]?.canonical).toMatchObject({ amount: '1234.5', created_at: '2025-01-02T18:00:00.000Z', kind: 'INVOICE' });
  });
});

describe('the fixture pull', () => {
  it('records every response with its hash, and every record names one', async () => {
    const pull = await pullQuickBooks(new QuickBooksFixtureTransport('northwind-cooked', { now }));
    const keys = new Set(pull.responses.map((r) => r.key));
    expect(pull.records.every((r) => r.responseKey && keys.has(r.responseKey))).toBe(true);
    for (const response of pull.responses) expect(response.sha256).toBe(sha256(response.body));
    expect(pull.records.filter((r) => r.evidenceType === LEDGER_COMPANY_EVIDENCE)).toHaveLength(1);
    expect(pull.records.length).toBeGreaterThan(1000);
  });
  it('pages past a thousand records', async () => {
    const pull = await pullQuickBooks(new QuickBooksFixtureTransport('northwind-clean', { now }));
    expect(pull.responses.filter((r) => r.endpoint.includes('Invoice')).length).toBeGreaterThan(1);
  });
});

describe('the Stripe twin (T-200c)', () => {
  const quarter = (date: string) => `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
  /** Ledger and Stripe revenue by quarter, in cents. */
  async function byQuarter(company: QuickBooksFixtureCompany) {
    const pull = await pullQuickBooks(new QuickBooksFixtureTransport(company, { now }));
    const ledger = new Map<string, number>();
    for (const record of pull.records)
      if (record.canonical['kind'] === 'INVOICE') {
        const key = quarter(record.canonical['txn_date'] ?? '');
        ledger.set(key, (ledger.get(key) ?? 0) + Math.round(Number(record.canonical['amount']) * 100));
      }
    const [header, ...lines] = quickBooksFixtureStripeExport(company).trim().split('\n');
    const columns = (header ?? '').split(',');
    const stripe = new Map<string, number>();
    for (const line of lines) {
      const cells = line.split(',');
      const key = quarter(cells[columns.indexOf('created')] ?? '');
      stripe.set(key, (stripe.get(key) ?? 0) + Number(cells[columns.indexOf('amount')]));
    }
    return { header, ledger, stripe };
  }
  const share = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b);

  it('is a Stripe Sigma export: the columns the stripe template reads, amounts in cents', async () => {
    const { header } = await byQuarter('northwind-clean');
    expect(header).toBe(STRIPE_TWIN_COLUMNS.join(','));
    expect(quickBooksFixtureStripeExport('northwind-clean')).not.toMatch(/@|\btok_|sk_/);
  });
  it('matches the clean ledger within 2% every quarter, and not exactly', async () => {
    const { ledger, stripe } = await byQuarter('northwind-clean');
    expect([...stripe.keys()]).toEqual([...ledger.keys()]);
    const shares = [...ledger].map(([q, cents]) => share(cents, stripe.get(q) ?? 0));
    expect(Math.max(...shares)).toBeLessThan(0.02);
    expect(Math.max(...shares)).toBeGreaterThan(0);
  });
  it('falls short of the cooked ledger before 2026 and matches it after', async () => {
    const { ledger, stripe } = await byQuarter('northwind-cooked');
    for (const [q, cents] of ledger) {
      if (q < '2026') expect(share(cents, stripe.get(q) ?? 0), q).toBeGreaterThan(0.2);
      else expect(share(cents, stripe.get(q) ?? 0), q).toBe(0);
    }
  });
});

describe('the live transport', () => {
  it('reads only GET endpoints on the Intuit host, never follows redirects, and keeps the token out of the endpoint', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: URL | string, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      const body = String(url).includes('companyinfo') ? JSON.stringify({ CompanyInfo: { CompanyName: 'A' } }) : JSON.stringify({ QueryResponse: {} });
      return new Response(body, { status: 200, headers: { intuit_tid: 'tid-1' } });
    }) as typeof fetch;
    const transport = new QuickBooksLiveTransport({ realmId: '123', environment: 'sandbox', accessToken: async () => 'secret-token', minorVersion: '75', fetch: fake, now });
    const pull = await pullQuickBooks(transport);
    expect(calls.every((c) => c.url.startsWith('https://sandbox-quickbooks.api.intuit.com/v3/company/123/'))).toBe(true);
    expect(calls.every((c) => c.init.method === 'GET' && c.init.redirect === 'manual')).toBe(true);
    expect(pull.responses[0]).toMatchObject({ requestId: 'tid-1', httpStatus: 200 });
    expect(JSON.stringify(pull.responses.map((r) => r.endpoint))).not.toContain('secret-token');
  });
  it('refuses a realm id that could reshape the URL', () => {
    expect(() => new QuickBooksLiveTransport({ realmId: '1/../x', environment: 'production', accessToken: async () => 't', minorVersion: '75' })).toThrow();
  });
  it('maps refusals and redirects to errors', async () => {
    const transport = (status: number) => new QuickBooksLiveTransport({ realmId: '1', environment: 'production', accessToken: async () => 't', minorVersion: '75', fetch: (async () => new Response('', { status })) as typeof fetch });
    await expect(transport(401).companyInfo()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(transport(429).companyInfo()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(transport(302).companyInfo()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
  it('revokes at Intuit with the client credentials', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const ok = await revokeQuickBooksToken({ clientId: 'id', clientSecret: 'sec', token: 'refresh', fetch: (async (url: string, init: RequestInit) => ((seen = { url, init }), new Response('', { status: 200 }))) as unknown as typeof fetch });
    expect(ok).toBe(true);
    expect(seen!.url).toBe(QUICKBOOKS_REVOKE_URL);
  });
});
