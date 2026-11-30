import { PLAID_HOSTS, PLAID_PAGE_SIZE, PLAID_PRODUCTS, PlaidError, type PlaidEnvironment, type PlaidRawResponse, type PlaidTransport } from './plaid';

export const PLAID_LIVE_VERSION = 'plaid-live-1';
const MAX_BODY_BYTES = 20 * 1024 * 1024;
/** The only Plaid endpoints Pactlab calls; nothing else is ever requested. */
const ENDPOINTS = new Set(['/link/token/create', '/item/public_token/exchange', '/identity/get', '/transactions/get', '/item/remove']);

export interface PlaidClientConfig {
  readonly clientId: string;
  readonly secret: string;
  readonly environment: PlaidEnvironment;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

/** What Plaid's error body says, mapped to the adapter's own errors; the provider's words are never passed on. */
function plaidFailure(status: number, body: string): PlaidError {
  let code = '';
  let type = '';
  try {
    const parsed = JSON.parse(body) as { error_code?: unknown; error_type?: unknown };
    code = typeof parsed.error_code === 'string' ? parsed.error_code : '';
    type = typeof parsed.error_type === 'string' ? parsed.error_type : '';
  } catch {
    // handled: an unreadable error body is reported by its status alone, below.
  }
  if (status === 429 || type === 'RATE_LIMIT_EXCEEDED') return new PlaidError('RATE_LIMITED', 'Plaid asked Pactlab to slow down');
  if (code === 'ITEM_LOGIN_REQUIRED' || code === 'INVALID_ACCESS_TOKEN' || status === 401) return new PlaidError('UNAUTHORIZED', 'The bank connection needs the seller to sign in again');
  if (code === 'PRODUCT_NOT_READY') return new PlaidError('UNAVAILABLE', 'Plaid is still gathering the transactions; pull again in a few minutes');
  return new PlaidError('UNAVAILABLE', `Plaid answered ${status}`);
}

/**
 * Pactlab's Plaid client: JSON POSTs to the one host of the environment, over HTTPS, to an allowlist of
 * endpoints, with no redirect followed. Pactlab's client id and secret travel only in Plaid's headers; the
 * seller's access token only in the body. Neither is logged, returned or put in an endpoint.
 */
export class PlaidClient {
  readonly environment: PlaidEnvironment;
  private readonly host: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly config: PlaidClientConfig) {
    if (!/^[0-9A-Za-z]{8,64}$/.test(config.clientId) || !/^[0-9A-Za-z]{8,64}$/.test(config.secret)) throw new PlaidError('NOT_ALLOWED', 'Plaid credentials are letters and digits');
    this.environment = config.environment;
    this.host = PLAID_HOSTS[config.environment];
    this.fetcher = config.fetch ?? fetch;
    this.now = config.now ?? (() => new Date());
  }

  /** A Link token for the seller's own browser session: Transactions and Identity, never Auth. */
  async createLinkToken(input: { readonly clientUserId: string; readonly language: string; readonly days: number }): Promise<{ linkToken: string; expiration: string | null }> {
    const raw = await this.post('/link/token/create', {
      client_name: 'Pactlab',
      language: input.language,
      country_codes: ['US'],
      user: { client_user_id: input.clientUserId },
      products: [...PLAID_PRODUCTS],
      transactions: { days_requested: input.days },
    });
    const parsed = JSON.parse(raw.body) as { link_token?: unknown; expiration?: unknown };
    if (typeof parsed.link_token !== 'string' || !parsed.link_token) throw new PlaidError('MALFORMED', 'No link token in the response');
    return { linkToken: parsed.link_token, expiration: typeof parsed.expiration === 'string' ? parsed.expiration : null };
  }

  /** The seller finished Link: its public token becomes the Item's access token, kept only in the credential store. */
  async exchangePublicToken(publicToken: string): Promise<{ accessToken: string; itemId: string }> {
    const raw = await this.post('/item/public_token/exchange', { public_token: publicToken });
    const parsed = JSON.parse(raw.body) as { access_token?: unknown; item_id?: unknown };
    if (typeof parsed.access_token !== 'string' || typeof parsed.item_id !== 'string' || !parsed.access_token || !parsed.item_id) throw new PlaidError('MALFORMED', 'No access token in the response');
    return { accessToken: parsed.access_token, itemId: parsed.item_id };
  }

  /** Removes the Item at Plaid, so monthly Transactions billing stops. True when Plaid confirmed it. */
  async removeItem(accessToken: string): Promise<boolean> {
    try {
      await this.post('/item/remove', { access_token: accessToken });
      return true;
    } catch {
      return false;
    }
  }

  identity(accessToken: string): Promise<PlaidRawResponse> {
    return this.post('/identity/get', { access_token: accessToken });
  }

  transactions(accessToken: string, startDate: string, endDate: string, offset: number): Promise<PlaidRawResponse> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || !Number.isInteger(offset) || offset < 0) throw new PlaidError('NOT_ALLOWED', 'A transactions window is two dates and a non-negative offset');
    return this.post('/transactions/get', { access_token: accessToken, start_date: startDate, end_date: endDate, options: { count: PLAID_PAGE_SIZE, offset } });
  }

  private async post(endpoint: string, body: Record<string, unknown>): Promise<PlaidRawResponse> {
    if (!ENDPOINTS.has(endpoint)) throw new PlaidError('NOT_ALLOWED', 'Refused a Plaid endpoint outside the allowlist');
    const url = new URL(`https://${this.host}${endpoint}`);
    if (url.protocol !== 'https:' || url.host !== this.host) throw new PlaidError('NOT_ALLOWED', 'Refused a request outside the Plaid API');
    const pulledAt = this.now().toISOString();
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: 'POST',
        redirect: 'manual',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'PLAID-CLIENT-ID': this.config.clientId, 'PLAID-SECRET': this.config.secret },
        body: JSON.stringify(body),
      });
    } catch {
      throw new PlaidError('UNAVAILABLE', 'Plaid could not be reached');
    }
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) throw new PlaidError('MALFORMED', 'Plaid response too large');
    if (response.status !== 200) throw plaidFailure(response.status, text);
    let parsed: { request_id?: unknown };
    try {
      parsed = JSON.parse(text) as { request_id?: unknown };
    } catch {
      throw new PlaidError('MALFORMED', 'Plaid answered with something other than JSON');
    }
    const requestId = typeof parsed.request_id === 'string' ? parsed.request_id.slice(0, 120) : null;
    return { endpoint, httpStatus: response.status, requestId, body: text, pulledAt };
  }
}

/** Live reads of one Item through the seller's access token, resolved from the credential store at pull time. */
export class PlaidLiveTransport implements PlaidTransport {
  readonly version = PLAID_LIVE_VERSION;

  constructor(
    private readonly client: PlaidClient,
    readonly itemRef: string,
    private readonly accessToken: () => Promise<string>,
  ) {}

  async identity(): Promise<PlaidRawResponse> {
    return this.client.identity(await this.accessToken());
  }

  async transactions(startDate: string, endDate: string, offset: number): Promise<PlaidRawResponse> {
    return this.client.transactions(await this.accessToken(), startDate, endDate, offset);
  }
}

/** What the credential store holds for one bank connection. */
export interface PlaidCredential {
  readonly accessToken: string;
  readonly itemId: string;
}

export function parsePlaidCredential(text: string): PlaidCredential | null {
  try {
    const parsed = JSON.parse(text) as Partial<PlaidCredential>;
    return typeof parsed.accessToken === 'string' && typeof parsed.itemId === 'string' ? { accessToken: parsed.accessToken, itemId: parsed.itemId } : null;
  } catch {
    return null;
  }
}
