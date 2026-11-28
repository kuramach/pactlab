import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { newId } from '@pactlab/domain';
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

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';

/** `GET /v1/me` against the real app, auth guard and RLS (in-process PostgreSQL, runtime role). */
describe('GET /v1/me', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let signingKey: CryptoKey;

  async function token(subject: string, claims: Record<string, unknown> = {}) {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setSubject(subject)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(signingKey);
  }

  async function put(url: string, payload: unknown, bearer?: string) {
    const response = await app.inject({ method: 'PUT', url, payload: payload as Record<string, unknown>, headers: bearer ? { authorization: `Bearer ${bearer}` } : {} });
    return { status: response.statusCode, body: response.json() as Record<string, unknown> };
  }

  async function get(url: string, bearer?: string) {
    const response = await app.inject({
      method: 'GET',
      url,
      headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
    });
    return { status: response.statusCode, body: response.json() as Record<string, unknown> };
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');

    const pair = await generateKeyPair('RS256');
    signingKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    const identityVerifier = new JwtIdentityVerifier({
      issuer: ISSUER,
      audience: AUDIENCE,
      keys: createLocalJWKSet({ keys: [jwk] }),
    });
    app = await createApp({ prisma: db.prisma, identityVerifier, logger: createLogger('api-test', { level: 'silent' }) });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('returns the caller and their organizations for an org-less token', async () => {
    const response = await get('/v1/me', await token(a.subject));
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: { id: a.userId, displayName: 'Alpha Lead', email: null, locale: null, platformOperator: false },
      // Auth0 sessions have no guest pacts yet (ADR 0014; Auth0 guests arrive with T-070).
      guestPacts: [],
      organizations: [
        {
          id: a.organizationId,
          name: 'Alpha Capital (synthetic)',
          slug: expect.any(String),
          auth0OrganizationId: a.auth0OrganizationId,
          authMethod: 'AUTH0',
          defaultLocale: null,
          role: 'ORG_ADMIN',
          permissions: ['AUDIT_READ', 'ORG_ADMIN'],
        },
      ],
    });
  });

  it('also serves org-scoped tokens, resolving by subject only', async () => {
    const response = await get('/v1/me', await token(a.subject, { org_id: a.auth0OrganizationId }));
    expect(response.status).toBe(200);
    expect((response.body['organizations'] as { id: string }[]).map((org) => org.id)).toEqual([a.organizationId]);
  });

  it('lists every active membership and omits suspended ones', async () => {
    const member = await addSyntheticDealMember(db.owner, b, 'ANALYST');
    await db.owner.query(
      `INSERT INTO organization_memberships (id, organization_id, user_id, role, status) VALUES ($1, $2, $3, 'MEMBER', 'SUSPENDED')`,
      [newId(), a.organizationId, member.userId],
    );
    const response = await get('/v1/me', await token(member.subject));
    expect(response.status).toBe(200);
    expect(response.body['organizations']).toEqual([
      expect.objectContaining({ id: b.organizationId, role: 'MEMBER', permissions: [] }),
    ]);

    await db.owner.query(`UPDATE organization_memberships SET status = 'ACTIVE' WHERE organization_id = $1 AND user_id = $2`, [
      a.organizationId,
      member.userId,
    ]);
    const both = await get('/v1/me', await token(member.subject));
    expect((both.body['organizations'] as { id: string }[]).map((org) => org.id).sort()).toEqual(
      [a.organizationId, b.organizationId].sort(),
    );
  });

  it('ignores client-supplied organization ids', async () => {
    const response = await get(`/v1/me?organizationId=${b.organizationId}`, await token(a.subject));
    expect(response.status).toBe(200);
    expect((response.body['organizations'] as { id: string }[]).map((org) => org.id)).toEqual([a.organizationId]);
  });

  it('rejects an unknown subject', async () => {
    const response = await get('/v1/me', await token('auth0|nobody'));
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('rejects requests without a token or with a malformed organization claim', async () => {
    expect((await get('/v1/me')).status).toBe(401);
    expect((await get('/v1/me', await token(a.subject, { org_id: 42 }))).status).toBe(401);
    expect((await get('/v1/me', await token(a.subject, { org_id: '' }))).status).toBe(401);
  });

  it('rejects an org-scoped token for an organization the caller does not belong to', async () => {
    expect((await get('/v1/me', await token(a.subject, { org_id: b.auth0OrganizationId }))).status).toBe(401);
  });

  it('keeps org-scoped routes closed to org-less tokens', async () => {
    const bearer = await token(a.subject);
    expect((await get('/v1/deals', bearer)).status).toBe(401);
    expect((await get(`/v1/deals/${a.dealId}`, bearer)).status).toBe(401);
    expect((await get('/v1/deals', await token(a.subject, { org_id: a.auth0OrganizationId }))).status).toBe(200);
  });

  it('tells the app when the caller is a platform operator (menu only; admin calls are checked again)', async () => {
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [a.userId]);
    expect(((await get('/v1/me', await token(a.subject))).body as { user: { platformOperator: boolean } }).user.platformOperator).toBe(true);
    await db.owner.query(`UPDATE users SET platform_operator = false WHERE id = $1`, [a.userId]);
  });

  describe('the reader’s language (T-172b)', () => {
    const scoped = (subject: string) => token(subject, { org_id: a.auth0OrganizationId });
    const audited = async (action: string, userId: string) =>
      Number((await db.owner.query<{ n: string }>(`SELECT count(*) AS n FROM audit_events WHERE action = $1 AND actor_user_id = $2`, [action, userId])).rows[0]?.n);
    type Me = { user: { locale: string | null }; organizations: { id: string; defaultLocale: string | null }[] };

    it('stores the person’s own language, returns it on every /v1/me, and clears it with null', async () => {
      const reader = await addSyntheticDealMember(db.owner, a, 'ANALYST');
      expect(await put('/v1/me/locale', { locale: 'de' }, await scoped(reader.subject))).toEqual({ status: 200, body: { locale: 'de' } });
      // Any token for the person (another device, an org-less one) sees it: it lives on the person, not the device.
      expect(((await get('/v1/me', await token(reader.subject))).body as Me).user.locale).toBe('de');
      // Another person's is untouched.
      expect(((await get('/v1/me', await token(a.subject))).body as Me).user.locale).toBeNull();
      expect(await put('/v1/me/locale', { locale: null }, await scoped(reader.subject))).toEqual({ status: 200, body: { locale: null } });
      expect(((await get('/v1/me', await token(reader.subject))).body as Me).user.locale).toBeNull();
      expect(await audited('user.locale_set', reader.userId)).toBe(2);
    });

    it('refuses an unknown language, extra fields, and a token with no organization', async () => {
      const bearer = await scoped(a.subject);
      expect((await put('/v1/me/locale', { locale: 'xx' }, bearer)).status).toBe(400);
      expect((await put('/v1/me/locale', { locale: 'de', userId: b.userId }, bearer)).status).toBe(400);
      expect((await put('/v1/me/locale', { locale: 'de' }, await token(a.subject))).status).toBe(401);
      expect((await put('/v1/me/locale', { locale: 'de' })).status).toBe(401);
    });

    it('lets owners and admins set the organization default, which members then read; members may not set it', async () => {
      const reader = await addSyntheticDealMember(db.owner, a, 'ANALYST');
      expect(await put('/v1/organization/locale', { locale: 'de' }, await scoped(reader.subject))).toMatchObject({ status: 403 });
      expect(await put('/v1/organization/locale', { locale: 'de' }, await scoped(a.subject))).toEqual({ status: 200, body: { defaultLocale: 'de' } });
      const seen = (await get('/v1/me', await token(reader.subject))).body as Me;
      expect(seen.organizations.find((org) => org.id === a.organizationId)?.defaultLocale).toBe('de');
      // Never another organization's.
      const other = (await get('/v1/me', await token(b.subject))).body as Me;
      expect(other.organizations.map((org) => org.defaultLocale)).toEqual([null]);
      expect(await audited('organization.locale_set', a.userId)).toBe(1);
      expect(await audited('organization.locale_set', reader.userId)).toBe(0);
      expect((await put('/v1/organization/locale', { locale: 'xx' }, await scoped(a.subject))).status).toBe(400);
      expect(await put('/v1/organization/locale', { locale: null }, await scoped(a.subject))).toEqual({ status: 200, body: { defaultLocale: null } });
    });
  });
});
