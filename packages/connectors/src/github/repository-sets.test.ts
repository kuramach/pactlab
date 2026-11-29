import { newId } from '@pactlab/domain';
import { exportPKCS8, generateKeyPair } from 'jose';
import { describe, expect, it } from 'vitest';
import { ANONYMOUS_CREDENTIAL_REF } from '../contract';
import { MemorySecretStore } from '../credentials';
import type { FetchLike } from '../http/cassette';
import { contributorKey } from '../people';
import { AnonymousAuth, AppAuth, GITHUB_APP_CREDENTIAL_REF, rateLimitError, TokenAuth } from './auth';
import { CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE, createGitHubEvidenceSource } from './evidence';
import { GitHubFixtureAdapter } from './fixture.adapter';
import { fixtureRepositorySelection, GITHUB_FIXTURE_ORGANIZATIONS } from './fixture-organizations';
import { githubAuthResolver, readRepositorySelection, selectionChange } from './repository-sets';
import { githubOrganizationConfigSchema } from './types';

const scope = (credentialRef: string | null = null) => ({ organizationId: newId(), dealId: newId(), connectionId: newId(), credentialRef });

describe('GitHub account connections (T-056)', () => {
  it('accepts an account with repositories it owns, once each', () => {
    expect(githubOrganizationConfigSchema.safeParse({ owner: 'acme', repositories: ['acme/api', 'Acme/web'] }).success).toBe(true);
    expect(githubOrganizationConfigSchema.safeParse({ owner: 'acme', repositories: ['other/api'] }).success).toBe(false);
    expect(githubOrganizationConfigSchema.safeParse({ owner: 'acme', repositories: ['acme/api', 'ACME/API'] }).success).toBe(false);
    expect(githubOrganizationConfigSchema.safeParse({ owner: '../etc' }).success).toBe(false);
  });

  it('reads the selection: the fixture installation, or the repositories listed with a token', async () => {
    const fixture = await readRepositorySelection({ mode: 'FIXTURE', credentialRef: null, config: { owner: 'twinco' } }, { app: null });
    expect(fixture).toMatchObject({ owner: 'twinco', selection: 'SELECTED', truncated: false });
    expect(fixture.repositories.map((entry) => entry.repository)).toEqual(['twinco/api', 'twinco/vault', 'twinco/web']);
    const listed = await readRepositorySelection({ mode: 'LIVE', credentialRef: 'secretref:o/d/github/c', config: { owner: 'acme', repositories: ['acme/api'] } }, { app: null });
    expect(listed).toMatchObject({ selection: 'LISTED', repositories: [{ repository: 'acme/api' }] });
    await expect(readRepositorySelection({ mode: 'LIVE', credentialRef: GITHUB_APP_CREDENTIAL_REF, config: { owner: 'acme' } }, { app: null })).rejects.toMatchObject({ code: 'NO_CREDENTIAL' });
    await expect(readRepositorySelection({ mode: 'FIXTURE', credentialRef: null, config: { owner: 'nobody' } }, { app: null })).rejects.toMatchObject({ code: 'NOT_INSTALLED' });
  });

  it('caps a very large installation and says it was truncated', () => {
    const capped = fixtureRepositorySelection('fleetco', 50);
    expect(capped.repositories).toHaveLength(50);
    expect(capped.truncated).toBe(true);
    expect(GITHUB_FIXTURE_ORGANIZATIONS['fleetco']?.repositories.length).toBeGreaterThan(150);
  });

  it('names what changed when the selection is read again', () => {
    const change = selectionChange(
      [
        { repository: 'acme/api', active: true },
        { repository: 'acme/old', active: true },
        { repository: 'acme/back', active: false },
      ],
      { owner: 'acme', selection: 'SELECTED', truncated: false, repositories: ['ACME/api', 'acme/back', 'acme/new'].map((repository) => ({ repository, private: true, archived: false })) },
    );
    expect(change).toEqual({ added: ['acme/new'], restored: ['acme/back'], removed: ['acme/old'] });
  });

  it('resolves the credential from its reference', () => {
    const resolve = githubAuthResolver({ app: null, secrets: new MemorySecretStore() });
    expect(resolve(scope(ANONYMOUS_CREDENTIAL_REF))).toBeInstanceOf(AnonymousAuth);
    expect(resolve(scope('secretref:o/d/github/c'))).toBeInstanceOf(TokenAuth);
    expect(resolve(scope(GITHUB_APP_CREDENTIAL_REF))).toBeNull();
    expect(resolve(scope(null))).toBeNull();
  });

  it('lists an App installation’s repositories: organization, else user, paged, metadata-only token', async () => {
    const { privateKey } = await generateKeyPair('RS256', { extractable: true });
    const pem = await exportPKCS8(privateKey);
    const calls: { url: string; body?: string; redirect?: string }[] = [];
    const repo = (name: string) => ({ full_name: `acme/${name}`, private: true, archived: name === 'old' });
    // Stub following the documented shapes of the installation and repository-list endpoints.
    const stub: FetchLike = async (url, init) => {
      calls.push({ url, ...(init?.body ? { body: init.body } : {}), ...(init?.redirect ? { redirect: init.redirect } : {}) });
      if (url.endsWith('/orgs/acme/installation')) return Response.json({ message: 'Not Found' }, { status: 404 });
      if (url.endsWith('/users/acme/installation')) return Response.json({ id: 9, repository_selection: 'selected' });
      if (url.endsWith('/app/installations/9/access_tokens')) return Response.json({ token: 'ghs_list', expires_at: '2099-01-01T00:00:00Z' }, { status: 201 });
      if (url.includes('/installation/repositories?per_page=100&page=1'))
        return Response.json({ total_count: 102, repositories: Array.from({ length: 100 }, (_, i) => repo(`r${i}`)) });
      if (url.includes('/installation/repositories?per_page=100&page=2')) return Response.json({ total_count: 102, repositories: [repo('old'), { full_name: '../x' }] });
      return Response.json({}, { status: 500 });
    };
    const auth = new AppAuth({ appId: '1', privateKeyPem: pem }, stub);
    const selection = await auth.installationRepositories('acme', 1000);
    expect(selection).toMatchObject({ owner: 'acme', selection: 'SELECTED', truncated: false });
    expect(selection.repositories).toHaveLength(101);
    expect(selection.repositories.at(-1)).toEqual({ repository: 'acme/old', private: true, archived: true });
    expect(JSON.parse(calls.find((call) => call.url.endsWith('/access_tokens'))?.body ?? '{}')).toEqual({ permissions: { metadata: 'read' } });
    expect(calls.every((call) => call.redirect === 'manual')).toBe(true);
    const capped = await new AppAuth({ appId: '1', privateKeyPem: pem }, stub).installationRepositories('acme', 60);
    expect(capped.repositories).toHaveLength(60);
    expect(capped.truncated).toBe(true);
  });

  it('says how long to wait after a rate limit, never a retry storm', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    const reset = new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(now / 1000 + 600) } });
    expect(rateLimitError(reset, () => now)).toMatchObject({ code: 'RATE_LIMITED', retryAfterMs: 600_000 });
    expect(rateLimitError(new Response(null, { status: 429, headers: { 'retry-after': '30' } }))).toMatchObject({ retryAfterMs: 30_000 });
    expect(rateLimitError(new Response(null, { status: 429 }))).toMatchObject({ retryAfterMs: 60_000 });
    expect(rateLimitError(new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '12' } }))).toBeNull();
    expect(rateLimitError(new Response(null, { status: 404 }))).toBeNull();
  });

  it('reads every fixture repository on its own: one person keeps one key across repositories; a metadata-only one fails', async () => {
    const dealId = newId();
    const read = async (repository: string) => {
      const source = createGitHubEvidenceSource(new GitHubFixtureAdapter({ repository }), { ...scope(), dealId });
      return (await source.pull()).records.filter((record) => record.evidenceType === CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE);
    };
    const api = await read('twinco/api');
    const web = await read('twinco/web');
    const shared = contributorKey(dealId, 'tw-dev-01');
    expect(api.some((record) => record.canonical['contributorKey'] === shared && record.canonical['repository'] === 'twinco/api')).toBe(true);
    expect(web.some((record) => record.canonical['contributorKey'] === shared && record.canonical['repository'] === 'twinco/web')).toBe(true);
    await expect(read('twinco/vault')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    const infra = createGitHubEvidenceSource(new GitHubFixtureAdapter({ repository: 'scaleco/infra-config' }), { ...scope(), dealId });
    const pulled = await infra.pull();
    expect(pulled.issues.some((issue) => issue.code === 'PERMISSION_DENIED')).toBe(true);
  });
});
