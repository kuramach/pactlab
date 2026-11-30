import type { RawResponse } from './quickbooks';
import { XERO_API_BASE, XERO_API_HOST, XeroError, xeroPageParams, type XeroEntity, type XeroTransport } from './xero';

export const XERO_LIVE_VERSION = 'xero-live-1';
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface XeroLiveOptions {
  /** The organisation's tenant id, from Xero's `/connections` after consent. */
  readonly tenantId: string;
  /** Resolves a short-lived access token from the credential store; never logged or returned. */
  readonly accessToken: () => Promise<string>;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

/**
 * Live Xero reads. GET only, to `api.xero.com` over HTTPS, on a closed list of paths, with no redirect
 * followed and payloads never logged. A tenant or invoice id that is not a UUID is refused before any
 * request, so input can never reshape the URL.
 */
export class XeroLiveTransport implements XeroTransport {
  readonly version = XERO_LIVE_VERSION;
  readonly tenantId: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly options: XeroLiveOptions) {
    if (!UUID.test(options.tenantId)) throw new XeroError('NOT_ALLOWED', 'A Xero tenant id is a UUID');
    this.tenantId = options.tenantId;
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  organisation(): Promise<RawResponse> {
    return this.get('/Organisation', {});
  }

  page(entity: XeroEntity, page: number): Promise<RawResponse> {
    if (!Number.isInteger(page) || page < 1) throw new XeroError('NOT_ALLOWED', 'A page is a positive integer');
    return this.get(entity === 'Invoices' ? '/Invoices' : '/Payments', xeroPageParams(entity, page));
  }

  invoiceHistory(invoiceId: string): Promise<RawResponse> {
    if (!UUID.test(invoiceId)) throw new XeroError('NOT_ALLOWED', 'A Xero invoice id is a UUID');
    return this.get(`/Invoices/${invoiceId}/History`, {});
  }

  private async get(path: string, params: Record<string, string>): Promise<RawResponse> {
    const url = new URL(`https://${XERO_API_HOST}${XERO_API_BASE}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    if (url.protocol !== 'https:' || url.host !== XERO_API_HOST || !url.pathname.startsWith(`${XERO_API_BASE}/`)) throw new XeroError('NOT_ALLOWED', 'Refused a request outside the Xero API');
    const token = await this.options.accessToken();
    const pulledAt = this.now().toISOString();
    let response: Response;
    try {
      response = await this.fetcher(url, { method: 'GET', redirect: 'manual', headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'xero-tenant-id': this.tenantId } });
    } catch {
      throw new XeroError('UNAVAILABLE', 'Xero could not be reached');
    }
    if (response.status === 401 || response.status === 403) throw new XeroError('UNAUTHORIZED', 'Xero refused the connection; the seller may need to connect again');
    if (response.status === 429) throw new XeroError('RATE_LIMITED', 'Xero asked Pactlab to slow down');
    if (response.status !== 200) throw new XeroError('UNAVAILABLE', `Xero answered ${response.status}`);
    const body = await response.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) throw new XeroError('MALFORMED', 'Xero response too large');
    // The endpoint is recorded without the token or tenant header, which travel only in headers.
    return { endpoint: `${url.pathname}${url.search}`, httpStatus: response.status, requestId: response.headers.get('xero-correlation-id'), body, pulledAt };
  }
}
