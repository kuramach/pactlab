import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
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

/** T-087b: past `deals.live_until` a pact is read-only — every write refused with PACT_READ_ONLY, reads unchanged. */
describe('read-only after the live period', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);

  async function call(who: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: Body) {
    const response = await app.inject({ method, url: path, headers: { authorization: `Bearer ${tokens[who] ?? ''}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as Body };
  }
  const expire = (dealId: string) => db.owner.query(`UPDATE deals SET live_until = now() - interval '1 minute' WHERE id = $1`, [dealId]);
  const denials = async (dealId: string) =>
    ((await db.owner.query(`SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'deal.write_after_live_period' AND outcome = 'DENIED'`, [dealId])).rows[0] as { n: number }).n;

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'silent' }),
      documents: { objectStore: new InMemoryObjectStore(), malwareScanner: new SignatureMalwareScanner() },
    });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    tokens['analyst'] = await token((await addSyntheticDealMember(db.owner, a, 'ANALYST')).subject, a.auth0OrganizationId);
    tokens['outsider'] = await token(b.subject, b.auth0OrganizationId);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('a live pact takes writes and says it is not read-only', async () => {
    await db.owner.query(`UPDATE deals SET live_until = now() + interval '30 days' WHERE id = $1`, [a.dealId]);
    expect((await call('lead', 'GET', `/v1/deals/${a.dealId}`)).body).toMatchObject({ readOnly: false });
    expect((await call('lead', 'PATCH', `/v1/deals/${a.dealId}`, { targetName: 'Target (synthetic, renamed)' })).status).toBe(200);
  });

  it('past its live period: reads work, every write is refused with PACT_READ_ONLY and audited', async () => {
    await expire(a.dealId);
    const read = await call('lead', 'GET', `/v1/deals/${a.dealId}`);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ readOnly: true, targetName: 'Target (synthetic, renamed)' });
    expect(typeof read.body['liveUntil']).toBe('string');
    expect((await call('lead', 'GET', `/v1/deals/${a.dealId}/findings`)).status).toBe(200);

    const before = await denials(a.dealId);
    const renamed = await call('lead', 'PATCH', `/v1/deals/${a.dealId}`, { targetName: 'Not allowed (synthetic)' });
    expect(renamed.status).toBe(422);
    expect(renamed.body).toMatchObject({ code: 'PACT_READ_ONLY' });
    // A different route and another role: the same one check.
    const uploaded = await call('analyst', 'POST', `/v1/deals/${a.dealId}/documents`, { fileName: 'late.txt', contentType: 'text/plain', contentBase64: Buffer.from('late (synthetic)').toString('base64'), retentionClass: 'DEAL_TERM' });
    expect(uploaded.body).toMatchObject({ code: 'PACT_READ_ONLY' });
    expect(await denials(a.dealId)).toBe(before + 2);
    // Nothing changed.
    expect((await call('lead', 'GET', `/v1/deals/${a.dealId}`)).body['targetName']).toBe('Target (synthetic, renamed)');
  });

  it('another organization learns nothing: its write to the expired pact is 404, never PACT_READ_ONLY', async () => {
    const probe = await call('outsider', 'PATCH', `/v1/deals/${a.dealId}`, { targetName: 'Probe (synthetic)' });
    expect(probe.status).toBe(404);
    expect(probe.body['code']).not.toBe('PACT_READ_ONLY');
  });

  it('a pact without a live period never expires', async () => {
    await db.owner.query(`UPDATE deals SET live_until = NULL WHERE id = $1`, [b.dealId]);
    expect((await call('outsider', 'GET', `/v1/deals/${b.dealId}`)).body).toMatchObject({ readOnly: false, liveUntil: null });
    expect((await call('outsider', 'PATCH', `/v1/deals/${b.dealId}`, { targetName: 'Bravo target (synthetic)' })).status).toBe(200);
  });

  it('an expired pact can still be deleted', async () => {
    const name = (await call('lead', 'GET', `/v1/deals/${a.dealId}`)).body['name'] as string;
    expect((await call('analyst', 'DELETE', `/v1/deals/${a.dealId}`, { confirmName: name })).status).toBe(403);
    expect((await call('lead', 'DELETE', `/v1/deals/${a.dealId}`, { confirmName: name })).status).toBe(200);
  });
});
