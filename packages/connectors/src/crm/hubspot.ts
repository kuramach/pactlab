import type { EvidencePull, EvidenceSource, NormalizedEvidence, ProviderResponse } from '@pactlab/domain';
import type { RawResponse } from '../ledger/quickbooks';
import { CRM_ACCOUNT_EVIDENCE, CRM_DEAL_HISTORY_EVIDENCE, CrmError, deal, decimalString, isoDay, isoTime, responseRecorder } from './common';

/**
 * HubSpot CRM, read server to server (T-200g, ADR 0078 §8). Checked 2026-11-30 against HubSpot's own
 * reference pages on developers.hubspot.com (each embeds HubSpot's OpenAPI spec), unless it says otherwise:
 * - `GET /crm/v3/objects/deals` (`crm-deals-v3.json`): `limit` (default 10), `after` (the previous page's
 *   `paging.next.after`), `properties`, `propertiesWithHistory` ("will reduce the maximum number of objects
 *   that can be read by a single request"; no number stated, so every page follows `paging.next.after` until
 *   it is absent), `associations`, `archived` (default false). Each result has `id`, `properties` (strings),
 *   `createdAt`, `updatedAt`, `archived`, optional `associations` (`{companies: {results: [{id, type}]}}`) and
 *   `propertiesWithHistory` (`value`, `timestamp`, `sourceType`; optional `sourceId`, `sourceLabel`,
 *   `updatedByUserId`). Default deal properties: `dealname`, `amount`, `closedate`, `pipeline`, `dealstage`;
 * - `GET /crm/v3/pipelines/{objectType}` ("Pipelines support `deals` and `tickets`"): `results[].stages[]` with
 *   `id` and `metadata` (strings); for deals "`probability` is required … between `0.0` (Closed Lost) and `1.0`
 *   (Closed Won)". So **a deal is won when its stage's probability is 1.0**; `hs_is_closed_won` and the
 *   default `closedwon` stage id were not found in the docs and are not relied on;
 * - `POST /crm/v3/objects/companies/batch/read` (`inputs[{id}]`, `properties`, `propertiesWithHistory`; "limited
 *   to 100 inputs per request"); default company properties `name`, `domain`;
 * - `GET /account-info/v3/details` (scope `oauth`): `portalId`, `accountType`, `companyCurrency`, `timeZone`,
 *   `dataHostingLocation`, `uiDomain`, **no creation date** (§8, verified absent);
 * - scopes `crm.objects.deals.read`, `crm.objects.companies.read` (both "View properties and other details"),
 *   `oauth`; the pipelines read accepts `crm.objects.deals.read`;
 * - no request-id response header: `correlationId` appears in error bodies only, so `requestId` is null;
 * - 110 requests every 10 seconds per installing account for a public app; 429 when over.
 * Not documented, so not relied on: a deal currency property (amounts are read in the portal's
 * `companyCurrency`), `createdate` and `hs_lastmodifieddate` (the record's own `createdAt`/`updatedAt` are used).
 */
export const HUBSPOT_PROVIDER = 'hubspot';
export const HUBSPOT_API_HOST = 'api.hubapi.com';
export const HUBSPOT_SCOPES = ['oauth', 'crm.objects.deals.read', 'crm.objects.companies.read'] as const;
/** A page asks for 50 deals; HubSpot may send fewer when history is requested, and the cursor carries on. */
export const HUBSPOT_PAGE_SIZE = 50;
/** Pages read before the pull stops and says so: 10,000 deals at the requested size. */
export const HUBSPOT_MAX_PAGES = 200;
export const HUBSPOT_BATCH_SIZE = 100;
/** The deal properties read; nothing else. `dealname` is not read (names of people often appear in it). */
export const HUBSPOT_DEAL_PROPERTIES = ['amount', 'closedate', 'dealstage', 'pipeline'] as const;
/** The properties whose history is read, the edit trail of what the comparison rests on. */
export const HUBSPOT_HISTORY_PROPERTIES = ['amount', 'closedate', 'dealstage'] as const;

/** The constant query every deals page asks for; only the cursor changes. */
export function hubSpotDealParams(after: string | null): Record<string, string> {
  return {
    limit: String(HUBSPOT_PAGE_SIZE),
    properties: HUBSPOT_DEAL_PROPERTIES.join(','),
    propertiesWithHistory: HUBSPOT_HISTORY_PROPERTIES.join(','),
    associations: 'companies',
    archived: 'false',
    ...(after ? { after } : {}),
  };
}

/** Reads raw responses. Fixture and live implement it; normalization is shared. */
export interface HubSpotTransport {
  readonly version: string;
  /** The portal id (the HubSpot account). */
  readonly portalId: string;
  accountInfo(): Promise<RawResponse>;
  pipelines(): Promise<RawResponse>;
  deals(after: string | null): Promise<RawResponse>;
  companies(ids: readonly string[]): Promise<RawResponse>;
}

interface HubSpotHistoryEntry {
  readonly value?: string;
  readonly timestamp?: string;
  readonly sourceType?: string;
}
interface HubSpotDeal {
  readonly id?: string;
  readonly properties?: Record<string, string | null>;
  readonly propertiesWithHistory?: Record<string, HubSpotHistoryEntry[]>;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly associations?: { readonly companies?: { readonly results?: { readonly id?: string }[] } };
}

const locator = (portalId: string, resource: string, id: string) => ({ kind: 'provider_record' as const, system: HUBSPOT_PROVIDER, site: portalId, resource, id });

/** The portal as it describes itself. HubSpot states no creation date, so `created_on` is null. */
export function normalizeHubSpotAccount(portalId: string, body: string, responseKey: string): { record: NormalizedEvidence; currency: string | null } {
  const parsed = JSON.parse(body) as { portalId?: number | string; accountType?: string; companyCurrency?: string; timeZone?: string };
  if (parsed.portalId === undefined) throw new CrmError('MALFORMED', 'portalId missing from the account details');
  const canonical = {
    account_id: String(parsed.portalId),
    account_type: parsed.accountType ?? null,
    currency: parsed.companyCurrency ?? null,
    time_zone: parsed.timeZone ?? null,
    created_on: null,
  };
  return {
    currency: canonical.currency,
    record: { evidenceType: CRM_ACCOUNT_EVIDENCE, sourceSystem: HUBSPOT_PROVIDER, sourceRecordId: `account:${portalId}`, observedAt: null, canonical, locator: locator(portalId, 'account-info', portalId), quote: JSON.stringify(canonical), responseKey },
  };
}

/** Each pipeline's stages and whether each is won (probability 1.0) or closed (0.0 or 1.0, or `isClosed`). */
export function hubSpotStages(body: string): Map<string, { won: boolean; closed: boolean }> {
  const parsed = JSON.parse(body) as { results?: { id?: string; stages?: { id?: string; metadata?: Record<string, string> }[] }[] };
  if (!Array.isArray(parsed.results)) throw new CrmError('MALFORMED', 'results missing from the pipelines');
  const stages = new Map<string, { won: boolean; closed: boolean }>();
  for (const pipeline of parsed.results)
    for (const stage of pipeline.stages ?? []) {
      if (!pipeline.id || !stage.id) continue;
      const probability = decimalString(stage.metadata?.['probability']);
      const won = probability !== null && Number(probability) === 1;
      const closed = won || (probability !== null && Number(probability) === 0) || stage.metadata?.['isClosed'] === 'true';
      stages.set(`${pipeline.id}:${stage.id}`, { won, closed });
    }
  return stages;
}

/** One page of deals: each deal, and each historical value of its amount, close date and stage. */
export function normalizeHubSpotDeals(
  portalId: string,
  body: string,
  responseKey: string,
  context: { readonly stages: ReadonlyMap<string, { won: boolean; closed: boolean }>; readonly currency: string | null },
): { deals: NormalizedEvidence[]; history: NormalizedEvidence[]; companyIds: string[]; next: string | null; skipped: number } {
  const parsed = JSON.parse(body) as { results?: HubSpotDeal[]; paging?: { next?: { after?: string } } };
  if (!Array.isArray(parsed.results)) throw new CrmError('MALFORMED', 'results missing from the deals');
  const deals: NormalizedEvidence[] = [];
  const history: NormalizedEvidence[] = [];
  const companyIds: string[] = [];
  let skipped = 0;
  for (const row of parsed.results) {
    if (!row.id) {
      skipped += 1;
      continue;
    }
    const props = row.properties ?? {};
    const stage = props['dealstage'] ?? null;
    const known = context.stages.get(`${props['pipeline'] ?? ''}:${stage ?? ''}`);
    const company = row.associations?.companies?.results?.find((c) => c.id)?.id ?? null;
    if (company) companyIds.push(company);
    deals.push(
      deal(
        HUBSPOT_PROVIDER,
        portalId,
        'deals',
        {
          kind: 'DEAL',
          record_id: row.id,
          customer_ref: company,
          // Filled from the companies read, by id; never from the deal's own name.
          customer_name: null,
          close_date: isoDay(props['closedate']),
          stage,
          won: known?.won ? 'true' : 'false',
          closed: known?.closed ? 'true' : 'false',
          amount: decimalString(props['amount']),
          currency: context.currency,
          created_at: isoTime(row.createdAt),
          updated_at: isoTime(row.updatedAt),
        },
        responseKey,
      ),
    );
    // What each value was and when, and how it was set (`sourceType`); never who (`sourceId`, `sourceLabel`, `updatedByUserId`).
    for (const property of HUBSPOT_HISTORY_PROPERTIES)
      for (const [index, entry] of (row.propertiesWithHistory?.[property] ?? []).entries()) {
        const at = isoTime(entry.timestamp);
        if (!at) continue;
        const value = property === 'amount' ? decimalString(entry.value) : property === 'closedate' ? isoDay(entry.value) : (entry.value ?? null);
        const canonical = { kind: 'DEAL_HISTORY', record_id: row.id, property, value, changed_at: at, source_type: entry.sourceType ?? null };
        history.push({
          evidenceType: CRM_DEAL_HISTORY_EVIDENCE,
          sourceSystem: HUBSPOT_PROVIDER,
          sourceRecordId: `deals:${row.id}:history:${property}:${at}:${index}`,
          observedAt: at,
          canonical,
          locator: locator(portalId, 'deals/propertiesWithHistory', row.id),
          quote: JSON.stringify(canonical),
          responseKey,
        });
      }
  }
  const next = parsed.paging?.next?.after ?? null;
  return { deals, history, companyIds, next: next || null, skipped };
}

/** Company names by id, from a batch read. */
export function hubSpotCompanyNames(body: string): Map<string, string> {
  const parsed = JSON.parse(body) as { results?: { id?: string; properties?: Record<string, string | null> }[] };
  if (!Array.isArray(parsed.results)) throw new CrmError('MALFORMED', 'results missing from the companies');
  const names = new Map<string, string>();
  for (const row of parsed.results) if (row.id && row.properties?.['name']) names.set(row.id, row.properties['name']);
  return names;
}

/** The full pull: the portal, its pipelines, every page of deals with history, then the companies they name. */
export async function pullHubSpot(transport: HubSpotTransport): Promise<EvidencePull & { responses: readonly ProviderResponse[] }> {
  const { responses, record } = responseRecorder(HUBSPOT_PROVIDER, transport.portalId);
  const issues: EvidencePull['issues'][number][] = [];
  const accountRaw = await transport.accountInfo();
  const account = normalizeHubSpotAccount(transport.portalId, accountRaw.body, record(accountRaw));
  const pipelinesRaw = await transport.pipelines();
  record(pipelinesRaw);
  const stages = hubSpotStages(pipelinesRaw.body);
  const deals: NormalizedEvidence[] = [];
  const history: NormalizedEvidence[] = [];
  const companyIds = new Set<string>();
  let skipped = 0;
  let after: string | null = null;
  for (let page = 1; ; page += 1) {
    if (page > HUBSPOT_MAX_PAGES) {
      issues.push({ dataset: 'hubspot:deals', row: null, code: 'MISSING_FIELD', detail: `Stopped after ${HUBSPOT_MAX_PAGES} pages of deals; later deals were not read` });
      break;
    }
    const raw = await transport.deals(after);
    const read = normalizeHubSpotDeals(transport.portalId, raw.body, record(raw), { stages, currency: account.currency });
    deals.push(...read.deals);
    history.push(...read.history);
    for (const id of read.companyIds) companyIds.add(id);
    skipped += read.skipped;
    if (!read.next) break;
    after = read.next;
  }
  if (skipped > 0) issues.push({ dataset: 'hubspot:deals', row: null, code: 'MISSING_RECORD_ID', detail: `${skipped} deal(s) without an id were left out` });
  const names = new Map<string, string>();
  const ids = [...companyIds].sort();
  for (let i = 0; i < ids.length; i += HUBSPOT_BATCH_SIZE) {
    const raw = await transport.companies(ids.slice(i, i + HUBSPOT_BATCH_SIZE));
    record(raw);
    for (const [id, name] of hubSpotCompanyNames(raw.body)) names.set(id, name);
  }
  const named = deals.map((row) => {
    const ref = row.canonical['customer_ref'];
    const name = ref ? (names.get(ref) ?? null) : null;
    const canonical: Readonly<Record<string, string | null>> = { ...row.canonical, customer_name: name };
    return { ...row, canonical, quote: JSON.stringify(canonical) };
  });
  const unnamed = named.filter((row) => row.canonical['won'] === 'true' && !row.canonical['customer_name']).length;
  if (unnamed > 0) issues.push({ dataset: 'hubspot:deals', row: null, code: 'MISSING_FIELD', detail: `${unnamed} won deal(s) have no associated company name; they cannot be matched to invoices` });
  return { records: [account.record, ...named, ...history], issues, responses };
}

export function hubSpotSource(transport: HubSpotTransport): EvidenceSource {
  return { provider: HUBSPOT_PROVIDER, version: transport.version, pull: () => pullHubSpot(transport) };
}
