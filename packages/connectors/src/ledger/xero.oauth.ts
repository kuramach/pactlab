import type { SecretStore } from '../credentials';
import { XERO_API_HOST, XERO_SCOPES, XeroError } from './xero';

/**
 * The seller's consent to Xero (T-200e, ADR 0078 §2, §8): OAuth 2.0 authorization code with Pactlab's own
 * client id and secret. Xero's endpoints are read from its OpenID discovery document at run time, never
 * assumed. Read 2026-11-29 at `https://identity.xero.com/.well-known/openid-configuration`:
 * `authorization_endpoint` `https://login.xero.com/identity/connect/authorize`, `token_endpoint`
 * `https://identity.xero.com/connect/token`, `revocation_endpoint` `https://identity.xero.com/connect/revocation`,
 * `token_endpoint_auth_methods_supported` `client_secret_basic` (and `_post`). From Xero's own SDK
 * (github.com/XeroAPI/xero-node `XeroClient.ts`, README): the token call is a form POST with HTTP Basic
 * `client_id:client_secret`; access tokens last 1800 seconds; `revokeToken` revokes the refresh token through
 * the discovered revocation endpoint ("removes all their connections to your app"); `GET
 * https://api.xero.com/connections` lists the organisations a grant reaches (`id`, `tenantId`, `tenantType`,
 * `createdDateUtc`, `updatedDateUtc`; xero-python's recorded cassette).
 */
export const XERO_DISCOVERY_URL = 'https://identity.xero.com/.well-known/openid-configuration';
export const XERO_REVOKE_URL = 'https://identity.xero.com/connect/revocation';
export const XERO_CONNECTIONS_URL = `https://${XERO_API_HOST}/connections`;

/** Hosts an endpoint in the discovery document may name; anything else is refused (SSRF). */
const XERO_OAUTH_HOSTS = new Set(['login.xero.com', 'identity.xero.com']);

export interface XeroEndpoints {
  readonly authorization: string;
  readonly token: string;
  readonly revocation: string;
}

export interface XeroTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Epoch milliseconds. */
  readonly expiresAt: number;
}

/** One organisation a grant reaches. */
export interface XeroConnection {
  readonly connectionId: string;
  readonly tenantId: string;
  readonly tenantType: string;
}

/** The sign-in is gone (the seller connects again), or Xero could not be reached. */
export class XeroOAuthError extends Error {
  override readonly name = 'XeroOAuthError';
  constructor(readonly reason: 'REVOKED' | 'UNAVAILABLE') {
    super(`Xero sign-in: ${reason}`);
  }
}

export interface XeroOAuthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

function xeroUrl(value: unknown): string {
  if (typeof value !== 'string') throw new XeroOAuthError('UNAVAILABLE');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new XeroOAuthError('UNAVAILABLE');
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || !XERO_OAUTH_HOSTS.has(url.hostname)) throw new XeroOAuthError('UNAVAILABLE');
  return url.toString();
}

export class XeroOAuth {
  private endpoints: Promise<XeroEndpoints> | null = null;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly config: XeroOAuthConfig) {
    this.fetcher = config.fetch ?? fetch;
    this.now = config.now ?? Date.now;
  }

  /** Read once per process from Xero's discovery document; a failed read is retried next time. */
  discover(): Promise<XeroEndpoints> {
    this.endpoints ??= (async () => {
      let response: Response;
      try {
        response = await this.fetcher(XERO_DISCOVERY_URL, { method: 'GET', redirect: 'manual', headers: { accept: 'application/json' } });
      } catch {
        throw new XeroOAuthError('UNAVAILABLE');
      }
      if (response.status !== 200) throw new XeroOAuthError('UNAVAILABLE');
      const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      return {
        authorization: xeroUrl(json['authorization_endpoint']),
        token: xeroUrl(json['token_endpoint']),
        revocation: json['revocation_endpoint'] === undefined ? XERO_REVOKE_URL : xeroUrl(json['revocation_endpoint']),
      };
    })().catch((error: unknown) => {
      this.endpoints = null;
      throw error;
    });
    return this.endpoints;
  }

  /** Xero's consent screen for the read-only scopes and a refresh token. */
  async authorizeUrl(redirectUri: string, state: string): Promise<string> {
    const { authorization } = await this.discover();
    const url = new URL(authorization);
    url.search = new URLSearchParams({ response_type: 'code', client_id: this.config.clientId, redirect_uri: redirectUri, scope: XERO_SCOPES.join(' '), state }).toString();
    return url.toString();
  }

  exchangeCode(code: string, redirectUri: string): Promise<XeroTokens> {
    return this.token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
  }

  refresh(refreshToken: string): Promise<XeroTokens> {
    return this.token({ grant_type: 'refresh_token', refresh_token: refreshToken }, refreshToken);
  }

  /** The organisations this grant reaches; the seller's consent names one, and Pactlab reads only that one. */
  async connections(accessToken: string): Promise<XeroConnection[]> {
    let response: Response;
    try {
      response = await this.fetcher(XERO_CONNECTIONS_URL, { method: 'GET', redirect: 'manual', headers: { accept: 'application/json', authorization: `Bearer ${accessToken}` } });
    } catch {
      throw new XeroOAuthError('UNAVAILABLE');
    }
    if (response.status === 401 || response.status === 403) throw new XeroOAuthError('REVOKED');
    if (response.status !== 200) throw new XeroOAuthError('UNAVAILABLE');
    const json = (await response.json().catch(() => null)) as unknown;
    if (!Array.isArray(json)) throw new XeroOAuthError('UNAVAILABLE');
    return json.flatMap((row: Record<string, unknown>) =>
      typeof row['id'] === 'string' && typeof row['tenantId'] === 'string' ? [{ connectionId: row['id'], tenantId: row['tenantId'], tenantType: typeof row['tenantType'] === 'string' ? row['tenantType'] : '' }] : [],
    );
  }

  /** Revoke the grant at Xero (the refresh token revokes it). True when Xero confirmed it. */
  async revoke(refreshToken: string): Promise<boolean> {
    let endpoint: string;
    try {
      endpoint = (await this.discover()).revocation;
    } catch {
      endpoint = XERO_REVOKE_URL;
    }
    try {
      const response = await this.fetcher(endpoint, { method: 'POST', redirect: 'manual', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', authorization: this.basic() }, body: new URLSearchParams({ token: refreshToken }).toString() });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  private basic(): string {
    return `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64')}`;
  }

  private async token(params: Record<string, string>, keep: string | null = null): Promise<XeroTokens> {
    const { token } = await this.discover();
    let response: Response;
    try {
      response = await this.fetcher(token, { method: 'POST', redirect: 'manual', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', authorization: this.basic() }, body: new URLSearchParams(params).toString() });
    } catch {
      throw new XeroOAuthError('UNAVAILABLE');
    }
    const json = (await response.json().catch(() => ({}))) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; error?: unknown };
    if (response.status !== 200) throw new XeroOAuthError(response.status === 400 || response.status === 401 || json.error === 'invalid_grant' ? 'REVOKED' : 'UNAVAILABLE');
    const refreshToken = typeof json.refresh_token === 'string' ? json.refresh_token : keep;
    if (typeof json.access_token !== 'string' || !refreshToken || typeof json.expires_in !== 'number') throw new XeroOAuthError('REVOKED');
    return { accessToken: json.access_token, refreshToken, expiresAt: this.now() + json.expires_in * 1000 };
  }
}

const EARLY_MS = 60_000;

/**
 * A verified connection's access token at pull time: the stored one while it has a minute left, else a
 * refresh, stored back with Xero's replacement refresh token. A refused refresh is UNAUTHORIZED: the
 * seller connects again. Tokens are never logged or returned.
 */
export function xeroAccessToken(client: XeroOAuth, secrets: SecretStore, credentialRef: string, now: () => number = Date.now): () => Promise<string> {
  const load = async (): Promise<XeroTokens> => {
    try {
      return JSON.parse(await secrets.get(credentialRef)) as XeroTokens;
    } catch {
      throw new XeroError('UNAUTHORIZED', 'The Xero connection has no stored credential; the seller may need to connect again');
    }
  };
  let current: XeroTokens | null = null;
  return async () => {
    current ??= await load();
    if (current.expiresAt - now() > EARLY_MS) return current.accessToken;
    try {
      current = await client.refresh(current.refreshToken);
      await secrets.put(credentialRef, JSON.stringify(current));
      return current.accessToken;
    } catch (error) {
      if (error instanceof XeroOAuthError && error.reason === 'UNAVAILABLE') throw new XeroError('UNAVAILABLE', 'Xero could not be reached');
      throw new XeroError('UNAUTHORIZED', 'Xero refused the connection; the seller may need to connect again');
    }
  };
}

/** The token set a verified connection (or a pending organisation choice) holds, or null when it is gone or unreadable. */
export async function storedXeroTokens(secrets: SecretStore, credentialRef: string): Promise<XeroTokens | null> {
  try {
    const stored = JSON.parse(await secrets.get(credentialRef)) as Partial<XeroTokens>;
    return typeof stored.accessToken === 'string' && typeof stored.refreshToken === 'string' && stored.refreshToken && typeof stored.expiresAt === 'number'
      ? { accessToken: stored.accessToken, refreshToken: stored.refreshToken, expiresAt: stored.expiresAt }
      : null;
  } catch {
    return null;
  }
}
