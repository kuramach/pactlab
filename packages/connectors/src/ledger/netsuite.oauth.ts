import { createHash, randomBytes } from 'node:crypto';
import type { SecretStore } from '../credentials';
import { NETSUITE_SCOPE, NetSuiteError, netSuiteHostLabel } from './netsuite';

/**
 * The seller's consent to NetSuite (T-200f, ADR 0078 §2, §8): OAuth 2.0 authorization code grant with
 * Pactlab's integration record (a confidential client). Verified in Oracle's NetSuite help, read 2026-11-29:
 * - authorize: `GET https://<accountID>.app.netsuite.com/app/login/oauth2/authorize.nl` (or
 *   `system.netsuite.com` when the account is not known) with `response_type=code`, `client_id`,
 *   `redirect_uri`, `scope` (`restlets`, `rest_webservices`, `suite_analytics`, `mcp`), `state` (22 to 1024
 *   characters), and `code_challenge` with `S256` ("required … for new integrations" as of 2027.1); the
 *   redirect returns `state`, `code`, `role`, `entity` and `company` (the account id) (section_158081944642);
 * - token: `POST https://<accountID>.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/token`, form
 *   body, HTTP Basic `clientid:clientsecret`; "The access token is valid for 60 minutes", "The refresh token is
 *   valid for seven days"; a refresh returns a new access token only; an expired refresh token is
 *   `invalid_grant` and the seller consents again (section_158081952044, section_158082518856);
 * - revoke: `POST …/services/rest/auth/oauth2/v1/revoke`, Basic auth, body `token=<refresh token>`, "to revoke the
 *   valid refresh token and its associated access tokens" (section_161071224088).
 */
export const NETSUITE_SYSTEM_AUTHORIZE_URL = 'https://system.netsuite.com/app/login/oauth2/authorize.nl';
const TOKEN_PATH = '/services/rest/auth/oauth2/v1/token';
const REVOKE_PATH = '/services/rest/auth/oauth2/v1/revoke';

export interface NetSuiteTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Epoch milliseconds. */
  readonly expiresAt: number;
}

/** The sign-in is gone (the seller connects again), or NetSuite could not be reached. */
export class NetSuiteOAuthError extends Error {
  override readonly name = 'NetSuiteOAuthError';
  constructor(readonly reason: 'REVOKED' | 'UNAVAILABLE') {
    super(`NetSuite sign-in: ${reason}`);
  }
}

export interface NetSuiteOAuthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

/** A PKCE pair: the verifier stays server side; the challenge goes to NetSuite. A given verifier (43 to 128 URL-safe characters) is kept. */
export function netSuitePkce(verifier: string = randomBytes(48).toString('base64url')): { verifier: string; challenge: string } {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new NetSuiteError('NOT_ALLOWED', 'A PKCE verifier is 43 to 128 URL-safe characters');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export class NetSuiteOAuth {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly config: NetSuiteOAuthConfig) {
    this.fetcher = config.fetch ?? fetch;
    this.now = config.now ?? Date.now;
  }

  /** NetSuite's consent screen for REST web services, on the seller's account when known. */
  authorizeUrl(redirectUri: string, state: string, codeChallenge: string, accountId: string | null = null): string {
    if (state.length < 22 || state.length > 1024) throw new NetSuiteError('NOT_ALLOWED', 'NetSuite needs a state of 22 to 1024 characters');
    const url = new URL(accountId ? `https://${netSuiteHostLabel(accountId)}.app.netsuite.com/app/login/oauth2/authorize.nl` : NETSUITE_SYSTEM_AUTHORIZE_URL);
    url.search = new URLSearchParams({ response_type: 'code', client_id: this.config.clientId, redirect_uri: redirectUri, scope: NETSUITE_SCOPE, state, code_challenge: codeChallenge, code_challenge_method: 'S256' }).toString();
    return url.toString();
  }

  /** The account id comes from the redirect's `company`; it is validated before it names a host. */
  exchangeCode(accountId: string, code: string, redirectUri: string, codeVerifier: string): Promise<NetSuiteTokens> {
    return this.token(accountId, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: codeVerifier });
  }

  /** NetSuite returns no new refresh token to a confidential client; the stored one is kept until it expires. */
  refresh(accountId: string, refreshToken: string): Promise<NetSuiteTokens> {
    return this.token(accountId, { grant_type: 'refresh_token', refresh_token: refreshToken }, refreshToken);
  }

  /** Revoke the refresh token and its access tokens. True when NetSuite confirmed it. */
  async revoke(accountId: string, refreshToken: string): Promise<boolean> {
    try {
      const response = await this.fetcher(this.endpoint(accountId, REVOKE_PATH), { method: 'POST', redirect: 'manual', headers: this.headers(), body: new URLSearchParams({ token: refreshToken }).toString() });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  private endpoint(accountId: string, path: string): string {
    return `https://${netSuiteHostLabel(accountId)}.suitetalk.api.netsuite.com${path}`;
  }

  private headers() {
    return { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64')}` };
  }

  private async token(accountId: string, params: Record<string, string>, keep: string | null = null): Promise<NetSuiteTokens> {
    const endpoint = this.endpoint(accountId, TOKEN_PATH);
    let response: Response;
    try {
      response = await this.fetcher(endpoint, { method: 'POST', redirect: 'manual', headers: this.headers(), body: new URLSearchParams(params).toString() });
    } catch {
      throw new NetSuiteOAuthError('UNAVAILABLE');
    }
    const json = (await response.json().catch(() => ({}))) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; error?: unknown };
    if (response.status !== 200) throw new NetSuiteOAuthError(response.status === 400 || response.status === 401 || json.error === 'invalid_grant' ? 'REVOKED' : 'UNAVAILABLE');
    const refreshToken = typeof json.refresh_token === 'string' ? json.refresh_token : keep;
    const expiresIn = typeof json.expires_in === 'number' ? json.expires_in : typeof json.expires_in === 'string' ? Number(json.expires_in) : Number.NaN;
    if (typeof json.access_token !== 'string' || !refreshToken || !Number.isFinite(expiresIn)) throw new NetSuiteOAuthError('REVOKED');
    return { accessToken: json.access_token, refreshToken, expiresAt: this.now() + expiresIn * 1000 };
  }
}

const EARLY_MS = 60_000;

/**
 * A verified connection's access token at pull time: the stored one while it has a minute left, else a
 * refresh. NetSuite's refresh token lasts seven days, so a refused refresh is UNAUTHORIZED: the seller
 * connects again. Tokens are never logged or returned.
 */
export function netSuiteAccessToken(client: NetSuiteOAuth, secrets: SecretStore, credentialRef: string, accountId: string, now: () => number = Date.now): () => Promise<string> {
  const load = async (): Promise<NetSuiteTokens> => {
    try {
      return JSON.parse(await secrets.get(credentialRef)) as NetSuiteTokens;
    } catch {
      throw new NetSuiteError('UNAUTHORIZED', 'The NetSuite connection has no stored credential; the seller may need to connect again');
    }
  };
  let current: NetSuiteTokens | null = null;
  return async () => {
    current ??= await load();
    if (current.expiresAt - now() > EARLY_MS) return current.accessToken;
    try {
      current = await client.refresh(accountId, current.refreshToken);
      await secrets.put(credentialRef, JSON.stringify(current));
      return current.accessToken;
    } catch (error) {
      if (error instanceof NetSuiteOAuthError && error.reason === 'UNAVAILABLE') throw new NetSuiteError('UNAVAILABLE', 'NetSuite could not be reached');
      throw new NetSuiteError('UNAUTHORIZED', 'NetSuite refused the connection; the seller may need to connect again');
    }
  };
}

/** The stored refresh token, for revoking at NetSuite; null when nothing usable is stored. */
export async function storedNetSuiteRefreshToken(secrets: SecretStore, credentialRef: string): Promise<string | null> {
  try {
    const stored = JSON.parse(await secrets.get(credentialRef)) as Partial<NetSuiteTokens>;
    return typeof stored.refreshToken === 'string' && stored.refreshToken ? stored.refreshToken : null;
  } catch {
    return null;
  }
}
