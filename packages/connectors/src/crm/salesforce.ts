import type { EvidencePull, EvidenceSource, NormalizedEvidence, ProviderResponse } from '@pactlab/domain';
import type { RawResponse } from '../ledger/quickbooks';
import { CrmError, deal, decimalString, isoDay, isoTime, responseRecorder } from './common';

/**
 * Salesforce, read server to server (T-200g, ADR 0078 §8). developer.salesforce.com and help.salesforce.com
 * refused automated reads (HTTP 403, or JavaScript only), so what follows was checked on 2026-11-30 against
 * what Salesforce publishes in machine-readable form and its own sample code:
 * - **verified** from the OpenID discovery documents (`login.salesforce.com` and `test.salesforce.com`
 *   `/.well-known/openid-configuration`): authorize, token and revocation endpoints, PKCE `S256`, and the
 *   scope list, in which **no scope is read-only** (`api` is the REST scope; `refresh_token` returns a refresh
 *   token). So the adapter's allowlist is the query text itself, and the runbook asks for a read-only user;
 * - **verified** from Salesforce's `trailheadapps/apex-recipes` (`SOQLRecipes.cls`): `Opportunity.Amount` and
 *   `AccountId`, and selecting a parent's field through the relationship (`Account.Name`); `sourceApiVersion`
 *   68.0 (Winter '27) and 66.0 (`lwc-recipes`, Spring '26) are released versions;
 * - **from jsforce** (a third-party client): the query resource `<instance>/services/data/v<version>/query?q=`,
 *   the response `totalSize`, `done`, `records`, `nextRecordsUrl` (`/services/data/v<version>/query/<locator>`),
 *   batches of 2000, `instance_url` and `id` (`…/id/<orgId>/<userId>`) on the token response, 401 for an
 *   expired session, the `Sforce-Limit-Info` header, and **no request-id header**;
 * - **not verified, to confirm with `sobjects/Opportunity/describe` in a sandbox before live (T-200l):**
 *   `IsWon`, `IsClosed`, `CloseDate`, `StageName`, `CreatedDate`, `LastModifiedDate` on Opportunity. Each is in
 *   the one constant query below; a wrong name fails the live query loudly, never silently.
 *   `CurrencyIsoCode` (multi-currency orgs only) is not read, so a Salesforce amount's currency is null;
 *   `OpportunityFieldHistory` (edit history) and the `Organization` record are not read until verified.
 */
export const SALESFORCE_PROVIDER = 'salesforce';
export const SALESFORCE_API_VERSION = 'v66.0';
export const SALESFORCE_SCOPES = ['api', 'refresh_token'] as const;
/** Query pages read before the pull stops and says so: 100,000 opportunities at 2000 a batch. */
export const SALESFORCE_MAX_PAGES = 50;
/** The only query this adapter sends. */
export const SALESFORCE_OPPORTUNITY_QUERY = 'SELECT Id, AccountId, Account.Name, Amount, CloseDate, StageName, IsClosed, IsWon, CreatedDate, LastModifiedDate FROM Opportunity ORDER BY Id';

/** Reads raw responses. Fixture and live implement it; normalization is shared. */
export interface SalesforceTransport {
  readonly version: string;
  /** The org id (from the token's identity URL). */
  readonly orgId: string;
  opportunities(): Promise<RawResponse>;
  /** The next batch, by the `nextRecordsUrl` the previous one gave. */
  next(nextRecordsUrl: string): Promise<RawResponse>;
}

interface SalesforceOpportunity {
  readonly Id?: string;
  readonly AccountId?: string | null;
  readonly Account?: { readonly Name?: string | null } | null;
  readonly Amount?: number | string | null;
  readonly CloseDate?: string | null;
  readonly StageName?: string | null;
  readonly IsClosed?: boolean;
  readonly IsWon?: boolean;
  readonly CreatedDate?: string | null;
  readonly LastModifiedDate?: string | null;
}

/** One batch of opportunities, normalized into the shared deal shape. */
export function normalizeSalesforceOpportunities(orgId: string, body: string, responseKey: string): { deals: NormalizedEvidence[]; next: string | null; skipped: number } {
  const parsed = JSON.parse(body) as { records?: SalesforceOpportunity[]; done?: boolean; nextRecordsUrl?: string };
  if (!Array.isArray(parsed.records)) throw new CrmError('MALFORMED', 'records missing from the query response');
  const deals: NormalizedEvidence[] = [];
  let skipped = 0;
  for (const row of parsed.records) {
    if (!row.Id) {
      skipped += 1;
      continue;
    }
    deals.push(
      deal(
        SALESFORCE_PROVIDER,
        orgId,
        'Opportunity',
        {
          kind: 'DEAL',
          record_id: row.Id,
          customer_ref: row.AccountId ?? null,
          customer_name: row.Account?.Name ?? null,
          close_date: isoDay(row.CloseDate),
          stage: row.StageName ?? null,
          won: row.IsWon === true ? 'true' : 'false',
          closed: row.IsClosed === true ? 'true' : 'false',
          amount: decimalString(row.Amount),
          currency: null,
          created_at: isoTime(row.CreatedDate),
          updated_at: isoTime(row.LastModifiedDate),
        },
        responseKey,
      ),
    );
  }
  return { deals, next: parsed.done === false && parsed.nextRecordsUrl ? parsed.nextRecordsUrl : null, skipped };
}

/** The full pull: every batch of opportunities. */
export async function pullSalesforce(transport: SalesforceTransport): Promise<EvidencePull & { responses: readonly ProviderResponse[] }> {
  const { responses, record } = responseRecorder(SALESFORCE_PROVIDER, transport.orgId);
  const issues: EvidencePull['issues'][number][] = [];
  const deals: NormalizedEvidence[] = [];
  let skipped = 0;
  let raw = await transport.opportunities();
  for (let page = 1; ; page += 1) {
    const read = normalizeSalesforceOpportunities(transport.orgId, raw.body, record(raw));
    deals.push(...read.deals);
    skipped += read.skipped;
    if (!read.next) break;
    if (page >= SALESFORCE_MAX_PAGES) {
      issues.push({ dataset: 'salesforce:Opportunity', row: null, code: 'MISSING_FIELD', detail: `Stopped after ${SALESFORCE_MAX_PAGES} batches of opportunities; later ones were not read` });
      break;
    }
    raw = await transport.next(read.next);
  }
  if (skipped > 0) issues.push({ dataset: 'salesforce:Opportunity', row: null, code: 'MISSING_RECORD_ID', detail: `${skipped} opportunit${skipped === 1 ? 'y' : 'ies'} without an id were left out` });
  const unnamed = deals.filter((row) => row.canonical['won'] === 'true' && !row.canonical['customer_name']).length;
  if (unnamed > 0) issues.push({ dataset: 'salesforce:Opportunity', row: null, code: 'MISSING_FIELD', detail: `${unnamed} won opportunit${unnamed === 1 ? 'y has' : 'ies have'} no account name; they cannot be matched to invoices` });
  return { records: deals, issues, responses };
}

export function salesforceSource(transport: SalesforceTransport): EvidenceSource {
  return { provider: SALESFORCE_PROVIDER, version: transport.version, pull: () => pullSalesforce(transport) };
}
