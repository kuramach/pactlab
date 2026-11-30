import type { RawResponse } from '../ledger/quickbooks';
import { CrmError } from './common';
import { fixtureDeals, type CrmFixtureVariant, type FixtureDeal } from './fixture-deals';
import { SALESFORCE_API_VERSION, SALESFORCE_OPPORTUNITY_QUERY, type SalesforceTransport } from './salesforce';

export const SALESFORCE_FIXTURE_VERSION = 'salesforce-fixture-1';
/** Records per batch in the fixture, small so a pull pages as a large org's would. */
const BATCH = 25;

/**
 * Synthetic Salesforce orgs in the query resource's response shape (`totalSize`, `done`, `records` with
 * `attributes`, `nextRecordsUrl`), so the fixture runs the same normalization and comparison as a live pull.
 * Both pair with QuickBooks `northwind-clean`.
 * - `finch-clean`: closed-won meets the first invoices in every quarter.
 * - `finch-cooked`: inflated first deals and twelve won customers never invoiced.
 */
export const SALESFORCE_FIXTURE_ORGS = {
  'finch-clean': { orgId: '00DFx0000000001AAA', variant: 'clean', target: 'Northwind Analytics (synthetic)' },
  'finch-cooked': { orgId: '00DFx0000000002AAA', variant: 'cooked', target: 'Northwind Analytics (synthetic)' },
} as const satisfies Record<string, { orgId: string; variant: CrmFixtureVariant; target: string }>;
export type SalesforceFixtureOrg = keyof typeof SALESFORCE_FIXTURE_ORGS;

const sfId = (prefix: string, n: number) => `${prefix}Fx${String(n).padStart(10, '0')}AAA`;
/** Salesforce's own date-time form, offset without a colon. */
const sfTime = (at: Date) => at.toISOString().replace('Z', '+0000');
const STAGE = { won: 'Closed Won', lost: 'Closed Lost', open: 'Negotiation/Review' } as const;

function opportunity(row: FixtureDeal) {
  const id = sfId('006', row.id);
  const account = sfId('001', row.customerIndex + 1);
  return {
    attributes: { type: 'Opportunity', url: `/services/data/${SALESFORCE_API_VERSION}/sobjects/Opportunity/${id}` },
    Id: id,
    AccountId: account,
    Account: { attributes: { type: 'Account', url: `/services/data/${SALESFORCE_API_VERSION}/sobjects/Account/${account}` }, Name: row.customer },
    // Salesforce returns currency fields as JSON numbers; integer cents keep the fixture exact.
    Amount: row.cents / 100,
    CloseDate: row.closeDate,
    StageName: STAGE[row.stage],
    IsClosed: row.stage !== 'open',
    IsWon: row.stage === 'won',
    CreatedDate: sfTime(row.createdAt),
    LastModifiedDate: sfTime(row.updatedAt),
  };
}

/** Replays a synthetic org through the live response shapes. */
export class SalesforceFixtureTransport implements SalesforceTransport {
  readonly version = SALESFORCE_FIXTURE_VERSION;
  readonly orgId: string;
  private readonly variant: CrmFixtureVariant;
  private readonly now: () => Date;

  constructor(org: SalesforceFixtureOrg, options: { readonly now?: () => Date } = {}) {
    if (!(org in SALESFORCE_FIXTURE_ORGS)) throw new CrmError('NOT_ALLOWED', 'Not a synthetic Salesforce org');
    this.orgId = SALESFORCE_FIXTURE_ORGS[org].orgId;
    this.variant = SALESFORCE_FIXTURE_ORGS[org].variant;
    this.now = options.now ?? (() => new Date());
  }

  async opportunities(): Promise<RawResponse> {
    return this.batch(0, `/services/data/${SALESFORCE_API_VERSION}/query?${new URLSearchParams({ q: SALESFORCE_OPPORTUNITY_QUERY }).toString()}`);
  }

  async next(nextRecordsUrl: string): Promise<RawResponse> {
    const match = /\/query\/01gFx0000000001-(\d+)$/.exec(nextRecordsUrl);
    if (!match) throw new CrmError('NOT_ALLOWED', 'Not a Salesforce query locator');
    return this.batch(Number(match[1]), nextRecordsUrl);
  }

  private batch(offset: number, endpoint: string): RawResponse {
    const all = fixtureDeals(this.variant);
    const records = all.slice(offset, offset + BATCH).map(opportunity);
    const done = offset + BATCH >= all.length;
    const payload = { totalSize: all.length, done, ...(done ? {} : { nextRecordsUrl: `/services/data/${SALESFORCE_API_VERSION}/query/01gFx0000000001-${offset + BATCH}` }), records };
    return { endpoint, httpStatus: 200, requestId: null, body: JSON.stringify(payload), pulledAt: this.now().toISOString() };
  }
}

export function isSalesforceFixtureOrg(value: unknown): value is SalesforceFixtureOrg {
  return typeof value === 'string' && value in SALESFORCE_FIXTURE_ORGS;
}
