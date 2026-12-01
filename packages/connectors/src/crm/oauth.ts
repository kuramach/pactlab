import { createHash, randomBytes } from 'node:crypto';
import type { SecretStore } from '../credentials';
import { CrmError, CrmOAuthError, type CrmTokens } from './common';
import { HUBSPOT_SCOPES } from './hubspot';
import { SALESFORCE_SCOPES } from './salesforce';

/**
 * The seller's consent to a CRM (T-200g, ADR 0078 §2, §8), called by live consent in the API (T-200l: start,
 * the registered callback, configuration, revoke).
 *
 * Salesforce, from its OpenID discovery documents (`login.salesforce.com` and `test.salesforce.com`
 * `/.well-known/openid-configuration`, read 2026-11-30): `/services/oauth2/authorize`, `/services/oauth2/token`,
 * `/services/oauth2/revoke`, grants `authorization_code` and `refresh_token`, PKCE `S256`. The token response
 * carries `instance_url` and `id` (`…/id/<orgId>/<userId>`) and no stated lifetime; a refresh may or may not
 * return a new refresh token (jsforce). Client credentials in the form body, and what revoking a refresh token
 * does to its access tokens: still to confirm in a Salesforce sandbox (ADR 0078 §8); live stays off until then.
 *
 * HubSpot, from developers.hubspot.com (read 2026-11-30): consent at `https://app.hubspot.com/oauth/authorize`
 * with a space-separated `scope`; v1 `POST https://api.hubapi.com/oauth/v1/token` is deprecated on 16 February
 * 2027, so the replacements are used. **Confirmed (T-200l)** in HubSpot's 2026-03 OpenAPI reference
 * (`api-reference/2026-03/authentication/oauth-tokens/refresh-oauth-token` and `revoke-token`): server
 * `https://api.hubapi.com`; `POST /oauth/2026-03/token`, form body with `grant_type`, `code`, `redirect_uri`,
 * `refresh_token`, `client_id`, `client_secret`; the response's `access_token`, `refresh_token`, `expires_in`
 * (seconds), optional `hub_id`; `POST /oauth/2026-03/token/revoke` ("Deletes/Revokes provided Refresh Token"),
 * form body `token`, `token_type_hint`, `client_id`, `client_secret` (none marked required, so all are sent),
 * 200 with no body. (The guide's examples write `api.hubspot.com`; the spec's server is used.) What revoking does
 * to issued access tokens is not stated; they last `expires_in` (1800 s in the guide's example).
 */
export const SALESFORCE_LOGIN_HOSTS = { production: 'login.salesforce.com', sandbox: 'test.salesforce.com' } as const;
export type SalesforceEnvironment = keyof typeof SALESFORCE_LOGIN_HOSTS;
export const HUBSPOT_AUTHORIZE_URL = 'https://app.hubspot.com/oauth/authorize';
export const HUBSPOT_TOKEN_URL = 'https://api.hubapi.com/oauth/2026-03/token';
export const HUBSPOT_REVOKE_URL = 'https://api.hubapi.com/oauth/2026-03/token/revoke';

interface ClientConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

/** A PKCE pair for a Salesforce sign-in: the verifier stays server side; the challenge goes to Salesforce. A given verifier (43 to 128 URL-safe characters) is kept. */
export function salesforcePkce(verifier: string = randomBytes(48).toString('base64url')): { verifier: string; challenge: string } {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new CrmError('NOT_ALLOWED', 'A PKCE verifier is 43 to 128 URL-safe characters');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** The stored refresh token of a CRM connection, for revoking at the provider; null when nothing usable is stored. */
export async function storedCrmRefreshToken(secrets: SecretStore, credentialRef: string): Promise<string | null> {
  try {
    const stored = JSON.parse(await secrets.get(credentialRef)) as Partial<CrmTokens>;
    return typeof stored.refreshToken === 'string' && stored.refreshToken ? stored.refreshToken : null;
  } catch {
    return null;
  }
}

type TokenJson = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; instance_url?: unknown; id?: unknown; error?: unknown };

async function postForm(fetcher: typeof fetch, url: string, params: Record<string, string>): Promise<{ status: number; json: TokenJson }> {
  let response: Response;
  try {
    response = await fetcher(url, { method: 'POST', redirect: 'manual', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  } catch {
    throw new CrmOAuthError('UNAVAILABLE');
  }
  return { status: response.status, json: (await response.json().catch(() => ({}))) as TokenJson };
}

const refusedOrDown = (status: number, json: TokenJson) => new CrmOAuthError(status === 400 || status === 401 || json.error === 'invalid_grant' ? 'REVOKED' : 'UNAVAILABLE');

export class SalesforceOAuth {
  private readonly fetcher: typeof fetch;
  private readonly host: string;

  constructor(
    private readonly config: ClientConfig & { readonly environment: SalesforceEnvironment },
  ) {
    this.fetcher = config.fetch ?? fetch;
    this.host = SALESFORCE_LOGIN_HOSTS[config.environment];
  }

  get environment(): SalesforceEnvironment {
    return this.config.environment;
  }

  authorizeUrl(redirectUri: string, state: string, codeChallenge: string): string {
    const url = new URL(`https://${this.host}/services/oauth2/authorize`);
    url.search = new URLSearchParams({ response_type: 'code', client_id: this.config.clientId, redirect_uri: redirectUri, scope: SALESFORCE_SCOPES.join(' '), state, code_challenge: codeChallenge, code_challenge_method: 'S256' }).toString();
    return url.toString();
  }

  /** The tokens, the org's own host and the org id, which names the connection's account. */
  async exchangeCode(code: string, redirectUri: string, codeVerifier: string): Promise<{ tokens: CrmTokens; instanceUrl: string; orgId: string }> {
    const { status, json } = await postForm(this.fetcher, `https://${this.host}/services/oauth2/token`, { grant_type: 'authorization_code', code, client_id: this.config.clientId, client_secret: this.config.clientSecret, redirect_uri: redirectUri, code_verifier: codeVerifier });
    if (status !== 200) throw refusedOrDown(status, json);
    const orgId = typeof json.id === 'string' ? /\/id\/(00D[A-Za-z0-9]{12,15})\/[A-Za-z0-9]{15,18}$/.exec(json.id)?.[1] : undefined;
    if (typeof json.access_token !== 'string' || typeof json.refresh_token !== 'string' || typeof json.instance_url !== 'string' || !orgId) throw new CrmOAuthError('REVOKED');
    return { tokens: { accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: null }, instanceUrl: json.instance_url, orgId };
  }

  async refresh(refreshToken: string): Promise<CrmTokens> {
    const { status, json } = await postForm(this.fetcher, `https://${this.host}/services/oauth2/token`, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: this.config.clientId, client_secret: this.config.clientSecret });
    if (status !== 200) throw refusedOrDown(status, json);
    if (typeof json.access_token !== 'string') throw new CrmOAuthError('REVOKED');
    return { accessToken: json.access_token, refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : refreshToken, expiresAt: null };
  }

  /** True when Salesforce confirmed the revocation. */
  async revoke(refreshToken: string): Promise<boolean> {
    try {
      return (await postForm(this.fetcher, `https://${this.host}/services/oauth2/revoke`, { token: refreshToken })).status === 200;
    } catch {
      return false;
    }
  }
}

export class HubSpotOAuth {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly config: ClientConfig) {
    this.fetcher = config.fetch ?? fetch;
    this.now = config.now ?? Date.now;
  }

  authorizeUrl(redirectUri: string, state: string): string {
    if (!state) throw new CrmError('NOT_ALLOWED', 'A HubSpot sign-in needs a state');
    const url = new URL(HUBSPOT_AUTHORIZE_URL);
    url.search = new URLSearchParams({ client_id: this.config.clientId, scope: HUBSPOT_SCOPES.join(' '), redirect_uri: redirectUri, state }).toString();
    return url.toString();
  }

  exchangeCode(code: string, redirectUri: string): Promise<CrmTokens> {
    return this.token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
  }

  refresh(refreshToken: string): Promise<CrmTokens> {
    return this.token({ grant_type: 'refresh_token', refresh_token: refreshToken }, refreshToken);
  }

  /** True when HubSpot confirmed it. Issued access tokens are left to expire (HubSpot states nothing else). */
  async revoke(refreshToken: string): Promise<boolean> {
    try {
      return (await postForm(this.fetcher, HUBSPOT_REVOKE_URL, { token: refreshToken, token_type_hint: 'refresh_token', client_id: this.config.clientId, client_secret: this.config.clientSecret })).status === 200;
    } catch {
      return false;
    }
  }

  private async token(params: Record<string, string>, keep: string | null = null): Promise<CrmTokens> {
    const { status, json } = await postForm(this.fetcher, HUBSPOT_TOKEN_URL, { ...params, client_id: this.config.clientId, client_secret: this.config.clientSecret });
    if (status !== 200) throw refusedOrDown(status, json);
    const refreshToken = typeof json.refresh_token === 'string' ? json.refresh_token : keep;
    const expiresIn = typeof json.expires_in === 'number' ? json.expires_in : typeof json.expires_in === 'string' ? Number(json.expires_in) : Number.NaN;
    if (typeof json.access_token !== 'string' || !refreshToken || !Number.isFinite(expiresIn)) throw new CrmOAuthError('REVOKED');
    return { accessToken: json.access_token, refreshToken, expiresAt: this.now() + expiresIn * 1000 };
  }
}
