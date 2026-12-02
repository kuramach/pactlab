import { describe, expect, it } from 'vitest';
import { BANK_ACCOUNT_EVIDENCE, BANK_TRANSACTION_EVIDENCE, bankAccountKeyer, normalizeIdentity, normalizeTransactionsPage, plaidWindow, pullPlaid, sha256Text } from './plaid';
import { PlaidFixtureTransport, plaidFixtureAccountCount } from './plaid.fixture';
import { PlaidClient, PlaidLiveTransport } from './plaid.live';
import { buildiumFixtureCollectedByMonth } from '../property-management/buildium.fixture';

const now = new Date('2026-11-29T12:00:00Z');
const keyer = bankAccountKeyer('test-secret-test-secret', 'deal-1');

describe('Plaid normalization', () => {
  it('keeps the mask and an HMAC of the account, owners\' names only, never phones, emails or the account id', () => {
    const body = JSON.stringify({ accounts: [{ account_id: 'acc-real-123', mask: '0042', name: 'Checking', type: 'depository', subtype: 'checking', balances: { iso_currency_code: 'USD' }, owners: [{ names: ['Acme Inc'], emails: [{ data: 'cfo@acme.example' }], phone_numbers: [{ data: '+15555550100' }] }] }], request_id: 'r' });
    const [record] = normalizeIdentity('item-1', body, 'r1', keyer);
    expect(record?.evidenceType).toBe(BANK_ACCOUNT_EVIDENCE);
    expect(record?.canonical).toMatchObject({ mask: '0042', owner_names: 'Acme Inc', account_key: keyer('acc-real-123') });
    const text = JSON.stringify(record);
    for (const leak of ['acc-real-123', 'cfo@acme.example', '5555550100']) expect(text).not.toContain(leak);
  });
  it('reads Plaid\'s sign (positive is money out) as a direction, and leaves pending transactions out', () => {
    const body = JSON.stringify({ total_transactions: 3, transactions: [
      { transaction_id: 't1', account_id: 'a', amount: -1234.5, date: '2025-01-02', name: 'ACH CREDIT', pending: false },
      { transaction_id: 't2', account_id: 'a', amount: 99.99, date: '2025-01-03', merchant_name: 'Rent Co', pending: false },
      { transaction_id: 't3', account_id: 'a', amount: -5, date: '2025-01-04', pending: true },
    ] });
    const page = normalizeTransactionsPage('item-1', body, 'r2', keyer);
    expect(page.records.map((r) => r.canonical)).toMatchObject([{ direction: 'IN', amount: '1234.5' }, { direction: 'OUT', amount: '99.99', counterparty: 'Rent Co' }]);
    expect(page.pending).toBe(1);
    expect(page.records[0]?.evidenceType).toBe(BANK_TRANSACTION_EVIDENCE);
  });
  it('reads the full 730 days Plaid serves', () => {
    expect(plaidWindow(now)).toEqual({ startDate: '2024-11-30', endDate: '2026-11-29' });
  });
});

describe('the fixture pull', () => {
  it('records every response with its hash and request id, and every record names one', async () => {
    const pull = await pullPlaid(new PlaidFixtureTransport('northwind-clean', { now: () => now }), { accountKey: keyer, now });
    const keys = new Set(pull.responses.map((r) => r.key));
    expect(pull.records.every((r) => r.responseKey && keys.has(r.responseKey))).toBe(true);
    for (const response of pull.responses) {
      expect(response.sha256).toBe(sha256Text(response.body));
      expect(response.requestId).toBeTruthy();
    }
    expect(pull.records.filter((r) => r.evidenceType === BANK_TRANSACTION_EVIDENCE).length).toBeGreaterThan(200);
    expect(pull.records.filter((r) => r.evidenceType === BANK_ACCOUNT_EVIDENCE)).toHaveLength(2);
    expect(pull.records.every((r) => r.evidenceType !== BANK_TRANSACTION_EVIDENCE || (r.canonical['date'] ?? '') >= '2024-11-30')).toBe(true);
  });
  it('holds six accounts in the bank that tests the cap', () => {
    expect(plaidFixtureAccountCount('northwind-many-accounts')).toBe(6);
  });
});

describe('the Riverside rent bank (T-202b)', () => {
  it('receives each month the rent the synthetic Buildium account records as collected, and only that', async () => {
    const pull = await pullPlaid(new PlaidFixtureTransport('briarwood-rent', { now: () => now }), { accountKey: keyer, now });
    const inByMonth = new Map<string, number>();
    for (const record of pull.records)
      if (record.evidenceType === BANK_TRANSACTION_EVIDENCE && record.canonical.direction === 'IN' && String(record.canonical.counterparty ?? '').includes('RENT DEPOSIT'))
        inByMonth.set(String(record.canonical.date).slice(0, 7), (inByMonth.get(String(record.canonical.date).slice(0, 7)) ?? 0) + Math.round(Number(record.canonical.amount) * 100));
    const collected = buildiumFixtureCollectedByMonth('briarwood-planted');
    const window = [...collected].filter(([month]) => inByMonth.has(month));
    expect(window.length).toBeGreaterThan(12);
    for (const [month, dollars] of window) expect(inByMonth.get(month), month).toBe(Math.round(dollars * 100));
    expect(plaidFixtureAccountCount('briarwood-rent')).toBe(2);
    expect(JSON.stringify(pull.records)).toContain('Briarwood Commons LLC (synthetic)');
  });
});

describe('the live client', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: URL | string, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const path = new URL(String(url)).pathname;
    if (path === '/identity/get') return new Response(JSON.stringify({ accounts: [], request_id: 'req-identity' }), { status: 200 });
    if (path === '/transactions/get') return new Response(JSON.stringify({ accounts: [], transactions: [], total_transactions: 0, request_id: 'req-tx' }), { status: 200 });
    if (path === '/item/remove') return new Response(JSON.stringify({ request_id: 'req-remove' }), { status: 200 });
    if (path === '/link/token/create') return new Response(JSON.stringify({ link_token: 'link-sandbox-1', expiration: '2026-11-29T16:00:00Z', request_id: 'req-link' }), { status: 200 });
    return new Response(JSON.stringify({ access_token: 'access-sandbox-1', item_id: 'item-1', request_id: 'req-x' }), { status: 200 });
  }) as typeof fetch;
  const client = new PlaidClient({ clientId: 'clientid0000000000000000', secret: 'secret00000000000000000000000000', environment: 'sandbox', fetch: fake, now: () => now });

  it('posts only to the sandbox host, never follows redirects, keeps the keys in headers and records the request id', async () => {
    const pull = await pullPlaid(new PlaidLiveTransport(client, 'item-1', async () => 'access-sandbox-1'), { accountKey: keyer, now });
    expect(calls.every((c) => c.url.startsWith('https://sandbox.plaid.com/') && c.init.method === 'POST' && c.init.redirect === 'manual')).toBe(true);
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers['PLAID-CLIENT-ID']).toBe('clientid0000000000000000');
    expect(String(calls[0]?.init.body)).not.toContain('secret0000');
    expect(pull.responses.map((r) => r.requestId)).toEqual(['req-identity', 'req-tx']);
    expect(JSON.stringify(pull.responses.map((r) => r.endpoint))).not.toContain('access-sandbox');
  });
  it('asks Link for Transactions and Identity, never Auth', async () => {
    calls.length = 0;
    await client.createLinkToken({ clientUserId: 'u1', language: 'en', days: 730 });
    const body = JSON.parse(String(calls[0]?.init.body)) as { products: string[] };
    expect(body.products).toEqual(['transactions', 'identity']);
    expect(body.products).not.toContain('auth');
  });
  it('removes the Item, and maps refusals to its own errors', async () => {
    expect(await client.removeItem('access-sandbox-1')).toBe(true);
    const refusing = new PlaidClient({ clientId: 'clientid0000000000000000', secret: 'secret00000000000000000000000000', environment: 'production', fetch: (async () => new Response(JSON.stringify({ error_type: 'ITEM_ERROR', error_code: 'ITEM_LOGIN_REQUIRED', error_message: 'the login details of this item have changed' }), { status: 400 })) as typeof fetch });
    await expect(refusing.identity('t')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(new PlaidClient({ clientId: 'clientid0000000000000000', secret: 'secret00000000000000000000000000', environment: 'production', fetch: (async () => new Response('', { status: 302 })) as typeof fetch }).identity('t')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});
