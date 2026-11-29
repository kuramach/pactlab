import { importPKCS8, SignJWT } from 'jose';
import type { ConnectionScope } from '../contract';
import type { SecretStore } from '../credentials';
import type { FetchLike } from '../http/cassette';
import { GitHubAdapterError, type RepositorySelection, type SelectedRepository } from './types';

export const GITHUB_API = 'https://api.github.com';
export const GITHUB_API_VERSION = '2026-03-10';

/** The credential reference every App-authenticated connection carries: Pactlab's own app key. */
export const GITHUB_APP_CREDENTIAL_REF = 'secretref:pactlab/github-app';

export function githubHeaders(token: string | null): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    'x-github-api-version': GITHUB_API_VERSION,
    'user-agent': 'pactlab',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

/** After a secondary limit with no `retry-after`, GitHub asks for at least a minute. */
const SECONDARY_LIMIT_WAIT_MS = 60_000;

/**
 * A rate-limited answer (403 or 429 with GitHub's limit headers) as an error
 * that says how long to wait: `retry-after` seconds, else until
 * `x-ratelimit-reset` (UTC epoch seconds), else a minute. Null otherwise.
 */
export function rateLimitError(response: Response, now: () => number = Date.now): GitHubAdapterError | null {
  if (response.status !== 403 && response.status !== 429) return null;
  const remaining = response.headers.get('x-ratelimit-remaining');
  const retryAfter = response.headers.get('retry-after');
  if (remaining !== '0' && retryAfter === null && response.status !== 429) return null;
  let waitMs = SECONDARY_LIMIT_WAIT_MS;
  if (retryAfter !== null && /^\d{1,6}$/.test(retryAfter)) waitMs = Number(retryAfter) * 1000;
  else {
    const reset = response.headers.get('x-ratelimit-reset');
    if (remaining === '0' && reset && /^\d{1,12}$/.test(reset)) waitMs = Math.max(1000, Number(reset) * 1000 - now());
  }
  return new GitHubAdapterError('RATE_LIMITED', 'GitHub rate limit reached; the sync resumes after the limit resets', waitMs);
}

/** Produces a short-lived token able to read one repository (null: an anonymous read). */
export interface GitHubAuth {
  readonly method: 'APP' | 'TOKEN' | 'ANONYMOUS';
  token(scope: ConnectionScope, repository: string): Promise<string | null>;
}

/**
 * No credential: public repositories only, at GitHub's anonymous rate limit
 * (T-082). A private repository answers 404 and fails validation clearly.
 */
export class AnonymousAuth implements GitHubAuth {
  readonly method = 'ANONYMOUS' as const;

  async token(): Promise<null> {
    return null;
  }
}

/** A seller's fine-grained token, read from the secret store on use. */
export class TokenAuth implements GitHubAuth {
  readonly method = 'TOKEN' as const;

  constructor(private readonly secrets: SecretStore) {}

  async token(scope: ConnectionScope): Promise<string> {
    if (!scope.credentialRef) throw new GitHubAdapterError('NO_CREDENTIAL', 'No credential configured');
    try {
      return await this.secrets.get(scope.credentialRef);
    } catch {
      throw new GitHubAdapterError('NO_CREDENTIAL', 'The stored token could not be read');
    }
  }
}

export interface GitHubAppSettings {
  readonly appId: string;
  /** PKCS#8 PEM. GitHub issues PKCS#1 keys; convert once with `openssl pkcs8 -topk8 -nocrypt`. */
  readonly privateKeyPem: string;
}

/**
 * Pactlab's GitHub App. Mints an RS256 JWT (iat 60 s in the past, exp 9 min
 * ahead), finds the installation for the repository and requests an
 * installation token narrowed to that repository with read-only
 * contents, metadata, pull requests and checks. Tokens are cached in memory until shortly before
 * GitHub's one-hour expiry and never stored.
 */
export class AppAuth implements GitHubAuth {
  readonly method = 'APP' as const;
  private readonly cache = new Map<string, { token: string; expiresAt: number }>();

  constructor(
    private readonly settings: GitHubAppSettings,
    private readonly fetchImpl: FetchLike,
    private readonly now: () => number = Date.now,
  ) {}

  private async jwt(): Promise<string> {
    const key = await importPKCS8(this.settings.privateKeyPem, 'RS256');
    const issuedAt = Math.floor(this.now() / 1000) - 60;
    return new SignJWT({})
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer(this.settings.appId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 9 * 60)
      .sign(key);
  }

  async token(_scope: ConnectionScope, repository: string): Promise<string> {
    const cached = this.cache.get(repository);
    if (cached && cached.expiresAt - 5 * 60_000 > this.now()) return cached.token;
    const jwt = await this.jwt();
    const installation = await this.fetchImpl(`${GITHUB_API}/repos/${repository}/installation`, { headers: githubHeaders(jwt) });
    if (installation.status === 404)
      throw new GitHubAdapterError('NOT_INSTALLED', 'The Pactlab GitHub App is not installed on this repository');
    if (!installation.ok) throw new GitHubAdapterError('NO_CREDENTIAL', 'GitHub refused the app credentials');
    const { id } = (await installation.json()) as { id?: number };
    if (typeof id !== 'number') throw new GitHubAdapterError('NO_CREDENTIAL', 'Unexpected installation response');
    const [, name = ''] = repository.split('/');
    const issued = await this.fetchImpl(`${GITHUB_API}/app/installations/${id}/access_tokens`, {
      method: 'POST',
      headers: { ...githubHeaders(jwt), 'content-type': 'application/json' },
      body: JSON.stringify({ repositories: [name], permissions: { contents: 'read', metadata: 'read', pull_requests: 'read', checks: 'read' } }),
    });
    if (!issued.ok) throw new GitHubAdapterError('PERMISSION_DENIED', 'The installation cannot read this repository');
    const body = (await issued.json()) as { token?: string; expires_at?: string };
    if (!body.token) throw new GitHubAdapterError('NO_CREDENTIAL', 'Unexpected token response');
    const expiresAt = body.expires_at ? Date.parse(body.expires_at) : this.now() + 60 * 60_000;
    this.cache.set(repository, { token: body.token, expiresAt });
    return body.token;
  }

  private async call(url: string, init: { method?: string; headers: Record<string, string>; body?: string }): Promise<Response> {
    let response: Response;
    try {
      // Never follow a redirect to another host.
      response = await this.fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new GitHubAdapterError('UNAVAILABLE', 'GitHub could not be reached');
    }
    const limited = rateLimitError(response, this.now);
    if (limited) throw limited;
    return response;
  }

  /**
   * The repositories the seller selected when installing the App on an
   * account (T-056): `GET /orgs/{org}/installation` (or the user's) with the
   * app JWT, an installation token with metadata only, then
   * `GET /installation/repositories`, 100 a page, at most `max`. Names and
   * flags only; never contents.
   */
  async installationRepositories(owner: string, max: number): Promise<RepositorySelection> {
    const jwt = await this.jwt();
    let installation = await this.call(`${GITHUB_API}/orgs/${owner}/installation`, { headers: githubHeaders(jwt) });
    if (installation.status === 404) installation = await this.call(`${GITHUB_API}/users/${owner}/installation`, { headers: githubHeaders(jwt) });
    if (installation.status === 404) throw new GitHubAdapterError('NOT_INSTALLED', 'The Pactlab GitHub App is not installed on this account');
    if (!installation.ok) throw new GitHubAdapterError('NO_CREDENTIAL', 'GitHub refused the app credentials');
    const found = (await installation.json()) as { id?: number; repository_selection?: string };
    if (typeof found.id !== 'number') throw new GitHubAdapterError('NO_CREDENTIAL', 'Unexpected installation response');
    const issued = await this.call(`${GITHUB_API}/app/installations/${found.id}/access_tokens`, {
      method: 'POST',
      headers: { ...githubHeaders(jwt), 'content-type': 'application/json' },
      body: JSON.stringify({ permissions: { metadata: 'read' } }),
    });
    if (!issued.ok) throw new GitHubAdapterError('PERMISSION_DENIED', 'The installation cannot list its repositories');
    const { token } = (await issued.json()) as { token?: string };
    if (!token) throw new GitHubAdapterError('NO_CREDENTIAL', 'Unexpected token response');
    const repositories: SelectedRepository[] = [];
    let truncated = false;
    for (let page = 1; ; page += 1) {
      const listed = await this.call(`${GITHUB_API}/installation/repositories?per_page=100&page=${page}`, { headers: githubHeaders(token) });
      if (!listed.ok) throw new GitHubAdapterError('PERMISSION_DENIED', 'The installation cannot list its repositories');
      const body = (await listed.json()) as { total_count?: number; repositories?: { full_name?: string; private?: boolean; archived?: boolean }[] };
      const items = body.repositories ?? [];
      for (const item of items) {
        if (!item.full_name || !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(item.full_name)) continue;
        if (repositories.length >= max) {
          truncated = true;
          break;
        }
        repositories.push({ repository: item.full_name, private: item.private === true, archived: item.archived === true });
      }
      const total = typeof body.total_count === 'number' ? body.total_count : Number.POSITIVE_INFINITY;
      if (truncated || items.length < 100 || page * 100 >= total) {
        if (!truncated && repositories.length >= max && total > max) truncated = true;
        break;
      }
    }
    return { owner, selection: found.repository_selection === 'selected' ? 'SELECTED' : 'ALL', repositories, truncated };
  }
}
