import type { RawResponse } from '../ledger/quickbooks';
import { CrmError, MAX_BODY_BYTES, refusalOf } from './common';
import { HUBSPOT_API_HOST, HUBSPOT_BATCH_SIZE, hubSpotDealParams, type HubSpotTransport } from './hubspot';

export const HUBSPOT_LIVE_VERSION = 'hubspot-live-1';
const PORTAL = /^\d{1,15}$/;
const CURSOR = /^[A-Za-z0-9%=_-]{1,200}$/;
const COMPANY_ID = /^\d{1,20}$/;
/** Every request this transport can make; nothing else reaches HubSpot. */
const PATHS = ['/account-info/v3/details', '/crm/v3/pipelines/deals', '/crm/v3/objects/deals', '/crm/v3/objects/companies/batch/read'] as const;

export interface HubSpotLiveOptions {
  /** The portal id, from the account details after consent. */
  readonly portalId: string;
  /** Resolves a short-lived access token from the credential store; never logged or returned. */
  readonly accessToken: () => Promise<string>;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

/**
 * Live HubSpot reads, to `api.hubapi.com` over HTTPS on a closed list of four paths, with no redirect
 * followed and payloads never logged. Three are GETs; the companies batch read is HubSpot's read by id
 * (POST is how it takes the ids), with a body of ids and `name` only. A cursor or id that is not in the
 * expected form is refused before any request.
 */
export class HubSpotLiveTransport implements HubSpotTransport {
  readonly version = HUBSPOT_LIVE_VERSION;
  readonly portalId: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly options: HubSpotLiveOptions) {
    if (!PORTAL.test(options.portalId)) throw new CrmError('NOT_ALLOWED', 'A HubSpot portal id is digits');
    this.portalId = options.portalId;
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  accountInfo(): Promise<RawResponse> {
    return this.request('/account-info/v3/details', {});
  }

  pipelines(): Promise<RawResponse> {
    return this.request('/crm/v3/pipelines/deals', {});
  }

  deals(after: string | null): Promise<RawResponse> {
    if (after !== null && !CURSOR.test(after)) throw new CrmError('NOT_ALLOWED', 'Not a HubSpot paging cursor');
    return this.request('/crm/v3/objects/deals', hubSpotDealParams(after));
  }

  companies(ids: readonly string[]): Promise<RawResponse> {
    if (ids.length === 0 || ids.length > HUBSPOT_BATCH_SIZE || !ids.every((id) => COMPANY_ID.test(id))) throw new CrmError('NOT_ALLOWED', 'A batch is 1 to 100 HubSpot company ids');
    return this.request('/crm/v3/objects/companies/batch/read', { archived: 'false' }, { inputs: ids.map((id) => ({ id })), properties: ['name'], propertiesWithHistory: [] });
  }

  private async request(path: (typeof PATHS)[number], params: Record<string, string>, body?: object): Promise<RawResponse> {
    const url = new URL(`https://${HUBSPOT_API_HOST}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    if (url.protocol !== 'https:' || url.host !== HUBSPOT_API_HOST || !(PATHS as readonly string[]).includes(url.pathname)) throw new CrmError('NOT_ALLOWED', 'Refused a request outside the HubSpot read list');
    const token = await this.options.accessToken();
    const pulledAt = this.now().toISOString();
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: body ? 'POST' : 'GET',
        redirect: 'manual',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new CrmError('UNAVAILABLE', 'HubSpot could not be reached');
    }
    // A batch read answers 207 when some ids were not found; the companies it did find are still read.
    const refused = body && response.status === 207 ? null : refusalOf('HubSpot', response.status);
    if (refused) throw refused;
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) throw new CrmError('MALFORMED', 'HubSpot response too large');
    // HubSpot sends no request-id header (its correlationId is in error bodies only).
    return { endpoint: `${url.pathname}${url.search}`, httpStatus: response.status, requestId: null, body: text, pulledAt };
  }
}

/**
 * The portal a new HubSpot grant is for (T-200l), from the account details (scope `oauth`), so the connection
 * names its account before the first pull. The token travels only in the header; the body is never kept.
 */
export async function hubSpotPortalId(accessToken: string, fetcher: typeof fetch = fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetcher(new URL(`https://${HUBSPOT_API_HOST}/account-info/v3/details`), { method: 'GET', redirect: 'manual', headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` } });
  } catch {
    throw new CrmError('UNAVAILABLE', 'HubSpot could not be reached');
  }
  const refused = refusalOf('HubSpot', response.status);
  if (refused) throw refused;
  const parsed = (await response.json().catch(() => ({}))) as { portalId?: unknown };
  const portalId = typeof parsed.portalId === 'number' || typeof parsed.portalId === 'string' ? String(parsed.portalId) : '';
  if (!PORTAL.test(portalId)) throw new CrmError('MALFORMED', 'portalId missing from the account details');
  return portalId;
}
