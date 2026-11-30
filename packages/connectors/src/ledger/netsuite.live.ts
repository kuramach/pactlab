import type { RawResponse } from './quickbooks';
import { NETSUITE_PAGE_SIZE, NETSUITE_MAX_PAGES, NETSUITE_QUERIES, NETSUITE_SUITEQL_PATH, NetSuiteError, netSuiteHostLabel, type NetSuiteQuery, type NetSuiteTransport } from './netsuite';

export const NETSUITE_LIVE_VERSION = 'netsuite-live-1';
const MAX_BODY_BYTES = 20 * 1024 * 1024;

export interface NetSuiteLiveOptions {
  /** The account id from the consent redirect's `company`. */
  readonly accountId: string;
  /** Resolves a short-lived access token from the credential store; never logged or returned. */
  readonly accessToken: () => Promise<string>;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

/**
 * Live NetSuite reads. NetSuite has no read-only scope, so the allowlist is enforced here: one path (SuiteQL
 * on the account's own `suitetalk.api.netsuite.com` host), one method (POST, which SuiteQL requires), and a
 * body that is always one of `NETSUITE_QUERIES` chosen by name, never text from input. No redirect is
 * followed, the token travels only in the header, and payloads are never logged.
 */
export class NetSuiteLiveTransport implements NetSuiteTransport {
  readonly version = NETSUITE_LIVE_VERSION;
  readonly accountId: string;
  private readonly host: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly options: NetSuiteLiveOptions) {
    this.host = `${netSuiteHostLabel(options.accountId)}.suitetalk.api.netsuite.com`;
    this.accountId = options.accountId;
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  async query(name: NetSuiteQuery, page: number): Promise<RawResponse> {
    if (!Object.hasOwn(NETSUITE_QUERIES, name)) throw new NetSuiteError('NOT_ALLOWED', 'Not an allowlisted NetSuite query');
    if (!Number.isInteger(page) || page < 1 || page > NETSUITE_MAX_PAGES) throw new NetSuiteError('NOT_ALLOWED', 'A page is an integer from 1 to 100');
    const q = NETSUITE_QUERIES[name];
    if (!/^SELECT /.test(q)) throw new NetSuiteError('NOT_ALLOWED', 'Only SELECT queries are sent');
    const url = new URL(`https://${this.host}${NETSUITE_SUITEQL_PATH}`);
    url.searchParams.set('limit', String(NETSUITE_PAGE_SIZE));
    // The offset is a multiple of the limit, as SuiteQL requires.
    url.searchParams.set('offset', String((page - 1) * NETSUITE_PAGE_SIZE));
    if (url.protocol !== 'https:' || url.host !== this.host || url.pathname !== NETSUITE_SUITEQL_PATH) throw new NetSuiteError('NOT_ALLOWED', 'Refused a request outside NetSuite SuiteQL');
    const token = await this.options.accessToken();
    const pulledAt = this.now().toISOString();
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: 'POST',
        redirect: 'manual',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', Prefer: 'transient', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ q }),
      });
    } catch {
      throw new NetSuiteError('UNAVAILABLE', 'NetSuite could not be reached');
    }
    if (response.status === 401 || response.status === 403) throw new NetSuiteError('UNAUTHORIZED', 'NetSuite refused the connection; the seller may need to connect again or grant the role');
    if (response.status === 429) throw new NetSuiteError('RATE_LIMITED', 'NetSuite asked Pactlab to slow down');
    if (response.status !== 200) throw new NetSuiteError('UNAVAILABLE', `NetSuite answered ${response.status}`);
    const body = await response.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) throw new NetSuiteError('MALFORMED', 'NetSuite response too large');
    // NetSuite documents no request-id header; the endpoint names the query, never the token.
    return { endpoint: `${url.pathname}${url.search}#${name}`, httpStatus: response.status, requestId: null, body, pulledAt };
  }
}
