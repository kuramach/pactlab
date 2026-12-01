import { describe, expect, it } from 'vitest';
import { BUILDIUM_MESSAGES, BUILDIUM_PAGE_LIMIT, BuildiumClient, backoff, buildiumUrl, checkBuildiumKey, pullBuildium } from './buildium.live';
import { RECORDED_BUILDIUM_ACCOUNT, RECORDED_BUILDIUM_KEY, recordedBuildiumFetch } from './buildium.recorded';
import { PM_DROPPED_FIELDS, PM_LEASE_EVIDENCE, PM_LEDGER_ENTRY_EVIDENCE, PM_RENT_ROLL_EVIDENCE, PM_T12_EVIDENCE, PropertyManagementError } from './records';

const now = () => new Date('2026-11-29T12:00:00Z');
const noSleep = async () => undefined;

describe('live Buildium (T-201b)', () => {
  it('sends the two documented key headers, GET only, no redirect followed, and never puts the key in the URL', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (input: string | URL, init?: RequestInit) => {
      seen.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify(RECORDED_BUILDIUM_ACCOUNT), { status: 200 });
    }) as typeof fetch;
    const client = new BuildiumClient({ key: RECORDED_BUILDIUM_KEY, fetch: fetcher, now }, '500100');
    const response = await client.get('/v1/administration/account');
    const headers = new Headers(seen[0]?.init.headers);
    expect(headers.get('x-buildium-client-id')).toBe(RECORDED_BUILDIUM_KEY.clientId);
    expect(headers.get('x-buildium-client-secret')).toBe(RECORDED_BUILDIUM_KEY.clientSecret);
    expect(seen[0]?.init.method).toBe('GET');
    expect(seen[0]?.init.redirect).toBe('manual');
    expect(seen[0]?.url).toBe('https://api.buildium.com/v1/administration/account');
    expect(response.endpoint).not.toContain(RECORDED_BUILDIUM_KEY.clientSecret);
    expect(client.responses[0]).toMatchObject({ endpoint: '/v1/administration/account', requestId: null, httpStatus: 200 });
    expect(client.responses[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses any path or query name outside the closed list, before a request', () => {
    expect(() => buildiumUrl('/v1/tasks')).toThrow(PropertyManagementError);
    expect(() => buildiumUrl('/v1/leases/1/payments')).toThrow(/closed list/);
    expect(() => buildiumUrl('/v1/rentals', { email: 'x' })).toThrow(/email/);
    expect(() => buildiumUrl('/v1/leases/../applicants')).toThrow();
    expect(() => buildiumUrl('/v1/rentals', { limit: '1&x=2' })).toThrow();
    expect(buildiumUrl('/v1/generalledger', { glaccountids: ['1', '2'] }).search).toBe('?glaccountids=1&glaccountids=2');
  });

  it('pages with offset and limit to the end, reading X-Total-Count', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ Id: i + 1 }));
    const offsets: string[] = [];
    const fetcher = (async (input: string | URL) => {
      const url = new URL(String(input));
      offsets.push(`${url.searchParams.get('offset')}/${url.searchParams.get('limit')}`);
      const offset = Number(url.searchParams.get('offset'));
      return new Response(JSON.stringify(rows.slice(offset, offset + BUILDIUM_PAGE_LIMIT)), { status: 200, headers: { 'X-Total-Count': '2500' } });
    }) as typeof fetch;
    const result = await new BuildiumClient({ key: RECORDED_BUILDIUM_KEY, fetch: fetcher, now }, '1').all('/v1/rentals');
    expect(result.items).toHaveLength(2500);
    expect(result.complete).toBe(true);
    expect(offsets).toEqual(['0/1000', '1000/1000', '2000/1000']);
  });

  it('stops paging at the request cap and says the read was partial', async () => {
    const fetcher = (async () => new Response(JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({ Id: i }))), { status: 200, headers: { 'X-Total-Count': '100000' } })) as typeof fetch;
    const result = await new BuildiumClient({ key: RECORDED_BUILDIUM_KEY, fetch: fetcher, now, maxRequests: 3 }, '1').all('/v1/rentals');
    expect(result.complete).toBe(false);
    expect(result.items).toHaveLength(3000);
  });

  it('backs off on 429, honouring Retry-After, then succeeds', async () => {
    const waits: number[] = [];
    let calls = 0;
    const fetcher = (async () => {
      calls += 1;
      if (calls === 1) return new Response('', { status: 429, headers: { 'Retry-After': '7' } });
      if (calls === 2) return new Response('', { status: 429 });
      return new Response('[]', { status: 200, headers: { 'X-Total-Count': '0' } });
    }) as typeof fetch;
    const client = new BuildiumClient({ key: RECORDED_BUILDIUM_KEY, fetch: fetcher, now, sleep: async (ms) => void waits.push(ms) }, '1');
    await client.get('/v1/rentals', { offset: '0', limit: '1' });
    expect(waits).toEqual([7000, 2000]);
    expect(calls).toBe(3);
    expect(backoff(1, null)).toBe(1000);
    expect(backoff(9, null)).toBe(60_000);
    expect(backoff(1, '9999')).toBe(60_000);
  });

  it('gives up on a 429 that persists, with a plain message', async () => {
    const fetcher = (async () => new Response('', { status: 429 })) as typeof fetch;
    await expect(new BuildiumClient({ key: RECORDED_BUILDIUM_KEY, fetch: fetcher, now, sleep: noSleep }, '1').get('/v1/rentals')).rejects.toMatchObject({ code: 'RATE_LIMITED', message: BUILDIUM_MESSAGES.RATE_LIMITED });
  });

  it('answers a 401 and a 403 with what the seller should do, never retrying', async () => {
    let calls = 0;
    const answer = (status: number) => (async () => {
      calls += 1;
      return new Response('', { status });
    }) as typeof fetch;
    await expect(checkBuildiumKey({ key: RECORDED_BUILDIUM_KEY, fetch: answer(401), now })).rejects.toMatchObject({ code: 'UNAUTHORIZED', message: BUILDIUM_MESSAGES.UNAUTHORIZED });
    expect(calls).toBe(1);
    await expect(checkBuildiumKey({ key: RECORDED_BUILDIUM_KEY, fetch: answer(403), now })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(BUILDIUM_MESSAGES.UNAUTHORIZED).toMatch(/Developer Tools/);
  });

  it('checks a key with one account read and one rental read', async () => {
    const check = await checkBuildiumKey({ key: RECORDED_BUILDIUM_KEY, fetch: recordedBuildiumFetch(), now });
    expect(check).toEqual({ accountId: '500100', companyName: 'Larkspur Property Management (synthetic)', properties: 1 });
    await expect(checkBuildiumKey({ key: { clientId: 'wrong-id', clientSecret: 'wrong-secret' }, fetch: recordedBuildiumFetch(), now })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('maps the recorded responses onto T-201 records, keeping tenant names only', async () => {
    const pull = await pullBuildium({ key: RECORDED_BUILDIUM_KEY, fetch: recordedBuildiumFetch(), now, sleep: noSleep }, '500100');
    const of = (type: string) => pull.records.filter((r) => r.evidenceType === type);
    expect(of(PM_RENT_ROLL_EVIDENCE)).toHaveLength(24);
    expect(of(PM_RENT_ROLL_EVIDENCE).filter((r) => r.canonical['status'] === 'occupied')).toHaveLength(21);
    expect(of(PM_RENT_ROLL_EVIDENCE)[0]?.canonical).toMatchObject({ unit: 'A-101', type: '1BR', in_place_rent: '1350', market_rent: '1400' });
    expect(of(PM_LEASE_EVIDENCE)[0]?.canonical).toMatchObject({ status: 'ACTIVE', rent: '1350', tenant_name: 'Tenant0 Example (synthetic)' });
    expect(of(PM_LEDGER_ENTRY_EVIDENCE).filter((r) => r.canonical['kind'] === 'PAYMENT')).toHaveLength(63);
    expect(of(PM_T12_EVIDENCE).map((r) => r.canonical)).toContainEqual({ month: '2026-10', rental_income: '36300.00', other_income: '150.00', operating_expenses: '9200.50', net_operating_income: '27249.50', property_ref: '9001' });
    const everything = JSON.stringify(pull.records);
    for (const secret of ['example.invalid', '555-0199', '000-00-0000', '1990-01-01', '000001234', 'xxxxxx1234', RECORDED_BUILDIUM_KEY.clientSecret]) expect(everything).not.toContain(secret);
    for (const field of PM_DROPPED_FIELDS) for (const record of pull.records) expect(Object.keys(record.canonical)).not.toContain(field);
    for (const response of pull.responses) expect(response.endpoint).not.toContain(RECORDED_BUILDIUM_KEY.clientSecret);
    expect(pull.issues).toEqual([]);
  });
});
