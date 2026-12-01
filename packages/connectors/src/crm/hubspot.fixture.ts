import type { RawResponse } from '../ledger/quickbooks';
import { CrmError } from './common';
import { centsText, fixtureDeals, type CrmFixtureVariant, type FixtureDeal } from './fixture-deals';
import { HUBSPOT_PAGE_SIZE, hubSpotDealParams, type HubSpotTransport } from './hubspot';

export const HUBSPOT_FIXTURE_VERSION = 'hubspot-fixture-1';

/**
 * Synthetic HubSpot portals in the live response shapes (account details, pipelines, deals pages with
 * `propertiesWithHistory` and company associations, companies batch read), so the fixture runs the same
 * normalization, provenance and comparison as a live pull. Both pair with QuickBooks `northwind-clean`.
 * - `wren-clean`: closed-won meets the first invoices in every quarter.
 * - `wren-cooked`: inflated first deals (raised after the win) and twelve won customers never invoiced, entered
 *   in September 2026 with their close dates moved back.
 */
export const HUBSPOT_FIXTURE_PORTALS = {
  'wren-clean': { portalId: '9100001', variant: 'clean', target: 'Northwind Analytics (synthetic)' },
  'wren-cooked': { portalId: '9100002', variant: 'cooked', target: 'Northwind Analytics (synthetic)' },
} as const satisfies Record<string, { portalId: string; variant: CrmFixtureVariant; target: string }>;
export type HubSpotFixturePortal = keyof typeof HUBSPOT_FIXTURE_PORTALS;

/** Stage ids are the portal's own; won and lost are told by probability, as on a live portal. */
const STAGES = [
  { id: 'qualifiedtobuy', label: 'Qualified to buy', displayOrder: 0, metadata: { isClosed: 'false', probability: '0.4' } },
  { id: 'contractsent', label: 'Contract sent', displayOrder: 1, metadata: { isClosed: 'false', probability: '0.9' } },
  { id: 'fx-won-7781', label: 'Closed won', displayOrder: 2, metadata: { isClosed: 'true', probability: '1.0' } },
  { id: 'fx-lost-7782', label: 'Closed lost', displayOrder: 3, metadata: { isClosed: 'true', probability: '0.0' } },
] as const;
const STAGE_OF = { won: 'fx-won-7781', lost: 'fx-lost-7782', open: 'contractsent' } as const;
const companyId = (deal: FixtureDeal) => String(31_000 + deal.customerIndex);
const cursor = (offset: number) => Buffer.from(String(offset)).toString('base64url');
const offsetOf = (after: string | null) => (after ? Number(Buffer.from(after, 'base64url').toString('utf8')) : 0);

function dealJson(row: FixtureDeal) {
  const closedate = `${row.closeDate}T00:00:00Z`;
  const amount = centsText(row.cents);
  const entry = (value: string, at: Date) => ({ value, timestamp: at.toISOString(), sourceType: 'CRM_UI', sourceId: 'userId:70000001', updatedByUserId: 70000001 });
  const history = (value: string) => [entry(value, row.setAt)];
  // Newest first, as HubSpot lists history: today's value, then what it replaced.
  const edited = (value: string, before: string | undefined) => (row.edited && before !== undefined ? [entry(value, row.edited.at), entry(before, row.setAt)] : history(value));
  return {
    id: String(800_000 + row.id),
    properties: { amount, closedate, dealstage: STAGE_OF[row.stage], pipeline: 'default' },
    propertiesWithHistory: {
      amount: edited(amount, row.edited?.cents !== undefined ? centsText(row.edited.cents) : undefined),
      closedate: edited(closedate, row.edited?.closeDate !== undefined ? `${row.edited.closeDate}T00:00:00Z` : undefined),
      dealstage: [...(row.stage === 'open' ? [] : history(STAGE_OF[row.stage])), { value: 'qualifiedtobuy', timestamp: row.createdAt.toISOString(), sourceType: 'CRM_UI', sourceId: 'userId:70000001', updatedByUserId: 70000001 }],
    },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    archived: false,
    associations: { companies: { results: [{ id: companyId(row), type: 'deal_to_company' }] } },
  };
}

/** Replays a synthetic portal through the live response shapes. */
export class HubSpotFixtureTransport implements HubSpotTransport {
  readonly version = HUBSPOT_FIXTURE_VERSION;
  readonly portalId: string;
  private readonly variant: CrmFixtureVariant;
  private readonly now: () => Date;

  constructor(portal: HubSpotFixturePortal, options: { readonly now?: () => Date } = {}) {
    if (!(portal in HUBSPOT_FIXTURE_PORTALS)) throw new CrmError('NOT_ALLOWED', 'Not a synthetic HubSpot portal');
    this.portalId = HUBSPOT_FIXTURE_PORTALS[portal].portalId;
    this.variant = HUBSPOT_FIXTURE_PORTALS[portal].variant;
    this.now = options.now ?? (() => new Date());
  }

  async accountInfo(): Promise<RawResponse> {
    return this.raw('/account-info/v3/details', '', { portalId: Number(this.portalId), accountType: 'STANDARD', timeZone: 'US/Eastern', companyCurrency: 'USD', additionalCurrencies: [], utcOffset: '-05:00', utcOffsetMilliseconds: -18_000_000, uiDomain: 'app.hubspot.com', dataHostingLocation: 'na1' });
  }

  async pipelines(): Promise<RawResponse> {
    const epoch = new Date(0).toISOString();
    return this.raw('/crm/v3/pipelines/deals', '', { results: [{ id: 'default', label: 'Sales Pipeline', displayOrder: 0, archived: false, createdAt: epoch, updatedAt: epoch, stages: STAGES.map((s) => ({ ...s, archived: false, createdAt: epoch, updatedAt: epoch })) }] });
  }

  async deals(after: string | null): Promise<RawResponse> {
    const all = fixtureDeals(this.variant);
    const offset = offsetOf(after);
    const rows = all.slice(offset, offset + HUBSPOT_PAGE_SIZE);
    const next = offset + HUBSPOT_PAGE_SIZE < all.length ? cursor(offset + HUBSPOT_PAGE_SIZE) : null;
    const query = new URLSearchParams(hubSpotDealParams(after)).toString();
    return this.raw('/crm/v3/objects/deals', `?${query}`, { results: rows.map(dealJson), ...(next ? { paging: { next: { after: next, link: `?after=${next}` } } } : {}) });
  }

  async companies(ids: readonly string[]): Promise<RawResponse> {
    const names = new Map(fixtureDeals(this.variant).map((d) => [companyId(d), d.customer]));
    const at = this.now().toISOString();
    const results = ids.flatMap((id) => {
      const name = names.get(id);
      return name ? [{ id, properties: { name }, createdAt: '2019-01-01T00:00:00Z', updatedAt: at, archived: false }] : [];
    });
    return this.raw('/crm/v3/objects/companies/batch/read', '?archived=false', { status: 'COMPLETE', results, startedAt: at, completedAt: at });
  }

  private raw(path: string, search: string, payload: object): RawResponse {
    return { endpoint: `${path}${search}`, httpStatus: 200, requestId: null, body: JSON.stringify(payload), pulledAt: this.now().toISOString() };
  }
}

export function isHubSpotFixturePortal(value: unknown): value is HubSpotFixturePortal {
  return typeof value === 'string' && value in HUBSPOT_FIXTURE_PORTALS;
}
