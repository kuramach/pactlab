import type { SecretStore } from '../credentials';
import { QUICKBOOKS_REVOKE_URL, QUICKBOOKS_SCOPE, QuickBooksError, type QUICKBOOKS_HOSTS } from './quickbooks';

/**
 * The seller's consent to QuickBooks Online (T-200b, ADR 0078 §2): OAuth 2.0 authorization code, with
 * Pactlab's own client id and secret. Intuit's endpoints are read from its OpenID discovery document at
 * run time, never assumed. Read 2026-11-29:
 * - `https://developer.api.intuit.com/.well-known/openid_configuration` (production) and
 *   `…/openid_sandbox_configuration` (sandbox) both give `authorization_endpoint`
 *   `https://appcenter.intuit.com/connect/oauth2`, `token_endpoint`
 *   `https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer`, `revocation_endpoint`
 *   `https://developer.api.intuit.com/v2/oauth2/tokens/revoke`, `token_endpoint_auth_methods_supported`
 *   `client_secret_basic` (and `_post`);
 * - Intuit's own sample (github.com/IntuitDeveloper/OAuth2-Java): the redirect carries `code`, `state`
 *   and `realmId`; the token call is a form POST with HTTP Basic `client_id:client_secret`
 *   (`grant_type=authorization_code&code&redirect_uri`, refresh `grant_type=refresh_token&refresh_token`);
 *   the response has `access_token`, `refresh_token`, `expires_in`, `x_refresh_token_expires_in`.
 * Intuit may rotate the refresh token on a refresh; the newest one is always kept.
 */
export const INTUIT_DISCOVERY_URLS = {
  production: 'https://developer.api.intuit.com/.well-known/openid_configuration',
  sandbox: 'https://developer.api.intuit.com/.well-known/openid_sandbox_configuration',
} as const satisfies Record<keyof typeof QUICKBOOKS_HOSTS, string>;

/** Hosts an endpoint in the discovery document may name; anything else is refused (SSRF). */
const INTUIT_OAUTH_HOSTS = new Set(['appcenter.intuit.com', 'oauth.platform.intuit.com', 'developer.api.intuit.com']);

export interface IntuitEndpoints {
  readonly authorization: string;
  readonly token: string;
  readonly revocation: string;
}

export interface QuickBooksTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Epoch milliseconds. */
  readonly expiresAt: number;
  /** Epoch milliseconds when the refresh token itself lapses, when Intuit says. */
  readonly refreshExpiresAt: number | null;
}

/** The sign-in is gone (the seller connects again), or Intuit could not be reached. */
export class QuickBooksOAuthError extends Error {
  override readonly name = 'QuickBooksOAuthError';
  constructor(readonly reason: 'REVOKED' | 'UNAVAILABLE') {
    super(`QuickBooks sign-in: ${reason}`);
  }
}

export interface QuickBooksOAuthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly environment: keyof typeof QUICKBOOKS_HOSTS;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

function intuitUrl(value: unknown): string {
  if (typeof value !== 'string') throw new QuickBooksOAuthError('UNAVAILABLE');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new QuickBooksOAuthError('UNAVAILABLE');
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || !INTUIT_OAUTH_HOSTS.has(url.hostname)) throw new QuickBooksOAuthError('UNAVAILABLE');
  return url.toString();
}

export class QuickBooksOAuth {
  readonly environment: keyof typeof QUICKBOOKS_HOSTS;
  private endpoints: Promise<IntuitEndpoints> | null = null;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly config: QuickBooksOAuthConfig) {
    this.environment = config.environment;
    this.fetcher = config.fetch ?? fetch;
    this.now = config.now ?? Date.now;
  }

  /** Read once per process from Intuit's discovery document; a failed read is retried next time. */
  discover(): Promise<IntuitEndpoints> {
    this.endpoints ??= (async () => {
      let response: Response;
      try {
        response = await this.fetcher(INTUIT_DISCOVERY_URLS[this.environment], { method: 'GET', redirect: 'manual', headers: { accept: 'application/json' } });
      } catch {
        throw new QuickBooksOAuthError('UNAVAILABLE');
      }
      if (response.status !== 200) throw new QuickBooksOAuthError('UNAVAILABLE');
      const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      return {
        authorization: intuitUrl(json['authorization_endpoint']),
        token: intuitUrl(json['token_endpoint']),
        revocation: json['revocation_endpoint'] === undefined ? QUICKBOOKS_REVOKE_URL : intuitUrl(json['revocation_endpoint']),
      };
    })().catch((error: unknown) => {
      this.endpoints = null;
      throw error;
    });
    return this.endpoints;
  }

  /** Intuit's consent screen for the accounting scope (the only one it offers; ADR 0078 §8). */
  async authorizeUrl(redirectUri: string, state: string): Promise<string> {
    const { authorization } = await this.discover();
    const url = new URL(authorization);
    url.search = new URLSearchParams({ client_id: this.config.clientId, response_type: 'code', scope: QUICKBOOKS_SCOPE, redirect_uri: redirectUri, state }).toString();
    return url.toString();
  }

  exchangeCode(code: string, redirectUri: string): Promise<QuickBooksTokens> {
    return this.token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
  }

  refresh(refreshToken: string): Promise<QuickBooksTokens> {
    return this.token({ grant_type: 'refresh_token', refresh_token: refreshToken }, refreshToken);
  }

  /** Revoke the grant at Intuit (the refresh token revokes it). True when Intuit confirmed it. */
  async revoke(token: string): Promise<boolean> {
    let endpoint: string;
    try {
      endpoint = (await this.discover()).revocation;
    } catch {
      endpoint = QUICKBOOKS_REVOKE_URL;
    }
    try {
      const response = await this.fetcher(endpoint, { method: 'POST', redirect: 'manual', headers: { accept: 'application/json', 'content-type': 'application/json', authorization: this.basic() }, body: JSON.stringify({ token }) });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  private basic(): string {
    return `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64')}`;
  }

  private async token(params: Record<string, string>, keep: string | null = null): Promise<QuickBooksTokens> {
    const { token } = await this.discover();
    let response: Response;
    try {
      response = await this.fetcher(token, { method: 'POST', redirect: 'manual', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', authorization: this.basic() }, body: new URLSearchParams(params).toString() });
    } catch {
      throw new QuickBooksOAuthError('UNAVAILABLE');
    }
    const json = (await response.json().catch(() => ({}))) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; x_refresh_token_expires_in?: unknown; error?: unknown };
    if (response.status !== 200) throw new QuickBooksOAuthError(response.status === 400 || response.status === 401 || json.error === 'invalid_grant' ? 'REVOKED' : 'UNAVAILABLE');
    const refreshToken = typeof json.refresh_token === 'string' ? json.refresh_token : keep;
    if (typeof json.access_token !== 'string' || !refreshToken || typeof json.expires_in !== 'number') throw new QuickBooksOAuthError('REVOKED');
    const now = this.now();
    return {
      accessToken: json.access_token,
      refreshToken,
      expiresAt: now + json.expires_in * 1000,
      refreshExpiresAt: typeof json.x_refresh_token_expires_in === 'number' ? now + json.x_refresh_token_expires_in * 1000 : null,
    };
  }
}

const EARLY_MS = 60_000;

/**
 * A verified connection's access token at pull time: the stored one while it has a minute left, else a
 * refresh, stored back with Intuit's replacement refresh token. A refused refresh is UNAUTHORIZED: the
 * seller connects again. Tokens are never logged or returned.
 */
export function quickBooksAccessToken(client: QuickBooksOAuth, secrets: SecretStore, credentialRef: string, now: () => number = Date.now): () => Promise<string> {
  const load = async (): Promise<QuickBooksTokens> => {
    try {
      return JSON.parse(await secrets.get(credentialRef)) as QuickBooksTokens;
    } catch {
      throw new QuickBooksError('UNAUTHORIZED', 'The QuickBooks connection has no stored credential; the seller may need to connect again');
    }
  };
  let current: QuickBooksTokens | null = null;
  return async () => {
    current ??= await load();
    if (current.expiresAt - now() > EARLY_MS) return current.accessToken;
    try {
      current = await client.refresh(current.refreshToken);
      await secrets.put(credentialRef, JSON.stringify(current));
      return current.accessToken;
    } catch (error) {
      if (error instanceof QuickBooksOAuthError && error.reason === 'UNAVAILABLE') throw new QuickBooksError('UNAVAILABLE', 'QuickBooks could not be reached');
      throw new QuickBooksError('UNAUTHORIZED', 'QuickBooks refused the connection; the seller may need to connect again');
    }
  };
}

/** The stored grant's refresh token, for revocation; null when nothing usable is stored. */
export async function storedQuickBooksRefreshToken(secrets: SecretStore, credentialRef: string): Promise<string | null> {
  try {
    const stored = JSON.parse(await secrets.get(credentialRef)) as Partial<QuickBooksTokens>;
    return typeof stored.refreshToken === 'string' && stored.refreshToken ? stored.refreshToken : null;
  } catch {
    return null;
  }
}
