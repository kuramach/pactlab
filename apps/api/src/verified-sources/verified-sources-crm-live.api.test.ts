import 'reflect-metadata';
import { createHash } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { HubSpotFixtureTransport, HubSpotOAuth, SalesforceFixtureTransport, SalesforceOAuth, type SecretStore } from '@pactlab/connectors';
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
const HUBSPOT_TOKEN = 'https://api.hubapi.com/oauth/2026-03/token';
const HUBSPOT_REVOKE = 'https://api.hubapi.com/oauth/2026-03/token/revoke';
const SF_TOKEN = 'https://test.salesforce.com/services/oauth2/token';
const SF_REVOKE = 'https://test.salesforce.com/services/oauth2/revoke';
const SF_INSTANCE = 'https://finch-dev-ed.my.salesforce.com';
const ORG = '00DFx0000000001AAA';
const PORTAL = '9100001';
type Body = Record<string, unknown>;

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
 * T-200l acceptance: live HubSpot and Salesforce consent from the pact, mirroring QuickBooks and NetSuite. The
 * seller starts at the provider with a signed state (Salesforce with a PKCE challenge whose verifier never leaves
 * Pactlab); the callback's code is exchanged; HubSpot's portal is read from the account details and Salesforce's
 * org host and id from the token response; the tokens live only in the credential store; pulls go through the live
 * transports with `crmAccessToken`; a refused refresh asks the seller to connect again; revoking revokes at the
 * provider and destroys the credential. Both providers are replayed: their documented token shapes, and the
 * synthetic Wren portal and Finch org served through the live transports' URLs.
 */
describe('verified sources: live HubSpot and Salesforce consent (T-200l)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const store = new MemoryStore();
  const calls: { url: string; body: string; authorization: string }[] = [];
  let clock = new Date('2026-11-30T12:00:00Z');
  let challenge = '';
  let refuseRefresh = false;
  let instanceUrl = SF_INSTANCE;
  const ids: Record<'hubspot' | 'salesforce', string> = { hubspot: '', salesforce: '' };

  const portal = new HubSpotFixtureTransport('wren-clean', { now: () => clock });
  const org = new SalesforceFixtureTransport('finch-clean', { now: () => clock });
  const fakeFetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const body = typeof init.body === 'string' ? init.body : '';
    const headers = (init.headers ?? {}) as Record<string, string>;
    expect(init.redirect).toBe('manual');
    const plain = `${url.origin}${url.pathname}`;
    if ([HUBSPOT_TOKEN, HUBSPOT_REVOKE, SF_TOKEN, SF_REVOKE].includes(plain)) {
      calls.push({ url: plain, body, authorization: headers['authorization'] ?? '' });
      if (plain === HUBSPOT_REVOKE || plain === SF_REVOKE) return new Response(null, { status: 200 });
      const form = new URLSearchParams(body);
      if (form.get('grant_type') === 'refresh_token' && refuseRefresh) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      if (form.get('code') === 'bad-code') return Response.json({ error: 'invalid_grant' }, { status: 400 });
      const n = calls.length;
      if (plain === HUBSPOT_TOKEN) return Response.json({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 1800, token_type: 'bearer', token_use: 'access_token' });
      // PKCE: the verifier sent must hash to the challenge Salesforce was shown.
      if (form.get('grant_type') === 'authorization_code' && createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== challenge)
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({ access_token: `access-${n}`, ...(form.get('grant_type') === 'authorization_code' ? { refresh_token: `refresh-${n}` } : {}), instance_url: instanceUrl, id: `https://test.salesforce.com/id/${ORG}/005Fx0000000001AAA`, token_type: 'Bearer' });
    }
    expect(headers['Authorization']).toMatch(/^Bearer access-\d+$/);
    if (url.origin === 'https://api.hubapi.com') {
      const raw =
        url.pathname === '/account-info/v3/details' ? await portal.accountInfo()
        : url.pathname === '/crm/v3/pipelines/deals' ? await portal.pipelines()
        : url.pathname === '/crm/v3/objects/deals' ? await portal.deals(url.searchParams.get('after'))
        : url.pathname === '/crm/v3/objects/companies/batch/read' ? await portal.companies((JSON.parse(body) as { inputs: { id: string }[] }).inputs.map((i) => i.id))
        : null;
      return raw ? new Response(raw.body, { status: 200 }) : new Response(null, { status: 404 });
    }
    if (url.origin === SF_INSTANCE) {
      expect(init.method).toBe('GET');
      const raw = url.pathname.endsWith('/query') ? await org.opportunities() : await org.next(url.pathname);
      return new Response(raw.body, { status: 200 });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;

  const token = (subject: string, orgId: string) =>
    new SignJWT({ org_id: orgId }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, url: string, payload?: Body) {
    const response = await app.inject({ method: payload ? 'POST' : 'GET', url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }
  const refOf = (id: string) => `secretref:${a.organizationId}/${a.dealId}/verified-source/${id}`;

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Crmlive');
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    const live = { secrets: store, stateSecret: 'test-state-secret-test-state-secret', webOrigin: 'https://app.pactlab.test', fetch: fakeFetch };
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
        hubSpot: { ...live, oauth: new HubSpotOAuth({ clientId: 'hs-client', clientSecret: 'hs-secret', fetch: fakeFetch, now: () => clock.getTime() }) },
        salesforce: { ...live, oauth: new SalesforceOAuth({ clientId: 'sf-client', clientSecret: 'sf-secret', environment: 'sandbox', fetch: fakeFetch }) },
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

  it('the list says which sign-ins are live here', async () => {
    const listed = await call('seller', `/v1/deals/${a.dealId}/verified-sources`);
    expect(listed.body).toMatchObject({ liveConsent: false, netSuiteLiveConsent: false, hubSpotLiveConsent: true, salesforceLiveConsent: true });
  });

  it('the seller signs in at HubSpot; the portal is read from the account details and the tokens stay in the store', async () => {
    const path = `/v1/deals/${a.dealId}/verified-sources/hubspot/start`;
    expect((await call('lead', path, {})).status).toBe(403);
    const started = await call('seller', path, {});
    expect(started.status, started.text).toBe(201);
    const url = new URL(started.body['authorizeUrl'] as string);
    expect(url.origin + url.pathname).toBe('https://app.hubspot.com/oauth/authorize');
    expect(Object.fromEntries([...url.searchParams].filter(([k]) => k !== 'state'))).toEqual({ client_id: 'hs-client', scope: 'oauth crm.objects.deals.read crm.objects.companies.read', redirect_uri: 'https://app.pactlab.test/settings/verified-sources/hubspot/callback' });
    const state = url.searchParams.get('state') ?? '';
    expect(JSON.parse(Buffer.from(state.split('.')[0]!, 'base64url').toString('utf8'))).toMatchObject({ k: 'VERIFIED_SOURCE', p: 'hubspot', d: a.dealId, v: 'PACT' });
    expect(store.values.size).toBe(0);

    const callback = '/v1/verified-source-sign-ins/hubspot/callback';
    expect((await call('otherSeller', callback, { code: 'c', state })).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('seller', callback, { code: 'c', state: `${state.split('.')[0]}.forged-signature-here` })).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('seller', callback, { code: 'bad-code', state })).body['code']).toBe('CONSENT_REFUSED');
    // A Salesforce callback cannot take a HubSpot state.
    expect((await call('seller', '/v1/verified-source-sign-ins/salesforce/callback', { code: 'c', state })).body['code']).toBe('CONSENT_EXPIRED');

    const done = await call('seller', callback, { code: 'good-code', state });
    expect(done.status, done.text).toBe(201);
    ids.hubspot = done.body['connectionId'] as string;
    const exchange = calls.find((c) => c.body.includes('good-code') && c.url === HUBSPOT_TOKEN)!;
    expect(Object.fromEntries(new URLSearchParams(exchange.body))).toEqual({ grant_type: 'authorization_code', code: 'good-code', redirect_uri: 'https://app.pactlab.test/settings/verified-sources/hubspot/callback', client_id: 'hs-client', client_secret: 'hs-secret' });
    const row = await db.owner.query<{ provider: string; mode: string; credential_ref: string; external_account_ref: string }>(`SELECT provider, mode, credential_ref, external_account_ref FROM connections WHERE id = $1`, [ids.hubspot]);
    expect(row.rows[0]).toMatchObject({ provider: 'hubspot', mode: 'LIVE', external_account_ref: PORTAL, credential_ref: refOf(ids.hubspot) });
    expect(JSON.parse(store.values.get(refOf(ids.hubspot)) ?? '{}')).toMatchObject({ refreshToken: expect.stringMatching(/^refresh-/) });
    // The first pull ran through the live transport: deals and their history, level 4, restricted.
    const evidence = await db.owner.query<{ type: string; n: number; lo: number; restricted: boolean }>(`SELECT evidence_type AS type, count(*)::int AS n, min(trust_level) AS lo, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted FROM evidence_items WHERE connection_id = $1 GROUP BY evidence_type`, [ids.hubspot]);
    expect(Number(evidence.rows.find((r) => r.type === 'crm.deal')?.n)).toBeGreaterThan(50);
    expect(Number(evidence.rows.find((r) => r.type === 'crm.deal_history')?.n)).toBeGreaterThan(50);
    expect(evidence.rows.every((r) => r.lo === 4 && r.restricted)).toBe(true);
    const version = await db.owner.query<{ connector_version: string }>(`SELECT connector_version FROM sync_runs WHERE connection_id = $1 LIMIT 1`, [ids.hubspot]);
    expect(version.rows[0]?.connector_version).toBe('hubspot-live-1');
  });

  it('the seller signs in at Salesforce with PKCE; the org host and id are kept on the connection', async () => {
    const started = await call('seller', `/v1/deals/${a.dealId}/verified-sources/salesforce/start`, {});
    expect(started.status, started.text).toBe(201);
    const url = new URL(started.body['authorizeUrl'] as string);
    expect(url.origin + url.pathname).toBe('https://test.salesforce.com/services/oauth2/authorize');
    expect(url.searchParams.get('scope')).toBe('api refresh_token');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    challenge = url.searchParams.get('code_challenge') ?? '';
    const state = url.searchParams.get('state') ?? '';
    expect(JSON.parse(Buffer.from(state.split('.')[0]!, 'base64url').toString('utf8'))).toMatchObject({ p: 'salesforce', n: expect.stringMatching(/^[A-Za-z0-9_-]{24}$/) });
    expect(state).not.toContain(challenge);

    const callback = '/v1/verified-source-sign-ins/salesforce/callback';
    // An instance outside Salesforce's hosts is refused before anything is kept.
    const kept = store.values.size;
    instanceUrl = 'https://evil.example';
    expect((await call('seller', callback, { code: 'good-code', state })).body['code']).toBe('CONSENT_REFUSED');
    instanceUrl = SF_INSTANCE;
    expect(store.values.size).toBe(kept);

    const done = await call('seller', callback, { code: 'good-code', state });
    expect(done.status, done.text).toBe(201);
    ids.salesforce = done.body['connectionId'] as string;
    const exchange = calls.filter((c) => c.url === SF_TOKEN && c.body.includes('good-code')).at(-1)!;
    expect(Object.fromEntries(new URLSearchParams(exchange.body))).toMatchObject({ grant_type: 'authorization_code', client_id: 'sf-client', redirect_uri: 'https://app.pactlab.test/settings/verified-sources/salesforce/callback', code_verifier: expect.stringMatching(/^[A-Za-z0-9_-]{43,128}$/) });
    const row = await db.owner.query<{ external_account_ref: string; config: Record<string, string> }>(`SELECT external_account_ref, config FROM connections WHERE id = $1`, [ids.salesforce]);
    expect(row.rows[0]).toMatchObject({ external_account_ref: ORG, config: { environment: 'sandbox', instanceUrl: SF_INSTANCE } });
    const deals = await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM evidence_items WHERE connection_id = $1 AND evidence_type = 'crm.deal'`, [ids.salesforce]);
    expect(Number(deals.rows[0]?.n)).toBeGreaterThan(50);
    // Salesforce states no token lifetime, so each pull refreshes once.
    expect(calls.some((c) => c.url === SF_TOKEN && new URLSearchParams(c.body).get('grant_type') === 'refresh_token')).toBe(true);
    // The tokens are nowhere a person can read them.
    const listed = await call('seller', `/v1/deals/${a.dealId}/verified-sources`);
    expect(listed.text).not.toMatch(/refresh-\d|access-\d/);
    const audit = await db.owner.query<{ text: string }>(`SELECT string_agg(action || ' ' || coalesce(target_id, ''), ' | ') AS text FROM audit_events WHERE deal_id = $1`, [a.dealId]);
    expect(audit.rows[0]?.text).not.toMatch(/refresh-\d|access-\d/);
    expect(audit.rows[0]?.text).toContain('salesforce · PACT');
  });

  it('a refused refresh fails the pull and asks the seller to connect again', async () => {
    clock = new Date(clock.getTime() + 2 * 3_600_000);
    refuseRefresh = true;
    try {
      const pulled = await call('seller', `/v1/deals/${a.dealId}/verified-sources/${ids.hubspot}/pull`, {});
      expect(pulled.status).toBe(422);
      expect(pulled.body['code']).toBe('CONSENT_REQUIRED');
      const run = await db.owner.query<{ status: string }>(`SELECT status FROM sync_runs WHERE connection_id = $1 ORDER BY created_at DESC LIMIT 1`, [ids.hubspot]);
      expect(run.rows[0]?.status).toBe('FAILED');
    } finally {
      refuseRefresh = false;
    }
    const pulled = await call('seller', `/v1/deals/${a.dealId}/verified-sources/${ids.hubspot}/pull`, {});
    expect(pulled.status, pulled.text).toBe(201);
  });

  it('the buyer runs the deal-edit checks over the live HubSpot history; the clean portal passes', async () => {
    const run = await call('lead', `/v1/deals/${a.dealId}/verified-sources/${ids.hubspot}/forensics`, {});
    expect(run.status, run.text).toBe(201);
    const edits = (run.body['results'] as { key: string; outcome: string }[]).filter((r) => r.key.startsWith('deal-edits:'));
    expect(edits.map((r) => r.outcome)).toEqual(['PASS', 'PASS', 'PASS']);
  });

  it('revoking revokes the refresh token at each provider and destroys the credential', async () => {
    for (const [provider, url, label] of [['hubspot', HUBSPOT_REVOKE, 'HubSpot'], ['salesforce', SF_REVOKE, 'Salesforce']] as const) {
      const id = ids[provider];
      const refreshToken = JSON.parse(store.values.get(refOf(id)) ?? '{}').refreshToken as string;
      const revoked = await call('seller', `/v1/deals/${a.dealId}/verified-sources/${id}/revoke`, {});
      expect(revoked.status, revoked.text).toBe(201);
      expect(revoked.body['status']).toBe('REVOKED');
      const last = calls.at(-1)!;
      expect(last.url).toBe(url);
      expect(new URLSearchParams(last.body).get('token')).toBe(refreshToken);
      expect(store.values.has(refOf(id))).toBe(false);
      const audit = await db.owner.query<{ target_id: string }>(`SELECT target_id FROM audit_events WHERE deal_id = $1 AND action = 'verified_source.revoked' AND target_id LIKE $2`, [a.dealId, `${id}%`]);
      expect(audit.rows[0]?.target_id).toBe(`${id} · revoked at ${label}: confirmed`);
    }
    expect(Object.fromEntries(new URLSearchParams(calls.filter((c) => c.url === HUBSPOT_REVOKE).at(-1)!.body))).toEqual({ token: expect.stringMatching(/^refresh-/), token_type_hint: 'refresh_token', client_id: 'hs-client', client_secret: 'hs-secret' });
  });
});
