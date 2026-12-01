import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { RECORDED_BUILDIUM_KEY, recordedBuildiumFetch, type SecretStore } from '@pactlab/connectors';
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
 * T-201b acceptance: a seller connects its own Buildium account with a read-only API key. The key is checked at
 * once ("Connected to <account>, N properties"); a wrong key is refused plainly and nothing is stored. Pactlab
 * pulls server-side at level 4 with provenance (hash only, never the body), the key lives only in the credential
 * store, "Pull again" adds nothing new, and revoking deletes the key and labels the data.
 */
describe('verified sources: live Buildium (T-201b)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const store = new MemoryStore();
  let sourceId = '';

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, url: string, payload?: Body) {
    const response = await app.inject({ method: payload ? 'POST' : 'GET', url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }
  const path = () => `/v1/deals/${a.dealId}/verified-sources`;

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Bdlive');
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
        now: () => new Date('2026-11-29T12:00:00Z'),
        buildium: { secrets: store, fetch: recordedBuildiumFetch(), sleep: async () => undefined },
      },
    });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    const seller = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    tokens['seller'] = await token(seller.subject, a.auth0OrganizationId);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('only live Buildium is on here, and only the seller connects', async () => {
    const listed = await call('seller', path());
    expect(listed.body).toMatchObject({ buildiumLive: true, liveConsent: false });
    expect((await call('lead', `${path()}/buildium`, { mode: 'LIVE', ...RECORDED_BUILDIUM_KEY })).status).toBe(403);
  });

  it('a wrong key is refused in plain words and nothing is stored', async () => {
    const refused = await call('seller', `${path()}/buildium`, { mode: 'LIVE', clientId: 'wrong-client', clientSecret: 'wrong-secret' });
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ code: 'BUILDIUM_KEY_REFUSED' });
    expect(store.values.size).toBe(0);
    expect((await call('seller', `${path()}/buildium`, { mode: 'LIVE', clientId: 'has space', clientSecret: 'x' })).status).toBe(400);
  });

  it('connects with a real-shaped key: checked at once, kept only in the store, pulled at level 4 with hashes only', async () => {
    const connected = await call('seller', `${path()}/buildium`, { mode: 'LIVE', ...RECORDED_BUILDIUM_KEY });
    expect(connected.status, connected.text).toBe(201);
    expect(connected.body).toMatchObject({ mode: 'LIVE', trustLevel: 4, accountRef: '500100', checked: { accountName: 'Larkspur Property Management (synthetic)', properties: 1 } });
    expect(connected.body['displayName']).toContain('Larkspur Property Management (synthetic)');
    sourceId = connected.body['id'] as string;
    const row = await db.owner.query<{ credential_ref: string }>(`SELECT credential_ref FROM connections WHERE id = $1`, [sourceId]);
    expect(JSON.parse(store.values.get(row.rows[0]!.credential_ref) ?? '{}')).toEqual(RECORDED_BUILDIUM_KEY);
    // The secret is nowhere else: not the API, not the database in plain text, not the audit trail.
    expect(connected.text).not.toContain(RECORDED_BUILDIUM_KEY.clientSecret);
    expect((await call('seller', path())).text).not.toContain(RECORDED_BUILDIUM_KEY.clientSecret);
    const dump = await db.owner.query<{ text: string }>(
      `SELECT coalesce((SELECT string_agg(c::text, '|') FROM connections c WHERE c.deal_id = $1), '') || coalesce((SELECT string_agg(e::text, '|') FROM evidence_items e WHERE e.deal_id = $1), '') || coalesce((SELECT string_agg(p::text, '|') FROM provider_pulls p WHERE p.deal_id = $1), '') || coalesce((SELECT string_agg(x::text, '|') FROM audit_events x WHERE x.deal_id = $1), '') AS text`,
      [a.dealId],
    );
    expect(dump.rows[0]?.text).not.toContain(RECORDED_BUILDIUM_KEY.clientSecret);
    expect(dump.rows[0]?.text).not.toContain('example.invalid');
    const evidence = await db.owner.query<{ type: string; n: number; lo: number; restricted: boolean }>(
      `SELECT evidence_type AS type, count(*)::int AS n, min(trust_level) AS lo, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted FROM evidence_items WHERE connection_id = $1 GROUP BY evidence_type ORDER BY evidence_type`,
      [sourceId],
    );
    expect(Object.fromEntries(evidence.rows.map((r) => [r.type, r.n]))).toMatchObject({ 'multifamily.unit': 24, 'pm.lease': 21, 'pm.property': 1, 'multifamily.t12_month': 2, 'pm.bank_deposit': 3, 'multifamily.delinquency': 1 });
    expect(evidence.rows.every((r) => r.lo === 4 && r.restricted)).toBe(true);
    const listed = await call('seller', path());
    const view = (listed.body['items'] as { id: string; provenance: { bodyRetained: boolean; sha256: string; endpoint: string }[] }[]).find((s) => s.id === sourceId)!;
    expect(view.provenance.length).toBeGreaterThan(0);
    expect(view.provenance.every((p) => !p.bodyRetained && /^[0-9a-f]{64}$/.test(p.sha256) && p.endpoint.startsWith('/v1/'))).toBe(true);
  });

  it('pull again adds nothing new when nothing changed', async () => {
    const count = async () => (await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM evidence_items WHERE connection_id = $1`, [sourceId])).rows[0]!.n;
    const before = await count();
    const again = await call('seller', `${path()}/${sourceId}/pull`, {});
    expect(again.status, again.text).toBeLessThan(300);
    expect(await count()).toBe(before);
  });

  it('revoking deletes the stored key and labels the pulled data', async () => {
    const revoked = await call('seller', `${path()}/${sourceId}/revoke`, {});
    expect(revoked.status, revoked.text).toBeLessThan(300);
    expect(store.values.size).toBe(0);
    expect(revoked.body).toMatchObject({ status: 'REVOKED' });
    expect(String(revoked.body['revokedLabel'])).toMatch(/revoked/i);
    expect((await call('seller', `${path()}/${sourceId}/pull`, {})).body['code']).toBe('CONNECTION_REVOKED');
  });
});
