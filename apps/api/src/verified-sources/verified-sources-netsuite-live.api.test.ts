import 'reflect-metadata';
import { createHash } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { NETSUITE_PAGE_SIZE, NETSUITE_QUERIES, NetSuiteFixtureTransport, NetSuiteOAuth, type NetSuiteQuery, type SecretStore } from '@pactlab/connectors';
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
/** A sandbox account id as the redirect's `company` gives it; its host label is `9900001-sb1`. */
const ACCOUNT = '9900001_SB1';
const HOST = 'https://9900001-sb1.suitetalk.api.netsuite.com';
const TOKEN_URL = `${HOST}/services/rest/auth/oauth2/v1/token`;
const REVOKE_URL = `${HOST}/services/rest/auth/oauth2/v1/revoke`;
const CALLBACK = 'https://app.pactlab.test/settings/verified-sources/netsuite/callback';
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
 * T-200k acceptance: live NetSuite consent from the pact. The seller starts at NetSuite with a signed state
 * and a PKCE challenge (the verifier never leaves Pactlab); the callback's code is exchanged on the account
 * the redirect's `company` names; the tokens live only in the credential store; a pull after the hour
 * refreshes the access token; revoking revokes at NetSuite and destroys the credential. NetSuite is replayed:
 * its documented token shapes, and the synthetic Heron account served through the live transport's SuiteQL URL.
 */
describe('verified sources: live NetSuite consent (T-200k)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const store = new MemoryStore();
  const calls: { url: string; body: string; authorization: string }[] = [];
  let clock = new Date('2026-11-30T12:00:00Z');
  let sourceId = '';
  let challenge = '';
  let refuseRefresh = false;

  const fixture = new NetSuiteFixtureTransport('heron-clean', { now: () => clock });
  const byText = new Map(Object.entries(NETSUITE_QUERIES).map(([name, q]) => [q as string, name as NetSuiteQuery]));
  const fakeFetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const body = typeof init.body === 'string' ? init.body : '';
    const headers = init.headers as Record<string, string>;
    expect(init.redirect).toBe('manual');
    if (url.toString() === TOKEN_URL || url.toString() === REVOKE_URL) {
      calls.push({ url: url.toString(), body, authorization: headers['authorization'] ?? '' });
      if (url.toString() === REVOKE_URL) return new Response(null, { status: 200 });
      const form = new URLSearchParams(body);
      if (form.get('grant_type') === 'refresh_token' && refuseRefresh) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      if (form.get('code') === 'bad-code') return Response.json({ error: 'invalid_grant' }, { status: 400 });
      // PKCE: the verifier sent must hash to the challenge NetSuite was shown.
      if (form.get('grant_type') === 'authorization_code' && createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== challenge)
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      const n = calls.length;
      // A refresh returns a new access token only (NetSuite's confidential client).
      return Response.json(form.get('grant_type') === 'refresh_token' ? { access_token: `access-${n}`, expires_in: '3600', token_type: 'bearer' } : { access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: '3600', token_type: 'bearer' });
    }
    if (url.origin === HOST && url.pathname === '/services/rest/query/v1/suiteql') {
      expect(init.method).toBe('POST');
      expect(headers['Authorization']).toMatch(/^Bearer access-\d+$/);
      const name = byText.get((JSON.parse(body) as { q: string }).q);
      expect(name).toBeDefined();
      const page = Number(url.searchParams.get('offset')) / NETSUITE_PAGE_SIZE + 1;
      const raw = await fixture.query(name!, page);
      return new Response(raw.body, { status: 200 });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, url: string, payload?: Body) {
    const response = await app.inject({ method: payload ? 'POST' : 'GET', url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Netlive');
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
        netSuite: {
          oauth: new NetSuiteOAuth({ clientId: 'pactlab-test-client', clientSecret: 'pactlab-test-secret', fetch: fakeFetch, now: () => clock.getTime() }),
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

  it('only NetSuite is live here: QuickBooks sign-in stays off, and the list says which', async () => {
    const listed = await call('seller', `/v1/deals/${a.dealId}/verified-sources`);
    expect(listed.body).toMatchObject({ liveConsent: false, netSuiteLiveConsent: true });
    expect((await call('seller', `/v1/deals/${a.dealId}/verified-sources/quickbooks/start`, {})).body['code']).toBe('LIVE_CONSENT_NOT_CONFIGURED');
  });

  it('the seller signs in at NetSuite; the code is exchanged with the PKCE verifier and the tokens stay in the store', async () => {
    const path = `/v1/deals/${a.dealId}/verified-sources/netsuite/start`;
    expect((await call('lead', path, {})).status).toBe(403);
    const started = await call('seller', path, {});
    expect(started.status, started.text).toBe(201);
    const url = new URL(started.body['authorizeUrl'] as string);
    expect(url.origin + url.pathname).toBe('https://system.netsuite.com/app/login/oauth2/authorize.nl');
    expect(Object.fromEntries([...url.searchParams].filter(([k]) => k !== 'state' && k !== 'code_challenge'))).toEqual({
      response_type: 'code',
      client_id: 'pactlab-test-client',
      redirect_uri: CALLBACK,
      scope: 'rest_webservices',
      code_challenge_method: 'S256',
    });
    const state = url.searchParams.get('state') ?? '';
    challenge = url.searchParams.get('code_challenge') ?? '';
    expect(state.length).toBeGreaterThanOrEqual(22);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The state carries no verifier, only a nonce naming it.
    expect(JSON.parse(Buffer.from(state.split('.')[0]!, 'base64url').toString('utf8'))).toMatchObject({ k: 'VERIFIED_SOURCE', p: 'netsuite', d: a.dealId, v: 'PACT', n: expect.stringMatching(/^[A-Za-z0-9_-]{24}$/) });
    // Nothing is stored for a sign-in that is never finished.
    expect(store.values.size).toBe(0);

    const callback = '/v1/verified-source-sign-ins/netsuite/callback';
    // Someone else, a forged state, a malformed account id or a refused code: nothing is connected.
    expect((await call('otherSeller', callback, { code: 'c', state, company: ACCOUNT })).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('seller', callback, { code: 'c', state: `${state.split('.')[0]}.forged-signature-here`, company: ACCOUNT })).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('seller', callback, { code: 'c', state, company: 'evil.example' })).status).toBe(400);
    expect((await call('seller', callback, { code: 'bad-code', state, company: ACCOUNT })).body['code']).toBe('CONSENT_REFUSED');
    // A QuickBooks callback cannot take a NetSuite state.
    expect((await call('seller', '/v1/verified-source-sign-ins/quickbooks/callback', { code: 'c', state, realmId: '1' })).body['code']).toBe('LIVE_CONSENT_NOT_CONFIGURED');

    const done = await call('seller', callback, { code: 'good-code', state, company: ACCOUNT.toLowerCase() });
    expect(done.status, done.text).toBe(201);
    expect(done.body['dealId']).toBe(a.dealId);
    sourceId = done.body['connectionId'] as string;
    const exchange = calls.find((c) => c.body.includes('good-code'))!;
    expect(exchange.authorization).toBe(`Basic ${Buffer.from('pactlab-test-client:pactlab-test-secret').toString('base64')}`);
    expect(Object.fromEntries(new URLSearchParams(exchange.body))).toEqual({ grant_type: 'authorization_code', code: 'good-code', redirect_uri: CALLBACK, code_verifier: expect.stringMatching(/^[A-Za-z0-9_-]{43,128}$/) });

    const row = await db.owner.query<{ provider: string; mode: string; credential_ref: string; external_account_ref: string }>(`SELECT provider, mode, credential_ref, external_account_ref FROM connections WHERE id = $1`, [sourceId]);
    expect(row.rows[0]).toMatchObject({ provider: 'netsuite', mode: 'LIVE', external_account_ref: ACCOUNT, credential_ref: `secretref:${a.organizationId}/${a.dealId}/verified-source/${sourceId}` });
    expect(JSON.parse(store.values.get(row.rows[0]!.credential_ref) ?? '{}')).toMatchObject({ refreshToken: expect.stringMatching(/^refresh-/) });
    // The tokens are nowhere a person can read them: not on the view or the audit trail.
    const listed = await call('seller', `/v1/deals/${a.dealId}/verified-sources`);
    expect(listed.text).not.toMatch(/refresh-\d|access-\d/);
    const audit = await db.owner.query<{ text: string }>(`SELECT string_agg(action || ' ' || coalesce(target_id, ''), ' | ') AS text FROM audit_events WHERE deal_id = $1`, [a.dealId]);
    expect(audit.rows[0]?.text).not.toMatch(/refresh-\d|access-\d/);
    expect(audit.rows[0]?.text).toContain('netsuite · PACT');
    expect(audit.rows[0]?.text).toContain('verified_source.connected');

    // The first pull ran through the live transport: level 4, restricted, every record named by its SuiteQL response.
    const evidence = await db.owner.query<{ n: number; lo: number; restricted: boolean }>(`SELECT count(*)::int AS n, min(trust_level) AS lo, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted FROM evidence_items WHERE connection_id = $1`, [sourceId]);
    expect(evidence.rows[0]).toMatchObject({ lo: 4, restricted: true });
    expect(Number(evidence.rows[0]?.n)).toBeGreaterThan(10);
    const version = await db.owner.query<{ connector_version: string }>(`SELECT connector_version FROM sync_runs WHERE connection_id = $1 LIMIT 1`, [sourceId]);
    expect(version.rows[0]?.connector_version).toBe('netsuite-live-1');
    const pulls = await db.owner.query<{ endpoint: string }>(`SELECT endpoint FROM provider_pulls WHERE connection_id = $1 ORDER BY endpoint LIMIT 1`, [sourceId]);
    expect(pulls.rows[0]?.endpoint).toMatch(/^\/services\/rest\/query\/v1\/suiteql\?limit=1000&offset=0#/);
  });

  it('a pull after the access token lapsed refreshes it and keeps the stored refresh token', async () => {
    clock = new Date(clock.getTime() + 2 * 3_600_000);
    const before = calls.length;
    const pulled = await call('seller', `/v1/deals/${a.dealId}/verified-sources/${sourceId}/pull`, {});
    expect(pulled.status, pulled.text).toBe(201);
    const refresh = calls.slice(before).find((c) => c.url === TOKEN_URL);
    expect(new URLSearchParams(refresh?.body ?? '').get('grant_type')).toBe('refresh_token');
    const stored = JSON.parse(store.values.get(`secretref:${a.organizationId}/${a.dealId}/verified-source/${sourceId}`) ?? '{}');
    expect(stored.accessToken).toBe(`access-${before + 1}`);
    expect(stored.refreshToken).toMatch(/^refresh-/);
  });

  it('after seven days NetSuite refuses the refresh: the pull fails as unauthorized and the seller connects again', async () => {
    clock = new Date(clock.getTime() + 2 * 3_600_000);
    refuseRefresh = true;
    try {
      const pulled = await call('seller', `/v1/deals/${a.dealId}/verified-sources/${sourceId}/pull`, {});
      expect(pulled.status).toBe(422);
      expect(pulled.body['code']).toBe('CONSENT_REQUIRED');
      const run = await db.owner.query<{ status: string }>(`SELECT status FROM sync_runs WHERE connection_id = $1 ORDER BY created_at DESC LIMIT 1`, [sourceId]);
      expect(run.rows[0]?.status).toBe('FAILED');
    } finally {
      refuseRefresh = false;
    }
  });

  it('revoking revokes the refresh token at NetSuite and destroys the credential', async () => {
    const ref = `secretref:${a.organizationId}/${a.dealId}/verified-source/${sourceId}`;
    const refreshToken = JSON.parse(store.values.get(ref) ?? '{}').refreshToken as string;
    const revoked = await call('seller', `/v1/deals/${a.dealId}/verified-sources/${sourceId}/revoke`, {});
    expect(revoked.status, revoked.text).toBe(201);
    expect(revoked.body['status']).toBe('REVOKED');
    const last = calls.at(-1)!;
    expect(last.url).toBe(REVOKE_URL);
    expect(Object.fromEntries(new URLSearchParams(last.body))).toEqual({ token: refreshToken });
    expect(store.values.has(ref)).toBe(false);
    const audit = await db.owner.query<{ target_id: string }>(`SELECT target_id FROM audit_events WHERE deal_id = $1 AND action = 'verified_source.revoked'`, [a.dealId]);
    expect(audit.rows[0]?.target_id).toBe(`${sourceId} · revoked at NetSuite: confirmed`);
    expect((await call('seller', `/v1/deals/${a.dealId}/verified-sources/${sourceId}/pull`, {})).body['code']).toBe('CONNECTION_REVOKED');
  });
});
