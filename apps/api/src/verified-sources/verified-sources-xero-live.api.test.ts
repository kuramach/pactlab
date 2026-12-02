import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { XERO_CONNECTIONS_URL, XERO_DISCOVERY_URL, XERO_FIXTURE_ORGANISATIONS, XeroError, XeroFixtureTransport, XeroOAuth, type SecretStore, type XeroEntity } from '@pactlab/connectors';
import {
  addSyntheticDealMember,
  createSyntheticTenant,
  startTestDatabase,
  type SyntheticTenant,
  type TestDatabase,
} from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
const AUTHORIZE_URL = 'https://login.xero.com/identity/connect/authorize';
const TOKEN_URL = 'https://identity.xero.com/connect/token';
const REVOKE_URL = 'https://identity.xero.com/connect/revocation';
const CALLBACK = 'https://app.pactlab.test/settings/verified-sources/xero/callback';
const CLEAN = XERO_FIXTURE_ORGANISATIONS['kestrel-clean'].tenantId;
const COOKED = XERO_FIXTURE_ORGANISATIONS['kestrel-cooked'].tenantId;
const PRACTICE = '7a1d0c3e-0000-4000-8000-0000000000aa';
type Body = Record<string, unknown>;
type Method = 'GET' | 'POST';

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

/** What each synthetic grant reaches, as `/connections` lists it (a practice is never offered). */
const GRANTS: Record<string, { id: string; tenantId: string; tenantType: string }[]> = {
  one: [
    { id: newId(), tenantId: CLEAN, tenantType: 'ORGANISATION' },
    { id: newId(), tenantId: PRACTICE, tenantType: 'PRACTICE' },
  ],
  two: [
    { id: newId(), tenantId: CLEAN, tenantType: 'ORGANISATION' },
    { id: newId(), tenantId: COOKED, tenantType: 'ORGANISATION' },
  ],
};

/**
 * T-200j acceptance: live Xero consent from the pact. The seller starts at Xero (endpoints from its
 * discovery document), the callback is exchanged server side, `/connections` names the organisations the
 * grant reaches and only the one chosen is read, through the live transport. Tokens live only in the
 * credential store. A grant reaching several organisations waits for the seller's pick (or is cancelled and
 * destroyed); a spent choice is never reused. Revoking revokes the refresh token at Xero and destroys the
 * credential. Xero is replayed: its token shapes, and the synthetic organisations served at the live URLs.
 */
describe('verified sources: live Xero consent (T-200j)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const store = new MemoryStore();
  const xeroCalls: { url: string; body: string; tenant: string | null }[] = [];
  let clock = new Date('2026-11-30T12:00:00Z');
  let issued = 0;
  let oneOrgSource = '';
  let cookedSource = '';

  const fixtures: Record<string, XeroFixtureTransport> = {
    [CLEAN]: new XeroFixtureTransport('kestrel-clean', { now: () => clock }),
    [COOKED]: new XeroFixtureTransport('kestrel-cooked', { now: () => clock }),
  };
  const grantOf = (bearer: string) => /^Bearer access-(one|two)-\d+$/.exec(bearer)?.[1] ?? null;
  const fakeFetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const body = typeof init.body === 'string' ? init.body : '';
    const headers = (init.headers ?? {}) as Record<string, string>;
    expect(init.redirect).toBe('manual');
    xeroCalls.push({ url: `${url.origin}${url.pathname}`, body, tenant: headers['xero-tenant-id'] ?? null });
    if (url.toString() === XERO_DISCOVERY_URL)
      return Response.json({ authorization_endpoint: AUTHORIZE_URL, token_endpoint: TOKEN_URL, revocation_endpoint: REVOKE_URL, token_endpoint_auth_methods_supported: ['client_secret_basic'] });
    if (url.toString() === TOKEN_URL) {
      expect(headers['authorization']).toBe(`Basic ${Buffer.from('pactlab-xero-client:pactlab-xero-secret').toString('base64')}`);
      const form = new URLSearchParams(body);
      const grant = form.get('grant_type') === 'refresh_token' ? /^refresh-(one|two)-\d+$/.exec(form.get('refresh_token') ?? '')?.[1] : { 'one-org': 'one', 'two-orgs': 'two' }[form.get('code') ?? ''];
      if (!grant) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      issued += 1;
      return Response.json({ access_token: `access-${grant}-${issued}`, refresh_token: `refresh-${grant}-${issued}`, expires_in: 1800, token_type: 'Bearer' });
    }
    if (url.toString() === REVOKE_URL) return new Response(null, { status: 200 });
    if (url.toString() === XERO_CONNECTIONS_URL) {
      const grant = grantOf(headers['authorization'] ?? '');
      return grant ? Response.json(GRANTS[grant]) : new Response(null, { status: 401 });
    }
    if (url.hostname === 'api.xero.com' && url.pathname.startsWith('/api.xro/2.0/')) {
      const grant = grantOf(headers['Authorization'] ?? '');
      const tenant = headers['xero-tenant-id'] ?? '';
      // Only an organisation the grant reaches answers.
      if (!grant || !GRANTS[grant]?.some((c) => c.tenantId === tenant && c.tenantType === 'ORGANISATION')) return new Response(null, { status: 403 });
      const fixture = fixtures[tenant]!;
      const path = url.pathname.slice('/api.xro/2.0'.length);
      try {
        const history = /^\/Invoices\/([0-9a-f-]{36})\/History$/.exec(path);
        const raw = path === '/Organisation'
          ? await fixture.organisation()
          : history
            ? await fixture.invoiceHistory(history[1]!)
            : await fixture.page(path.slice(1) as XeroEntity, Number(url.searchParams.get('page')));
        return new Response(raw.body, { status: 200, headers: { 'xero-correlation-id': `corr-${xeroCalls.length}` } });
      } catch (error) {
        if (error instanceof XeroError) return new Response(null, { status: 404 });
        throw error;
      }
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, method: Method, url: string, payload?: Body) {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }
  const startState = async () => {
    const started = await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/xero/start`, {});
    expect(started.status, started.text).toBe(201);
    return new URL(started.body['authorizeUrl'] as string).searchParams.get('state') ?? '';
  };
  const signIns = '/v1/verified-source-sign-ins/xero';
  const ref = (connectionId: string) => `secretref:${a.organizationId}/${a.dealId}/verified-source/${connectionId}`;

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Harrier');
    await db.owner.query(`UPDATE deals SET target_name = 'Kestrel Analytics Ltd (synthetic)' WHERE id = $1`, [a.dealId]);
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
        now: () => clock,
        xero: {
          oauth: new XeroOAuth({ clientId: 'pactlab-xero-client', clientSecret: 'pactlab-xero-secret', fetch: fakeFetch, now: () => clock.getTime() }),
          secrets: store,
          stateSecret: 'test-state-secret-test-state-secret',
          webOrigin: 'https://app.pactlab.test',
          fetch: fakeFetch,
        },
      },
    });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    const seller = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    tokens['seller'] = await token(seller.subject, a.auth0OrganizationId);
    const other = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    tokens['otherSeller'] = await token(other.subject, a.auth0OrganizationId);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('the seller signs in at Xero for the read-only scopes; only the seller may start', async () => {
    expect((await call('lead', 'POST', `/v1/deals/${a.dealId}/verified-sources/xero/start`, {})).status).toBe(403);
    const started = await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/xero/start`, {});
    expect(started.status, started.text).toBe(201);
    const url = new URL(started.body['authorizeUrl'] as string);
    expect(url.origin + url.pathname).toBe(AUTHORIZE_URL);
    expect(url.searchParams.get('scope')).toBe('offline_access accounting.settings.read accounting.transactions.read');
    expect(url.searchParams.get('redirect_uri')).toBe(CALLBACK);
    expect(url.searchParams.get('client_id')).toBe('pactlab-xero-client');
    // QuickBooks consent is not configured here, and says so; Xero's is.
    expect((await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/quickbooks/start`, {})).body['code']).toBe('LIVE_CONSENT_NOT_CONFIGURED');
    expect((await call('seller', 'GET', `/v1/deals/${a.dealId}/verified-sources`)).body).toMatchObject({ liveConsent: false, xeroConsent: true });
  });

  it('a grant reaching one organisation connects it at once; the tokens stay in the store and only it is read', async () => {
    const state = await startState();
    // Someone else, a forged state, or a refused code: nothing is connected.
    expect((await call('otherSeller', 'POST', `${signIns}/callback`, { code: 'one-org', state })).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('seller', 'POST', `${signIns}/callback`, { code: 'one-org', state: `${state.split('.')[0]}.forged` })).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('seller', 'POST', `${signIns}/callback`, { code: 'bad-code', state })).body['code']).toBe('CONSENT_REFUSED');

    const before = xeroCalls.length;
    const done = await call('seller', 'POST', `${signIns}/callback`, { code: 'one-org', state });
    expect(done.status, done.text).toBe(201);
    expect(done.body).toMatchObject({ kind: 'CONNECTED', dealId: a.dealId });
    oneOrgSource = done.body['connectionId'] as string;
    const exchange = xeroCalls.slice(before).find((c) => c.url === TOKEN_URL);
    expect(Object.fromEntries(new URLSearchParams(exchange?.body ?? ''))).toEqual({ grant_type: 'authorization_code', code: 'one-org', redirect_uri: CALLBACK });
    // Every read went to the chosen organisation; the practice the grant also reaches was never asked.
    const reads = xeroCalls.slice(before).filter((c) => c.url.startsWith('https://api.xero.com/api.xro/'));
    expect(reads.length).toBeGreaterThan(2);
    expect(reads.every((c) => c.tenant === CLEAN)).toBe(true);

    const row = await db.owner.query<{ mode: string; credential_ref: string; external_account_ref: string }>(`SELECT mode, credential_ref, external_account_ref FROM connections WHERE id = $1`, [oneOrgSource]);
    expect(row.rows[0]).toMatchObject({ mode: 'LIVE', external_account_ref: CLEAN, credential_ref: ref(oneOrgSource) });
    expect(JSON.parse(store.values.get(ref(oneOrgSource)) ?? '{}')).toMatchObject({ refreshToken: expect.stringMatching(/^refresh-one-/) });
    const listed = await call('seller', 'GET', `/v1/deals/${a.dealId}/verified-sources`);
    expect(listed.text).not.toMatch(/refresh-(one|two)|access-(one|two)/);
    const audit = await db.owner.query<{ text: string }>(`SELECT string_agg(action || ' ' || coalesce(target_id, ''), ' | ') AS text FROM audit_events WHERE deal_id = $1`, [a.dealId]);
    expect(audit.rows[0]?.text).not.toMatch(/refresh-(one|two)|access-(one|two)/);
    expect(audit.rows[0]?.text).toContain('verified_source.connected');

    // The first pull ran through the live transport: level 4, restricted, named by Xero's responses.
    const evidence = await db.owner.query<{ n: number; lo: number; restricted: boolean }>(`SELECT count(*)::int AS n, min(trust_level) AS lo, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted FROM evidence_items WHERE connection_id = $1`, [oneOrgSource]);
    expect(evidence.rows[0]).toMatchObject({ lo: 4, restricted: true });
    expect(Number(evidence.rows[0]?.n)).toBeGreaterThan(1000);
    const pulls = await db.owner.query<{ endpoint: string; request_id: string }>(`SELECT endpoint, request_id FROM provider_pulls WHERE connection_id = $1 LIMIT 1`, [oneOrgSource]);
    expect(pulls.rows[0]?.endpoint).toMatch(/^\/api\.xro\/2\.0\//);
    expect(pulls.rows[0]?.request_id).toMatch(/^corr-/);
    const run = await db.owner.query<{ connector_version: string }>(`SELECT connector_version FROM sync_runs WHERE connection_id = $1 LIMIT 1`, [oneOrgSource]);
    expect(run.rows[0]?.connector_version).toBe('xero-live-1');
  });

  it('a pull after the access token lapsed refreshes it and keeps Xero’s new refresh token', async () => {
    clock = new Date(clock.getTime() + 3_600_000);
    const before = issued;
    const pulled = await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/${oneOrgSource}/pull`);
    expect(pulled.status, pulled.text).toBe(201);
    expect(JSON.parse(store.values.get(ref(oneOrgSource)) ?? '{}').refreshToken).toBe(`refresh-one-${before + 1}`);
  });

  let choice = '';

  it('a grant reaching several organisations waits for the seller to pick one; only that one is read', async () => {
    const state = await startState();
    const done = await call('seller', 'POST', `${signIns}/callback`, { code: 'two-orgs', state });
    expect(done.status, done.text).toBe(201);
    expect(done.body).toMatchObject({ kind: 'CHOOSE', dealId: a.dealId });
    choice = done.body['choice'] as string;
    expect(choice).not.toMatch(/refresh-|access-/);
    // Nothing is connected or pulled before the pick.
    expect((await db.owner.query(`SELECT 1 FROM connections WHERE deal_id = $1 AND external_account_ref = $2`, [a.dealId, COOKED])).rowCount).toBe(0);

    // The choice is the seller's own: the buyer and another seller are refused.
    expect((await call('lead', 'GET', `${signIns}/choices?choice=${encodeURIComponent(choice)}`)).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('otherSeller', 'GET', `${signIns}/choices?choice=${encodeURIComponent(choice)}`)).body['code']).toBe('CONSENT_EXPIRED');
    const offered = await call('seller', 'GET', `${signIns}/choices?choice=${encodeURIComponent(choice)}`);
    expect(offered.status, offered.text).toBe(200);
    expect(offered.body).toMatchObject({ dealId: a.dealId, notListed: 0 });
    expect((offered.body['organisations'] as { tenantId: string; name: string | null }[]).map((o) => o.tenantId).sort()).toEqual([CLEAN, COOKED].sort());
    expect((offered.body['organisations'] as { name: string | null }[]).every((o) => o.name === 'Kestrel Analytics (synthetic)')).toBe(true);

    expect((await call('seller', 'POST', `${signIns}/choose`, { choice, tenantId: PRACTICE })).body['code']).toBe('NOT_IN_GRANT');
    expect((await call('seller', 'POST', `${signIns}/choose`, { choice, tenantId: newId() })).body['code']).toBe('NOT_IN_GRANT');
    const before = xeroCalls.length;
    const chosen = await call('seller', 'POST', `${signIns}/choose`, { choice, tenantId: COOKED });
    expect(chosen.status, chosen.text).toBe(201);
    expect(chosen.body).toMatchObject({ kind: 'CONNECTED', dealId: a.dealId });
    cookedSource = chosen.body['connectionId'] as string;
    const reads = xeroCalls.slice(before).filter((c) => c.url.startsWith('https://api.xero.com/api.xro/'));
    expect(reads.length).toBeGreaterThan(2);
    expect(reads.every((c) => c.tenant === COOKED)).toBe(true);
    expect(JSON.parse(store.values.get(ref(cookedSource)) ?? '{}')).toMatchObject({ refreshToken: expect.stringMatching(/^refresh-two-/) });
  });

  it('a spent choice is never reused for another organisation, and its credential is left intact', async () => {
    const reused = await call('seller', 'POST', `${signIns}/choose`, { choice, tenantId: CLEAN });
    expect(reused.body['code']).toBe('CONSENT_EXPIRED');
    expect(store.values.has(ref(cookedSource))).toBe(true);
    expect(store.values.has(ref(oneOrgSource))).toBe(true);
    // Choosing the same organisation again is a replay: the same connection.
    const replay = await call('seller', 'POST', `${signIns}/choose`, { choice, tenantId: COOKED });
    expect(replay.body['connectionId']).toBe(cookedSource);
  });

  it('cancelling a pending choice destroys its tokens', async () => {
    const state = await startState();
    const done = await call('seller', 'POST', `${signIns}/callback`, { code: 'two-orgs', state });
    const pending = done.body['choice'] as string;
    const pendingId = JSON.parse(Buffer.from(pending.split('.')[0]!, 'base64url').toString('utf8')).c as string;
    expect(store.values.has(ref(pendingId))).toBe(true);
    const cancelled = await call('seller', 'POST', `${signIns}/cancel`, { choice: pending });
    expect(cancelled.status, cancelled.text).toBe(201);
    expect(store.values.has(ref(pendingId))).toBe(false);
    expect((await call('seller', 'POST', `${signIns}/choose`, { choice: pending, tenantId: COOKED })).body['code']).toBe('CONSENT_EXPIRED');
    // A choice outlives its ten minutes for no one.
    const late = await call('seller', 'POST', `${signIns}/callback`, { code: 'two-orgs', state: await startState() });
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect((await call('seller', 'GET', `${signIns}/choices?choice=${encodeURIComponent(late.body['choice'] as string)}`)).body['code']).toBe('CONSENT_EXPIRED');
  });

  it('the forensics over a live Xero organisation are worded for Xero', async () => {
    const run = await call('lead', 'POST', `/v1/deals/${a.dealId}/verified-sources/${cookedSource}/forensics`, {});
    expect(run.status, run.text).toBe(201);
    const results = run.body['results'] as { check: string; outcome: string; detail: string }[];
    expect(results.find((r) => r.check === 'COMPANY_AGE')).toMatchObject({ outcome: 'FLAG', detail: expect.stringContaining('The Xero organisation was created on 2026-09-14') });
    expect(results.find((r) => r.check === 'IDENTITY')).toMatchObject({ outcome: 'FLAG', detail: expect.stringContaining('The Xero organisation connected to this pact') });
    expect(results.find((r) => r.check === 'EDIT_ACTIVITY')?.outcome).toBe('NOT_AVAILABLE');
    expect(JSON.stringify(results)).not.toContain('QuickBooks');
  });

  it('revoking revokes the refresh token at Xero and destroys the credential', async () => {
    const refreshToken = JSON.parse(store.values.get(ref(oneOrgSource)) ?? '{}').refreshToken as string;
    const before = xeroCalls.length;
    const revoked = await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/${oneOrgSource}/revoke`);
    expect(revoked.status, revoked.text).toBe(201);
    expect(revoked.body['status']).toBe('REVOKED');
    const revocation = xeroCalls.slice(before).find((c) => c.url === REVOKE_URL);
    expect(new URLSearchParams(revocation?.body ?? '').get('token')).toBe(refreshToken);
    expect(store.values.has(ref(oneOrgSource))).toBe(false);
    const audit = await db.owner.query<{ target_id: string }>(`SELECT target_id FROM audit_events WHERE deal_id = $1 AND action = 'verified_source.revoked' ORDER BY occurred_at DESC LIMIT 1`, [a.dealId]);
    expect(audit.rows[0]?.target_id).toBe(`${oneOrgSource} · revoked at Xero: confirmed`);
    expect((await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/${oneOrgSource}/pull`)).body['code']).toBe('CONNECTION_REVOKED');
  });
});
