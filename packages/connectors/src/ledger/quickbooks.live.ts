import {
  QUICKBOOKS_HOSTS,
  QUICKBOOKS_REVOKE_URL,
  QuickBooksError,
  pageQuery,
  type QuickBooksEntity,
  type QuickBooksTransport,
  type RawResponse,
} from './quickbooks';

export const QUICKBOOKS_LIVE_VERSION = 'quickbooks-live-1';
const MAX_BODY_BYTES = 20 * 1024 * 1024;

export interface QuickBooksLiveOptions {
  readonly realmId: string;
  readonly environment: keyof typeof QUICKBOOKS_HOSTS;
  /** Resolves a short-lived access token from the credential store; never logged or returned. */
  readonly accessToken: () => Promise<string>;
  /** The API minor version the deployment pins (Intuit appends one to every request). */
  readonly minorVersion: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

/**
 * Live QuickBooks Online reads. GET only, to the two allowlisted Intuit hosts, over HTTPS, with no
 * redirect followed and payloads never logged. A realm id or minor version that is not plain digits is
 * refused before any request, so input can never reshape the URL.
 */
export class QuickBooksLiveTransport implements QuickBooksTransport {
  readonly version = QUICKBOOKS_LIVE_VERSION;
  readonly realmId: string;
  private readonly host: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly options: QuickBooksLiveOptions) {
    if (!/^\d{1,30}$/.test(options.realmId)) throw new QuickBooksError('NOT_ALLOWED', 'A QuickBooks realm id is digits only');
    if (!/^\d{1,4}$/.test(options.minorVersion)) throw new QuickBooksError('NOT_ALLOWED', 'A QuickBooks minor version is digits only');
    this.realmId = options.realmId;
    this.host = QUICKBOOKS_HOSTS[options.environment];
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  companyInfo(): Promise<RawResponse> {
    return this.get(`/v3/company/${this.realmId}/companyinfo/${this.realmId}`, {});
  }

  query(entity: QuickBooksEntity, startPosition: number): Promise<RawResponse> {
    if (!Number.isInteger(startPosition) || startPosition < 1) throw new QuickBooksError('NOT_ALLOWED', 'Start position must be a positive integer');
    return this.get(`/v3/company/${this.realmId}/query`, { query: pageQuery(entity, startPosition) });
  }

  private async get(path: string, params: Record<string, string>): Promise<RawResponse> {
    const url = new URL(`https://${this.host}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set('minorversion', this.options.minorVersion);
    if (url.protocol !== 'https:' || url.host !== this.host) throw new QuickBooksError('NOT_ALLOWED', 'Refused a request outside the QuickBooks API');
    const token = await this.options.accessToken();
    const pulledAt = this.now().toISOString();
    let response: Response;
    try {
      response = await this.fetcher(url, { method: 'GET', redirect: 'manual', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
    } catch {
      throw new QuickBooksError('UNAVAILABLE', 'QuickBooks could not be reached');
    }
    if (response.status === 401 || response.status === 403) throw new QuickBooksError('UNAUTHORIZED', 'QuickBooks refused the connection; the seller may need to connect again');
    if (response.status === 429) throw new QuickBooksError('RATE_LIMITED', 'QuickBooks asked Pactlab to slow down');
    if (response.status !== 200) throw new QuickBooksError('UNAVAILABLE', `QuickBooks answered ${response.status}`);
    const body = await response.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) throw new QuickBooksError('MALFORMED', 'QuickBooks response too large');
    // The endpoint is recorded without the token, which travels only in the header.
    return { endpoint: `${url.pathname}${url.search}`, httpStatus: response.status, requestId: response.headers.get('intuit_tid'), body, pulledAt };
  }
}

/**
 * Revoke the seller's grant at Intuit. Basic auth with Pactlab's own client id and secret, the token
 * in the body (Intuit's OAuth 2.0 revocation endpoint from its OpenID discovery document).
 */
export async function revokeQuickBooksToken(input: { readonly clientId: string; readonly clientSecret: string; readonly token: string; readonly fetch?: typeof fetch }): Promise<boolean> {
  const fetcher = input.fetch ?? fetch;
  try {
    const response = await fetcher(QUICKBOOKS_REVOKE_URL, {
      method: 'POST',
      redirect: 'manual',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${input.clientId}:${input.clientSecret}`).toString('base64')}` },
      body: JSON.stringify({ token: input.token }),
    });
    return response.status === 200;
  } catch {
    return false;
  }
}
