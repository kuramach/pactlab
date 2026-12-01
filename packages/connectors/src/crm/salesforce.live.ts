import type { RawResponse } from '../ledger/quickbooks';
import { CrmError, MAX_BODY_BYTES, refusalOf } from './common';
import { SALESFORCE_API_VERSION, SALESFORCE_OPPORTUNITY_QUERY, type SalesforceTransport } from './salesforce';

export const SALESFORCE_LIVE_VERSION = 'salesforce-live-1';
/** An org id is 15 or 18 characters, starting `00D`. */
const ORG_ID = /^00D[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/;
/** An instance is a Salesforce host: `<name>.my.salesforce.com`, its sandbox forms, or a classic `na1.salesforce.com`. */
const INSTANCE_HOST = /^[a-z0-9][a-z0-9-]{0,62}(\.[a-z0-9][a-z0-9-]{0,62}){0,3}\.salesforce\.com$/;
const QUERY_PATH = `/services/data/${SALESFORCE_API_VERSION}/query`;
const NEXT_PATH = new RegExp(`^/services/data/${SALESFORCE_API_VERSION.replace('.', '\\.')}/query/[A-Za-z0-9-]{1,60}$`);

export interface SalesforceLiveOptions {
  /** The org id, from the token's identity URL after consent. */
  readonly orgId: string;
  /** The org's `instance_url` from the token response, e.g. `https://example.my.salesforce.com`. */
  readonly instanceUrl: string;
  /** Resolves a short-lived access token from the credential store; never logged or returned. */
  readonly accessToken: () => Promise<string>;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

/**
 * Live Salesforce reads. GET only, to the org's own Salesforce host over HTTPS, the query resource only,
 * with one constant query, then only the `nextRecordsUrl` locators Salesforce gave back. No redirect is
 * followed and payloads are never logged.
 */
export class SalesforceLiveTransport implements SalesforceTransport {
  readonly version = SALESFORCE_LIVE_VERSION;
  readonly orgId: string;
  private readonly host: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly options: SalesforceLiveOptions) {
    if (!ORG_ID.test(options.orgId)) throw new CrmError('NOT_ALLOWED', 'Not a Salesforce org id');
    let instance: URL;
    try {
      instance = new URL(options.instanceUrl);
    } catch {
      throw new CrmError('NOT_ALLOWED', 'Not a Salesforce instance URL');
    }
    if (instance.protocol !== 'https:' || instance.port || instance.username || instance.password || !INSTANCE_HOST.test(instance.hostname) || instance.hostname.includes('.lightning.')) throw new CrmError('NOT_ALLOWED', 'Not a Salesforce instance URL');
    this.orgId = options.orgId;
    this.host = instance.hostname;
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  opportunities(): Promise<RawResponse> {
    const url = new URL(`https://${this.host}${QUERY_PATH}`);
    url.searchParams.set('q', SALESFORCE_OPPORTUNITY_QUERY);
    return this.get(url);
  }

  next(nextRecordsUrl: string): Promise<RawResponse> {
    if (!NEXT_PATH.test(nextRecordsUrl)) throw new CrmError('NOT_ALLOWED', 'Not a Salesforce query locator');
    return this.get(new URL(`https://${this.host}${nextRecordsUrl}`));
  }

  private async get(url: URL): Promise<RawResponse> {
    if (url.protocol !== 'https:' || url.hostname !== this.host || !(url.pathname === QUERY_PATH || NEXT_PATH.test(url.pathname))) throw new CrmError('NOT_ALLOWED', 'Refused a request outside the Salesforce query resource');
    const token = await this.options.accessToken();
    const pulledAt = this.now().toISOString();
    let response: Response;
    try {
      response = await this.fetcher(url, { method: 'GET', redirect: 'manual', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
    } catch {
      throw new CrmError('UNAVAILABLE', 'Salesforce could not be reached');
    }
    const refused = refusalOf('Salesforce', response.status);
    if (refused) throw refused;
    const body = await response.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) throw new CrmError('MALFORMED', 'Salesforce response too large');
    // No request-id header is documented; the endpoint is recorded without the token, which travels only in a header.
    return { endpoint: `${url.pathname}${url.search}`, httpStatus: response.status, requestId: null, body, pulledAt };
  }
}
