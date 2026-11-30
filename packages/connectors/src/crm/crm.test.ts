import { describe, expect, it } from 'vitest';
import { MemorySecretStore } from '../credentials';
import { sha256 } from '../ledger/quickbooks';
import { CRM_ACCOUNT_EVIDENCE, CRM_DEAL_EVIDENCE, CRM_DEAL_HISTORY_EVIDENCE, CrmError, crmAccessToken, isoTime } from './common';
import { HUBSPOT_HISTORY_PROPERTIES, hubSpotStages, normalizeHubSpotDeals, pullHubSpot } from './hubspot';
import { HubSpotFixtureTransport } from './hubspot.fixture';
import { HubSpotLiveTransport, hubSpotPortalId } from './hubspot.live';
import { HUBSPOT_REVOKE_URL, HUBSPOT_TOKEN_URL, HubSpotOAuth, SalesforceOAuth, salesforcePkce, storedCrmRefreshToken } from './oauth';
import { SALESFORCE_OPPORTUNITY_QUERY, normalizeSalesforceOpportunities, pullSalesforce } from './salesforce';
import { SalesforceFixtureTransport } from './salesforce.fixture';
import { SalesforceLiveTransport } from './salesforce.live';

const now = () => new Date('2026-11-29T12:00:00Z');
type Call = { url: string; init: RequestInit };
const recording = (respond: (url: string, init: RequestInit) => Response, calls: Call[]) =>
  (async (url: string | URL, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return respond(String(url), init);
  }) as unknown as typeof fetch;

describe('HubSpot normalization', () => {
  const stages = hubSpotStages(JSON.stringify({ results: [{ id: 'p', stages: [{ id: 'w', metadata: { probability: '1.0' } }, { id: 'l', metadata: { probability: '0.0', isClosed: 'true' } }, { id: 'o', metadata: { probability: '0.6' } }] }] }));
  it('tells won from lost from open by the stage probability', () => {
    expect(stages.get('p:w')).toEqual({ won: true, closed: true });
    expect(stages.get('p:l')).toEqual({ won: false, closed: true });
    expect(stages.get('p:o')).toEqual({ won: false, closed: false });
  });
  it('keeps the amount, close date and stage history with how each was set, never who set it', () => {
    const body = JSON.stringify({
      results: [
        {
          id: '11',
          properties: { amount: '1500.50', closedate: '2025-03-01T00:00:00Z', dealstage: 'w', pipeline: 'p', dealname: 'Renewal for Jane Person' },
          propertiesWithHistory: { amount: [{ value: '1500.50', timestamp: '2025-03-01T10:00:00Z', sourceType: 'IMPORT', sourceId: 'userId:7', sourceLabel: 'Jane Person', updatedByUserId: 7 }] },
          createdAt: '2025-01-01T00:00:00Z',
          updatedAt: '2025-03-02T00:00:00Z',
          associations: { companies: { results: [{ id: '501', type: 'deal_to_company' }] } },
        },
        { properties: {} },
      ],
      paging: { next: { after: 'NTA=' } },
    });
    const page = normalizeHubSpotDeals('9', body, 'r3', { stages, currency: 'USD' });
    expect(page).toMatchObject({ next: 'NTA=', skipped: 1, companyIds: ['501'] });
    expect(page.deals[0]).toMatchObject({ evidenceType: CRM_DEAL_EVIDENCE, canonical: { record_id: '11', customer_ref: '501', close_date: '2025-03-01', won: 'true', closed: 'true', amount: '1500.50', currency: 'USD', created_at: '2025-01-01T00:00:00.000Z' } });
    expect(page.history).toHaveLength(1);
    expect(page.history[0]).toMatchObject({ evidenceType: CRM_DEAL_HISTORY_EVIDENCE, canonical: { property: 'amount', value: '1500.50', changed_at: '2025-03-01T10:00:00.000Z', source_type: 'IMPORT' } });
    expect(JSON.stringify(page)).not.toMatch(/Jane|userId|Renewal/);
  });
  it('refuses a response without its envelope', () => {
    expect(() => normalizeHubSpotDeals('9', '{}', 'r', { stages, currency: null })).toThrow(CrmError);
    expect(() => hubSpotStages('{}')).toThrow(CrmError);
  });
});

describe('Salesforce normalization', () => {
  it('reads opportunities with their account name and Salesforce date-times', () => {
    const body = JSON.stringify({ totalSize: 2, done: false, nextRecordsUrl: '/services/data/v66.0/query/01gX-2000', records: [{ attributes: { type: 'Opportunity' }, Id: '006A', AccountId: '001A', Account: { Name: 'Acme (synthetic)' }, Amount: 2500.5, CloseDate: '2025-02-28', StageName: 'Closed Won', IsClosed: true, IsWon: true, CreatedDate: '2025-01-05T10:00:00.000+0000', LastModifiedDate: '2025-03-01T00:00:00.000+0000' }, { Amount: 1 }] });
    const page = normalizeSalesforceOpportunities('00DFx0000000001AAA', body, 'r1');
    expect(page).toMatchObject({ next: '/services/data/v66.0/query/01gX-2000', skipped: 1 });
    expect(page.deals[0]?.canonical).toMatchObject({ customer_name: 'Acme (synthetic)', amount: '2500.5', close_date: '2025-02-28', won: 'true', created_at: '2025-01-05T10:00:00.000Z', currency: null });
    expect(isoTime('2025-01-05T10:00:00.000+0000')).toBe('2025-01-05T10:00:00.000Z');
  });
});

describe('the fixture pulls', () => {
  it('HubSpot: records every response with its hash, pages by cursor, names deals from the companies read', async () => {
    const pull = await pullHubSpot(new HubSpotFixtureTransport('wren-clean', { now }));
    const keys = new Set(pull.responses.map((r) => r.key));
    expect(pull.records.every((r) => r.responseKey && keys.has(r.responseKey))).toBe(true);
    for (const response of pull.responses) expect(response.sha256).toBe(sha256(response.body));
    expect(pull.responses.filter((r) => r.endpoint.startsWith('/crm/v3/objects/deals?')).length).toBeGreaterThan(1);
    expect(pull.records.filter((r) => r.evidenceType === CRM_ACCOUNT_EVIDENCE)).toHaveLength(1);
    const won = pull.records.filter((r) => r.evidenceType === CRM_DEAL_EVIDENCE && r.canonical['won'] === 'true');
    expect(won.length).toBeGreaterThan(40);
    expect(won.every((r) => r.canonical['customer_name'])).toBe(true);
    const history = pull.records.filter((r) => r.evidenceType === CRM_DEAL_HISTORY_EVIDENCE);
    expect(new Set(history.map((h) => h.canonical['property']))).toEqual(new Set(HUBSPOT_HISTORY_PROPERTIES));
    expect(JSON.stringify(pull.records)).not.toMatch(/userId|70000001/);
    expect(pull.issues).toEqual([]);
  });
  it('HubSpot: the cooked portal\'s history shows amounts raised after the win and close dates moved back; the clean one none', async () => {
    const edits = async (portal: 'wren-clean' | 'wren-cooked') => {
      const history = (await pullHubSpot(new HubSpotFixtureTransport(portal, { now }))).records.filter((r) => r.evidenceType === CRM_DEAL_HISTORY_EVIDENCE);
      const values = new Map<string, Set<string>>();
      for (const h of history) {
        const key = `${h.canonical['record_id']}:${h.canonical['property']}`;
        values.set(key, new Set([...(values.get(key) ?? []), String(h.canonical['value'])]));
      }
      const changed = (property: string) => [...values].filter(([key, v]) => key.endsWith(`:${property}`) && v.size > 1).length;
      return { amount: changed('amount'), closedate: changed('closedate') };
    };
    expect(await edits('wren-clean')).toEqual({ amount: 0, closedate: 0 });
    const cooked = await edits('wren-cooked');
    expect(cooked.amount).toBeGreaterThanOrEqual(3);
    expect(cooked.closedate).toBe(12);
  });
  it('Salesforce: follows nextRecordsUrl to the end', async () => {
    const pull = await pullSalesforce(new SalesforceFixtureTransport('finch-cooked', { now }));
    expect(pull.responses.length).toBeGreaterThan(2);
    expect(pull.responses[0]?.endpoint).toContain('/services/data/v66.0/query?q=');
    expect(pull.records.filter((r) => r.canonical['won'] === 'true').length).toBeGreaterThan(50);
  });
  it('refuses a name that is not a synthetic account', () => {
    expect(() => new HubSpotFixtureTransport('acme' as never)).toThrow(CrmError);
    expect(() => new SalesforceFixtureTransport('acme' as never)).toThrow(CrmError);
  });
});

describe('the live transports', () => {
  it('HubSpot: four paths on api.hubapi.com, the token only in a header, no redirect followed', async () => {
    const calls: Call[] = [];
    const body = (url: string) =>
      url.includes('account-info') ? { portalId: 77, companyCurrency: 'USD' } : url.includes('pipelines') ? { results: [{ id: 'p', stages: [{ id: 'w', metadata: { probability: '1.0' } }] }] } : url.includes('batch/read') ? { results: [{ id: '5', properties: { name: 'Acme' } }] } : { results: [{ id: '1', properties: { amount: '10', closedate: '2025-01-01T00:00:00Z', dealstage: 'w', pipeline: 'p' }, associations: { companies: { results: [{ id: '5' }] } }, createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z' }] };
    const pull = await pullHubSpot(new HubSpotLiveTransport({ portalId: '77', accessToken: async () => 'secret-token', fetch: recording((url) => new Response(JSON.stringify(body(url)), { status: 200 }), calls), now }));
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/account-info/v3/details', '/crm/v3/pipelines/deals', '/crm/v3/objects/deals', '/crm/v3/objects/companies/batch/read']);
    expect(calls.every((c) => c.url.startsWith('https://api.hubapi.com/') && c.init.redirect === 'manual' && (c.init.headers as Record<string, string>)['Authorization'] === 'Bearer secret-token')).toBe(true);
    expect(calls.slice(0, 3).every((c) => c.init.method === 'GET')).toBe(true);
    expect(JSON.parse(String(calls[3]!.init.body))).toEqual({ inputs: [{ id: '5' }], properties: ['name'], propertiesWithHistory: [] });
    expect(new URL(calls[2]!.url).searchParams.get('propertiesWithHistory')).toBe('amount,closedate,dealstage');
    expect(pull.records.find((r) => r.evidenceType === CRM_DEAL_EVIDENCE)?.canonical['customer_name']).toBe('Acme');
    expect(JSON.stringify(pull.responses.map((r) => r.endpoint))).not.toContain('secret-token');
  });
  it('HubSpot: refuses a cursor or id that could reshape the request, and maps refusals', async () => {
    expect(() => new HubSpotLiveTransport({ portalId: '1/../x', accessToken: async () => 't' })).toThrow(CrmError);
    const transport = (status: number) => new HubSpotLiveTransport({ portalId: '1', accessToken: async () => 't', fetch: (async () => new Response('{}', { status })) as typeof fetch });
    expect(() => transport(200).deals('x&archived=true')).toThrow(CrmError);
    expect(() => transport(200).companies(['1', 'drop'])).toThrow(CrmError);
    await expect(transport(401).accountInfo()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(transport(429).pipelines()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(transport(302).pipelines()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(transport(207).companies(['1'])).resolves.toMatchObject({ httpStatus: 207 });
  });
  it('Salesforce: the one constant query on the org’s own host, then only the locators it gave back', async () => {
    const calls: Call[] = [];
    const responses = [
      { totalSize: 2, done: false, nextRecordsUrl: '/services/data/v66.0/query/01gAB-1', records: [{ Id: '006A', IsWon: true, Amount: 1, CloseDate: '2025-01-01' }] },
      { totalSize: 2, done: true, records: [{ Id: '006B', IsWon: false }] },
    ];
    const pull = await pullSalesforce(new SalesforceLiveTransport({ orgId: '00DFx0000000001AAA', instanceUrl: 'https://example.my.salesforce.com', accessToken: async () => 'secret-token', fetch: recording(() => new Response(JSON.stringify(responses.shift()), { status: 200 }), calls), now }));
    expect(calls.map((c) => c.url)).toEqual([`https://example.my.salesforce.com/services/data/v66.0/query?q=${new URLSearchParams({ q: SALESFORCE_OPPORTUNITY_QUERY }).toString().slice(2)}`, 'https://example.my.salesforce.com/services/data/v66.0/query/01gAB-1']);
    expect(calls.every((c) => c.init.method === 'GET' && c.init.redirect === 'manual')).toBe(true);
    expect(pull.records).toHaveLength(2);
    expect(pull.responses[0]).toMatchObject({ requestId: null, accountRef: '00DFx0000000001AAA' });
  });
  it('Salesforce: refuses a host, org id or locator outside its lane', async () => {
    const make = (instanceUrl: string, orgId = '00DFx0000000001AAA') => new SalesforceLiveTransport({ orgId, instanceUrl, accessToken: async () => 't', fetch: (async () => new Response('{}', { status: 401 })) as typeof fetch });
    for (const bad of ['http://example.my.salesforce.com', 'https://salesforce.com.evil.example', 'https://evil.example/x.salesforce.com', 'https://a:b@example.my.salesforce.com', 'https://example.lightning.force.com', 'nonsense']) expect(() => make(bad), bad).toThrow(CrmError);
    expect(() => make('https://example.my.salesforce.com', 'x')).toThrow(CrmError);
    const transport = make('https://example.my.salesforce.com');
    expect(() => transport.next('https://evil.example/services/data/v66.0/query/1')).toThrow(CrmError);
    expect(() => transport.next('/services/data/v66.0/sobjects/Opportunity')).toThrow(CrmError);
    await expect(transport.opportunities()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});

describe('CRM consent', () => {
  it('Salesforce: asks for api and refresh_token with PKCE S256, and reads the org from the identity URL', async () => {
    const calls: Call[] = [];
    const oauth = new SalesforceOAuth({ clientId: 'id', clientSecret: 'sec', environment: 'sandbox', fetch: recording(() => new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', instance_url: 'https://example.my.salesforce.com', id: 'https://test.salesforce.com/id/00DFx0000000001AAA/005Fx0000000001AAA' }), { status: 200 }), calls) });
    const url = new URL(oauth.authorizeUrl('https://app.example/cb', 'state', 'challenge'));
    expect(url.origin + url.pathname).toBe('https://test.salesforce.com/services/oauth2/authorize');
    expect(url.searchParams.get('scope')).toBe('api refresh_token');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(await oauth.exchangeCode('code', 'https://app.example/cb', 'v')).toEqual({ tokens: { accessToken: 'a', refreshToken: 'r', expiresAt: null }, instanceUrl: 'https://example.my.salesforce.com', orgId: '00DFx0000000001AAA' });
    expect(calls[0]!.url).toBe('https://test.salesforce.com/services/oauth2/token');
    const revoked: Call[] = [];
    expect(await new SalesforceOAuth({ clientId: 'id', clientSecret: 'sec', environment: 'production', fetch: recording(() => new Response('', { status: 200 }), revoked) }).revoke('r')).toBe(true);
    expect(revoked[0]).toMatchObject({ url: 'https://login.salesforce.com/services/oauth2/revoke', init: { body: 'token=r' } });
  });
  it('HubSpot: read scopes only, the 2026-03 token and revoke endpoints, and a refused grant is REVOKED', async () => {
    const calls: Call[] = [];
    const oauth = new HubSpotOAuth({ clientId: 'id', clientSecret: 'sec', now: () => 1_000, fetch: recording(() => new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 1800 }), { status: 200 }), calls) });
    expect(new URL(oauth.authorizeUrl('https://app.example/cb', 'state')).searchParams.get('scope')).toBe('oauth crm.objects.deals.read crm.objects.companies.read');
    expect(await oauth.exchangeCode('code', 'https://app.example/cb')).toEqual({ accessToken: 'a', refreshToken: 'r', expiresAt: 1_000 + 1_800_000 });
    expect(calls[0]!.url).toBe(HUBSPOT_TOKEN_URL);
    await expect(new HubSpotOAuth({ clientId: 'id', clientSecret: 'sec', fetch: (async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })) as typeof fetch }).refresh('r')).rejects.toMatchObject({ reason: 'REVOKED' });
    const revoked: Call[] = [];
    expect(await new HubSpotOAuth({ clientId: 'id', clientSecret: 'sec', fetch: recording(() => new Response('', { status: 200 }), revoked) }).revoke('r')).toBe(true);
    expect(revoked[0]!.url).toBe('https://api.hubapi.com/oauth/2026-03/token/revoke');
    expect(Object.fromEntries(new URLSearchParams(String(revoked[0]!.init.body)))).toEqual({ token: 'r', token_type_hint: 'refresh_token', client_id: 'id', client_secret: 'sec' });
    expect(HUBSPOT_TOKEN_URL).toBe('https://api.hubapi.com/oauth/2026-03/token');
    expect(HUBSPOT_REVOKE_URL).toBe(revoked[0]!.url);
  });
  it('HubSpot: names the portal from the account details, and refuses anything else', async () => {
    const calls: Call[] = [];
    expect(await hubSpotPortalId('tok', recording(() => new Response(JSON.stringify({ portalId: 9100002, companyCurrency: 'USD' }), { status: 200 }), calls))).toBe('9100002');
    expect(calls[0]).toMatchObject({ url: 'https://api.hubapi.com/account-info/v3/details', init: { method: 'GET', redirect: 'manual', headers: { Authorization: 'Bearer tok' } } });
    await expect(hubSpotPortalId('tok', (async () => new Response('{}', { status: 200 })) as typeof fetch)).rejects.toMatchObject({ code: 'MALFORMED' });
    await expect(hubSpotPortalId('tok', (async () => new Response('{}', { status: 401 })) as typeof fetch)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it('Salesforce: a PKCE challenge from a server-side verifier; the stored refresh token for revoke', async () => {
    const verifier = 'v'.repeat(64);
    expect(salesforcePkce(verifier)).toEqual({ verifier, challenge: salesforcePkce(verifier).challenge });
    expect(salesforcePkce(verifier).challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(() => salesforcePkce('short')).toThrow(CrmError);
    const secrets = new MemorySecretStore();
    await secrets.put('secretref:o/d/verified-source/c', JSON.stringify({ accessToken: 'a', refreshToken: 'r', expiresAt: null }));
    expect(await storedCrmRefreshToken(secrets, 'secretref:o/d/verified-source/c')).toBe('r');
    expect(await storedCrmRefreshToken(secrets, 'secretref:missing')).toBeNull();
  });
  it('refreshes a stored token a minute early, or once per pull when no lifetime is stated', async () => {
    const secrets = new MemorySecretStore();
    const ref = 'secretref:o/d/verified-source/c';
    await secrets.put(ref, JSON.stringify({ accessToken: 'old', refreshToken: 'r1', expiresAt: null }));
    let refreshes = 0;
    const token = crmAccessToken(async () => ({ accessToken: `new${++refreshes}`, refreshToken: 'r2', expiresAt: null }), secrets, ref, () => 0);
    expect(await token()).toBe('new1');
    expect(await token()).toBe('new1');
    expect(JSON.parse(await secrets.get(ref))).toMatchObject({ accessToken: 'new1', refreshToken: 'r2' });
    await expect(crmAccessToken(async () => ({ accessToken: 'x', refreshToken: 'y', expiresAt: 0 }), secrets, 'secretref:missing')()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});
