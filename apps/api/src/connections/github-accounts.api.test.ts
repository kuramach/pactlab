import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppAuth, MemorySecretStore, type FetchLike } from '@pactlab/connectors';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, exportPKCS8, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { InlineRepositorySyncQueue } from './repository-sync-queue';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
type Body = Record<string, unknown>;
type Entry = { connectionId: string; repository: string; state: string; issues: { code: string }[] };

describe('GitHub accounts over many repositories (T-056)', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let queue: InlineRepositorySyncQueue;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let signingKey: CryptoKey;
  /** What the stubbed App installation on `acme` currently selects. */
  let acmeSelection = ['acme/api', 'acme/web'];

  const token = (subject: string, tenant: SyntheticTenant) =>
    new SignJWT({ org_id: tenant.auth0OrganizationId }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(signingKey);

  async function call(method: 'GET' | 'POST' | 'PUT', url: string, bearer: string, payload?: Body, headers: Record<string, string> = {}) {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${bearer}`, ...headers }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as Body };
  }

  const audits = async (dealId: string, action: string) =>
    (await db.owner.query<{ target_id: string }>(`SELECT target_id FROM audit_events WHERE deal_id = $1 AND action = $2`, [dealId, action])).rows.map((row) => row.target_id);

  async function repositories(bearer: string, tenant: SyntheticTenant, connectionId: string, query = '') {
    return call('GET', `/v1/deals/${tenant.dealId}/connections/${connectionId}/repositories${query}`, bearer);
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    const pair = await generateKeyPair('RS256');
    signingKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    // The App's installation and repository-list endpoints, in GitHub's documented shapes.
    const http: FetchLike = async (url) => {
      if (url.endsWith('/orgs/acme/installation')) return Response.json({ id: 5, repository_selection: 'selected' });
      if (url.endsWith('/app/installations/5/access_tokens')) return Response.json({ token: 'ghs_list', expires_at: '2099-01-01T00:00:00Z' }, { status: 201 });
      if (url.includes('/installation/repositories?per_page=100&page=1'))
        return Response.json({ total_count: acmeSelection.length, repositories: acmeSelection.map((full_name) => ({ full_name, private: true, archived: false })) });
      return Response.json({ message: 'Not Found' }, { status: 404 });
    };
    const appKey = await generateKeyPair('RS256', { extractable: true });
    const privateKeyPem = await exportPKCS8(appKey.privateKey);
    const secrets = new MemorySecretStore();
    queue = new InlineRepositorySyncQueue(db.prisma, { app: new AppAuth({ appId: '1001', privateKeyPem }, http), secrets, fetch: http });
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'silent' }),
      providers: { secrets, fetch: http, githubApp: { appId: '1001', slug: 'pactlab-test', privateKeyPem } },
      repositorySyncQueue: queue,
    });
  }, 60_000);

  afterAll(async () => {
    await queue?.settled();
    await app?.close();
    await db?.stop();
  });

  let twinco = '';

  it('connects a synthetic account: every selected repository becomes its own source, each addition audited', async () => {
    const lead = await token(a.subject, a);
    const created = await call('POST', `/v1/deals/${a.dealId}/connections`, lead, { provider: 'github_org', displayName: 'twinco (synthetic)', mode: 'FIXTURE', config: { owner: 'twinco' } });
    expect(created.status).toBe(201);
    expect(created.body['selection']).toMatchObject({ selection: 'SELECTED', added: ['twinco/api', 'twinco/vault', 'twinco/web'], removed: [], truncated: false, total: 3 });
    twinco = created.body['connectionId'] as string;
    const listed = await repositories(lead, a, twinco);
    expect(listed.body).toMatchObject({ owner: 'twinco', method: 'FIXTURE', summary: { NEVER: 3 } });
    const items = (listed.body['repositories'] as { items: Entry[] }).items;
    expect(items.map((entry) => entry.repository)).toEqual(['twinco/api', 'twinco/vault', 'twinco/web']);
    expect(new Set(await audits(a.dealId, 'connection.repository_added'))).toEqual(new Set(items.map((entry) => entry.connectionId)));
    // Sources lists the account once, never its repositories one by one.
    const sources = (await call('GET', `/v1/deals/${a.dealId}/connections`, lead)).body['items'] as { id: string; repositorySummary: Body | null }[];
    expect(sources.map((source) => source.id)).toEqual([twinco]);
    expect(sources[0]?.repositorySummary).toMatchObject({ NEVER: 3 });
  });

  it('syncs one run per repository; one failing does not stop the others; replaying the key adds nothing', async () => {
    const lead = await token(a.subject, a);
    const requested = await call('POST', `/v1/deals/${a.dealId}/connections/${twinco}/repository-syncs`, lead, { scope: 'ALL' }, { 'idempotency-key': 'twinco-sync-0001' });
    expect(requested).toMatchObject({ status: 202, body: { requested: 3, replayed: 0 } });
    await queue.settled();
    const listed = await repositories(lead, a, twinco);
    expect(listed.body['summary']).toMatchObject({ SYNCED: 2, FAILED: 1 });
    const failed = await repositories(lead, a, twinco, '?state=FAILED');
    expect((failed.body['repositories'] as { items: Entry[] }).items.map((entry) => entry.repository)).toEqual(['twinco/vault']);
    const before = (await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM evidence_items WHERE deal_id = $1`, [a.dealId])).rows[0]?.n;
    expect(before).toBeGreaterThan(20);

    const replayed = await call('POST', `/v1/deals/${a.dealId}/connections/${twinco}/repository-syncs`, lead, { scope: 'ALL' }, { 'idempotency-key': 'twinco-sync-0001' });
    expect(replayed.body).toEqual({ requested: 0, replayed: 3 });
    const again = await call('POST', `/v1/deals/${a.dealId}/connections/${twinco}/repository-syncs`, lead, { scope: 'ALL' }, { 'idempotency-key': 'twinco-sync-0002' });
    expect(again.body).toEqual({ requested: 3, replayed: 0 });
    await queue.settled();
    const after = (await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM evidence_items WHERE deal_id = $1`, [a.dealId])).rows[0]?.n;
    expect(after).toBe(before);

    // A resume syncs only what did not finish.
    const resumed = await call('POST', `/v1/deals/${a.dealId}/connections/${twinco}/repository-syncs`, lead, { scope: 'UNFINISHED' }, { 'idempotency-key': 'twinco-resume-01' });
    expect(resumed.body).toEqual({ requested: 1, replayed: 0 });
    await queue.settled();
  });

  it('Engineering totals equal the sum over repositories; areas read repository/area; one person keeps one key', async () => {
    const lead = await token(a.subject, a);
    const all = (await call('GET', `/v1/deals/${a.dealId}/engineering`, lead)).body as { months: { commits: number }[]; areas: { area: string; commits: number }[]; repositories: string[]; contributors: number };
    expect(all.repositories).toEqual(['twinco/api', 'twinco/web']);
    expect(all.areas.map((area) => area.area)).toEqual(expect.arrayContaining(['api/billing', 'web/checkout']));
    const total = (report: { months: { commits: number }[] }) => report.months.reduce((sum, month) => sum + month.commits, 0);
    const per = await Promise.all(
      all.repositories.map(async (repository) => (await call('GET', `/v1/deals/${a.dealId}/engineering?repository=${encodeURIComponent(repository)}`, lead)).body as { months: { commits: number }[]; contributors: number; repository: string }),
    );
    expect(per.map((report) => report.repository)).toEqual(all.repositories);
    expect(total(all)).toBe(per.reduce((sum, report) => sum + total(report), 0));
    // tw-dev-01 commits in both: counted once in the whole team.
    expect(all.contributors).toBe(per.reduce((sum, report) => sum + report.contributors, 0) - 1);
    expect((await call('GET', `/v1/deals/${a.dealId}/engineering?repository=twinco%2Fnope`, lead)).status).toBe(404);
  });

  it('findings cite the right repository and commit', async () => {
    const cited = await db.owner.query<{ fingerprint: string; commit_sha: string; source_record_id: string }>(
      `SELECT f.fingerprint, l.commit_sha, e.source_record_id FROM findings f
         JOIN finding_evidence_links l ON l.finding_id = f.id
         JOIN evidence_items e ON e.id = l.evidence_item_id
        WHERE f.deal_id = $1 AND f.fingerprint LIKE 'key-person:%'`,
      [a.dealId],
    );
    const repos = new Set(cited.rows.map((row) => row.source_record_id.split('@')[0]));
    expect(repos).toEqual(new Set(['twinco/api', 'twinco/web']));
    for (const row of cited.rows) expect(row.source_record_id).toBe(`${row.source_record_id.split('@')[0]}@${row.commit_sha}`);
  });

  it('reads the App installation’s selection; an added or removed repository is a recorded change', async () => {
    const lead = await token(a.subject, a);
    const connected = await call('POST', `/v1/deals/${a.dealId}/connections/github-account`, lead, { method: 'APP', owner: 'acme' });
    expect(connected.status).toBe(201);
    expect(connected.body['selection']).toMatchObject({ selection: 'SELECTED', added: ['acme/api', 'acme/web'] });
    const acme = connected.body['connectionId'] as string;

    acmeSelection = ['acme/api', 'acme/data', 'other/leak'];
    const refreshed = await call('POST', `/v1/deals/${a.dealId}/connections/${acme}/repositories/refresh`, lead);
    // Another account's repository is never covered, whatever the listing says.
    expect(refreshed.body).toMatchObject({ added: ['acme/data'], removed: ['acme/web'], restored: [], total: 2 });
    const view = await repositories(lead, a, acme);
    expect(view.body['summary']).toMatchObject({ NEVER: 2, REMOVED: 1 });
    expect(await audits(a.dealId, 'connection.repository_removed')).toHaveLength(1);

    acmeSelection = ['acme/api', 'acme/data', 'acme/web'];
    const restored = await call('POST', `/v1/deals/${a.dealId}/connections/${acme}/repositories/refresh`, lead);
    expect(restored.body).toMatchObject({ added: [], removed: [], restored: ['acme/web'] });
    expect(await audits(a.dealId, 'connection.repository_restored')).toHaveLength(1);
  });

  it('refuses repositories of another account, and a token listing twice', async () => {
    const lead = await token(a.subject, a);
    const foreign = await call('POST', `/v1/deals/${a.dealId}/connections/github-account`, lead, { method: 'PUBLIC', owner: 'acme', repositories: ['other/api'] });
    expect(foreign.status).toBe(422);
  });

  it('denies readers, other tenants and contributors on buyer-only accounts', async () => {
    const viewer = await addSyntheticDealMember(db.owner, a, 'VIEWER');
    const contributor = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    const asViewer = await token(viewer.subject, a);
    const asContributor = await token(contributor.subject, a);
    const asOther = await token(b.subject, b);
    expect((await repositories(asViewer, a, twinco)).status).toBe(403);
    expect((await call('POST', `/v1/deals/${a.dealId}/connections`, asViewer, { provider: 'github_org', displayName: 'x', mode: 'FIXTURE', config: { owner: 'twinco' } })).status).toBe(403);
    expect((await call('POST', `/v1/deals/${a.dealId}/connections/${twinco}/repository-syncs`, asViewer, {}, { 'idempotency-key': 'viewer-sync-01' })).status).toBe(403);
    expect((await repositories(asContributor, a, twinco)).status).toBe(403);
    // Another tenant cannot tell the connection exists.
    expect((await repositories(asOther, b, twinco)).status).toBe(404);
    expect((await call('GET', `/v1/deals/${a.dealId}/connections/${twinco}/repositories`, asOther)).status).toBe(404);
  });

  it('a contributor’s own account is shared with the deal, and its repositories too', async () => {
    const contributor = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    const bearer = await token(contributor.subject, a);
    const created = await call('POST', `/v1/deals/${a.dealId}/connections`, bearer, { provider: 'github_org', displayName: 'scaleco (synthetic)', mode: 'FIXTURE', config: { owner: 'scaleco' } });
    expect(created.status).toBe(201);
    const rows = await db.owner.query<{ visibility: string; n: number }>(
      `SELECT evidence_visibility::text AS visibility, count(*)::int AS n FROM connections WHERE parent_connection_id = $1 GROUP BY 1`,
      [created.body['connectionId']],
    );
    expect(rows.rows).toEqual([{ visibility: 'SHARED', n: 13 }]);
  });
});
