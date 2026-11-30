import { createHash } from 'node:crypto';
import type { EvidencePull, EvidenceSource, NormalizedEvidence, ProviderResponse } from '@pactlab/domain';

/**
 * QuickBooks Online, read server to server (T-200, ADR 0078). Every name below was checked against
 * Intuit's own Java SDK (github.com/intuit/QuickBooks-V3-Java-SDK, read 2026-11-29):
 * - base URLs `https://quickbooks.api.intuit.com/v3/company` and `https://sandbox-quickbooks.api.intuit.com/v3/company`
 *   (`intuit-default-config.xml`, test `intuit-config.xml`); requests are `<base>/<realmId>/<entity>`;
 * - the accounting scope `com.intuit.quickbooks.accounting` (`oauthclient.properties`): Intuit offers no
 *   read-only accounting scope, so this adapter calls GET endpoints only, from an allowlist;
 * - the response header `intuit_tid` as the request id (`HttpRequestClient.getIntuitTid`);
 * - `CompanyInfo.CompanyName`, `LegalName`, `CompanyStartDate` ("when the company file was created",
 *   product ALL) and `EmployerId` (Finance.xsd); every entity's `MetaData.CreateTime` and `LastUpdatedTime`
 *   (IntuitBaseTypes.xsd); `DocNumber`, `TxnDate`, `TotalAmt`, `CustomerRef`, `CurrencyRef` (Finance.xsd);
 * - query paging with `STARTPOSITION` and `MAXRESULTS` (`QueryMessage`);
 * - token revocation at `https://developer.api.intuit.com/v2/oauth2/tokens/revoke` (OpenID discovery).
 * Not verified, so not relied on: an audit or change log through the accounting API, and how a voided
 * invoice is marked (every record is read as not voided).
 */
export const QUICKBOOKS_PROVIDER = 'quickbooks';
export const QUICKBOOKS_SCOPE = 'com.intuit.quickbooks.accounting';
export const QUICKBOOKS_HOSTS = { production: 'quickbooks.api.intuit.com', sandbox: 'sandbox-quickbooks.api.intuit.com' } as const;
export const QUICKBOOKS_REVOKE_URL = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
export const QUICKBOOKS_PAGE_SIZE = 1000;
/** Entities read, in order. Nothing else is ever requested. */
export const QUICKBOOKS_ENTITIES = ['Invoice', 'Payment', 'Deposit'] as const;
export type QuickBooksEntity = (typeof QUICKBOOKS_ENTITIES)[number];
/** QuickBooks exposes no audit log Pactlab has verified (ADR 0078 §8). */
export const QUICKBOOKS_AUDIT_LOG_AVAILABLE = false;

export const LEDGER_COMPANY_EVIDENCE = 'ledger.company';
export const LEDGER_TRANSACTION_EVIDENCE = 'ledger.transaction';

const KIND = { Invoice: 'INVOICE', Payment: 'PAYMENT', Deposit: 'DEPOSIT' } as const satisfies Record<QuickBooksEntity, string>;

export class QuickBooksError extends Error {
  override readonly name = 'QuickBooksError';
  constructor(
    readonly code: 'UNAUTHORIZED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'MALFORMED' | 'NOT_ALLOWED',
    message: string,
  ) {
    super(message);
  }
}

export const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

interface MetaData {
  readonly CreateTime?: string;
  readonly LastUpdatedTime?: string;
}
interface Ref {
  readonly value?: string;
  readonly name?: string;
}
interface QboCompanyInfo {
  readonly Id?: string;
  readonly CompanyName?: string;
  readonly LegalName?: string;
  readonly CompanyStartDate?: string;
  readonly EmployerId?: string;
  readonly Country?: string;
  readonly MetaData?: MetaData;
}
interface QboTransaction {
  readonly Id?: string;
  readonly DocNumber?: string;
  readonly TxnDate?: string;
  readonly TotalAmt?: number | string;
  readonly CustomerRef?: Ref;
  readonly CurrencyRef?: Ref;
  readonly MetaData?: MetaData;
}

/** Amounts arrive as JSON numbers; they are read back to decimal strings exactly as written. */
function decimalString(value: number | string | undefined): string | null {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.trim();
  return /^-?\d+(\.\d+)?$/.test(text) ? text : null;
}

const day = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);
const isoTime = (value: string | undefined) => (value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);

/** The company record, normalized. The tax or employer id is kept as its last four characters only. */
export function normalizeCompanyInfo(realmId: string, body: string, responseKey: string): NormalizedEvidence {
  const parsed = JSON.parse(body) as { CompanyInfo?: QboCompanyInfo };
  const info = parsed.CompanyInfo;
  if (!info) throw new QuickBooksError('MALFORMED', 'CompanyInfo missing from the response');
  const employerId = info.EmployerId?.replaceAll(/[^0-9A-Za-z]/g, '') ?? '';
  const canonical = {
    company_name: info.CompanyName ?? null,
    legal_name: info.LegalName ?? null,
    created_on: day(info.CompanyStartDate),
    tax_id_last4: employerId ? employerId.slice(-4) : null,
    country: info.Country ?? null,
    record_created_at: isoTime(info.MetaData?.CreateTime),
  };
  return {
    evidenceType: LEDGER_COMPANY_EVIDENCE,
    sourceSystem: QUICKBOOKS_PROVIDER,
    sourceRecordId: `company:${realmId}`,
    observedAt: canonical.record_created_at,
    canonical,
    locator: { kind: 'provider_record', system: QUICKBOOKS_PROVIDER, site: realmId, resource: 'CompanyInfo', id: realmId },
    quote: JSON.stringify(canonical),
    responseKey,
  };
}

/** One query page, normalized; records without an id, date or amount are reported, never filled. */
export function normalizeQueryPage(realmId: string, entity: QuickBooksEntity, body: string, responseKey: string): { records: NormalizedEvidence[]; count: number; skipped: number } {
  const parsed = JSON.parse(body) as { QueryResponse?: Record<string, unknown> };
  if (!parsed.QueryResponse || typeof parsed.QueryResponse !== 'object') throw new QuickBooksError('MALFORMED', 'QueryResponse missing from the response');
  const rows = (parsed.QueryResponse[entity] ?? []) as QboTransaction[];
  const records: NormalizedEvidence[] = [];
  let skipped = 0;
  for (const row of rows) {
    const amount = decimalString(row.TotalAmt);
    const txnDate = day(row.TxnDate);
    if (!row.Id || !amount || !txnDate) {
      skipped += 1;
      continue;
    }
    const canonical = {
      kind: KIND[entity],
      record_id: row.Id,
      doc_number: row.DocNumber ?? null,
      customer_ref: row.CustomerRef?.value ?? null,
      customer_name: row.CustomerRef?.name ?? null,
      txn_date: txnDate,
      created_at: isoTime(row.MetaData?.CreateTime),
      updated_at: isoTime(row.MetaData?.LastUpdatedTime),
      amount,
      currency: row.CurrencyRef?.value ?? null,
      voided: 'false',
    };
    records.push({
      evidenceType: LEDGER_TRANSACTION_EVIDENCE,
      sourceSystem: QUICKBOOKS_PROVIDER,
      sourceRecordId: `${entity}:${row.Id}`,
      observedAt: canonical.created_at,
      canonical,
      locator: { kind: 'provider_record', system: QUICKBOOKS_PROVIDER, site: realmId, resource: entity, id: row.Id },
      quote: JSON.stringify(canonical),
      responseKey,
    });
  }
  return { records, count: rows.length, skipped };
}

/** The read-only query a page asks for. Entities are a closed list; the query is never built from input. */
export function pageQuery(entity: QuickBooksEntity, startPosition: number): string {
  return `SELECT * FROM ${entity} STARTPOSITION ${startPosition} MAXRESULTS ${QUICKBOOKS_PAGE_SIZE}`;
}

/** Reads raw responses page by page. Fixture and live implement it; normalization is shared. */
export interface QuickBooksTransport {
  readonly version: string;
  readonly realmId: string;
  companyInfo(): Promise<RawResponse>;
  query(entity: QuickBooksEntity, startPosition: number): Promise<RawResponse>;
}

export interface RawResponse {
  readonly endpoint: string;
  readonly httpStatus: number;
  readonly requestId: string | null;
  readonly body: string;
  readonly pulledAt: string;
}

/** The full pull: the company, then every page of every entity. Each record names the response it came from. */
export async function pullQuickBooks(transport: QuickBooksTransport): Promise<EvidencePull & { responses: readonly ProviderResponse[] }> {
  const responses: ProviderResponse[] = [];
  const record = (raw: RawResponse): string => {
    const key = `r${responses.length + 1}`;
    responses.push({ key, provider: QUICKBOOKS_PROVIDER, accountRef: transport.realmId, endpoint: raw.endpoint, pulledAt: raw.pulledAt, requestId: raw.requestId, httpStatus: raw.httpStatus, bytes: Buffer.byteLength(raw.body, 'utf8'), sha256: sha256(raw.body), body: raw.body });
    return key;
  };
  const records: NormalizedEvidence[] = [];
  const issues: EvidencePull['issues'][number][] = [];
  const company = await transport.companyInfo();
  records.push(normalizeCompanyInfo(transport.realmId, company.body, record(company)));
  for (const entity of QUICKBOOKS_ENTITIES) {
    for (let start = 1; ; start += QUICKBOOKS_PAGE_SIZE) {
      const raw = await transport.query(entity, start);
      const page = normalizeQueryPage(transport.realmId, entity, raw.body, record(raw));
      records.push(...page.records);
      if (page.skipped > 0) issues.push({ dataset: `quickbooks:${entity}`, row: null, code: 'MISSING_FIELD', detail: `${page.skipped} ${entity} record(s) without an id, date or amount were left out` });
      if (page.count < QUICKBOOKS_PAGE_SIZE) break;
    }
  }
  return { records, issues, responses };
}

export function quickBooksSource(transport: QuickBooksTransport): EvidenceSource {
  return { provider: QUICKBOOKS_PROVIDER, version: transport.version, pull: () => pullQuickBooks(transport) };
}
