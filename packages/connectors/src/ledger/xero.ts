import type { EvidencePull, EvidenceSource, NormalizedEvidence, ProviderResponse } from '@pactlab/domain';
import { LEDGER_COMPANY_EVIDENCE, LEDGER_TRANSACTION_EVIDENCE, sha256, type RawResponse } from './quickbooks';

/**
 * Xero Accounting, read server to server (T-200e, ADR 0078 §8). Every name below was checked against
 * Xero's official OpenAPI spec (github.com/XeroAPI/Xero-OpenAPI `xero_accounting.yaml`, version 20.1.0,
 * read 2026-11-29) unless it says otherwise:
 * - server `https://api.xero.com/api.xro/2.0`; every path takes the `xero-tenant-id` header ("Xero identifier for Tenant");
 * - `GET /Organisation` (scope `accounting.settings.read`): `Name` ("Display name of organisation shown in Xero"),
 *   `LegalName` ("Organisation name shown on Reports"), `TaxNumber` ("Shown if set"), `EmployerIdentificationNumber`
 *   ("Shown if set. US Only."), `CountryCode`, and `CreatedDateUTC` ("Timestamp when the organisation was created in Xero");
 * - `GET /Invoices` and `GET /Payments` (scope `accounting.transactions.read`) with `page` ("Up to 100 … returned
 *   in a single API call"), `pageSize`, `where`, and on invoices `Statuses`; `Invoice.Type` (`ACCREC` is a sales
 *   invoice), `Status` (`DRAFT, SUBMITTED, DELETED, AUTHORISED, PAID, VOIDED`), `InvoiceNumber`, `Date`, `Total`,
 *   `CurrencyCode`, `Contact`, `UpdatedDateUTC`. **Invoices and payments carry no record-created time** (no
 *   `CreatedDateUTC` in either schema), so the posting-lag check is NOT_AVAILABLE on Xero; it is never inferred;
 * - `GET /Invoices/{InvoiceID}/History` (`HistoryRecord`: `Changes`, `Details`, `User`, `DateUTC`), the edit trail;
 * - dates as `/Date(<epoch ms>+0000)/` (`x-is-msdate`, `x-is-msdate-time`) with ISO `…String` twins in the examples;
 * - the `Xero-Correlation-Id` response header as the request id (Xero's account-data spec and SDK cassettes;
 *   not in the accounting spec).
 */
export const XERO_PROVIDER = 'xero';
export const XERO_API_HOST = 'api.xero.com';
export const XERO_API_BASE = '/api.xro/2.0';
/** Read-only scopes only; `offline_access` is what returns a refresh token (Xero's SDK READMEs). */
export const XERO_SCOPES = ['offline_access', 'accounting.settings.read', 'accounting.transactions.read'] as const;
export const XERO_PAGE_SIZE = 100;
/** Pages read per entity before the pull stops and says so. 100 pages are 10,000 records. */
export const XERO_MAX_PAGES = 100;
/**
 * History is one call per invoice, so a pull reads it for the invoices changed most recently, up to this
 * many, and reports how many it left. Xero's SDK cassettes show a 60-a-minute allowance per organisation.
 */
export const XERO_HISTORY_MAX_PER_PULL = 50;
/** Entities read, in order. Nothing else is ever requested. */
export const XERO_ENTITIES = ['Invoices', 'Payments'] as const;
export type XeroEntity = (typeof XERO_ENTITIES)[number];

/** An invoice's edit trail, one record per history entry: what changed and when, never who. */
export const LEDGER_HISTORY_EVIDENCE = 'ledger.history';

export class XeroError extends Error {
  override readonly name = 'XeroError';
  constructor(
    readonly code: 'UNAUTHORIZED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'MALFORMED' | 'NOT_ALLOWED',
    message: string,
  ) {
    super(message);
  }
}

/** The constant query each page asks for: sales invoices that were approved (or later voided), and receipts against them. */
export function xeroPageParams(entity: XeroEntity, page: number): Record<string, string> {
  const paging = { page: String(page), pageSize: String(XERO_PAGE_SIZE) };
  return entity === 'Invoices' ? { where: 'Type=="ACCREC"', Statuses: 'AUTHORISED,PAID,VOIDED', ...paging } : { where: 'PaymentType=="ACCRECPAYMENT"', ...paging };
}

/** Reads raw responses. Fixture and live implement it; normalization is shared. */
export interface XeroTransport {
  readonly version: string;
  /** The organisation's tenant id (the `xero-tenant-id`). */
  readonly tenantId: string;
  organisation(): Promise<RawResponse>;
  page(entity: XeroEntity, page: number): Promise<RawResponse>;
  invoiceHistory(invoiceId: string): Promise<RawResponse>;
}

interface XeroContact {
  readonly ContactID?: string;
  readonly Name?: string;
}
interface XeroOrganisation {
  readonly OrganisationID?: string;
  readonly Name?: string;
  readonly LegalName?: string;
  readonly TaxNumber?: string;
  readonly EmployerIdentificationNumber?: string;
  readonly CountryCode?: string;
  readonly CreatedDateUTC?: string;
}
interface XeroInvoice {
  readonly InvoiceID?: string;
  readonly InvoiceNumber?: string;
  readonly Type?: string;
  readonly Contact?: XeroContact;
  readonly Date?: string;
  readonly DateString?: string;
  readonly Status?: string;
  readonly Total?: number | string;
  readonly CurrencyCode?: string;
  readonly UpdatedDateUTC?: string;
}
interface XeroPayment {
  readonly PaymentID?: string;
  readonly Reference?: string;
  readonly Date?: string;
  readonly Amount?: number | string;
  readonly Status?: string;
  readonly Invoice?: XeroInvoice;
  readonly UpdatedDateUTC?: string;
}
interface XeroHistoryRecord {
  readonly Changes?: string;
  readonly DateUTC?: string;
  readonly DateUTCString?: string;
}

/** Milliseconds since the epoch from Xero's `/Date(1539993600000+0000)/`, or an ISO 8601 string. */
export function xeroTime(value: string | undefined): number | null {
  if (!value) return null;
  const ms = /^\/Date\((-?\d{1,15})([+-]\d{4})?\)\/$/.exec(value);
  if (ms) return Number(ms[1]);
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  // The `…String` twins are UTC without a zone (`2018-11-08T15:01:21`).
  const parsed = Date.parse(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}${value.includes('T') ? '' : 'T00:00:00'}Z`);
  return Number.isNaN(parsed) ? null : parsed;
}
const isoTime = (value: string | undefined) => {
  const ms = xeroTime(value);
  return ms === null ? null : new Date(ms).toISOString();
};
/** A date-only field: the ISO twin's date when present, else the UTC date of the epoch value. */
const day = (value: string | undefined, isoTwin?: string) => {
  if (isoTwin && /^\d{4}-\d{2}-\d{2}/.test(isoTwin)) return isoTwin.slice(0, 10);
  return isoTime(value)?.slice(0, 10) ?? null;
};

/** Amounts arrive as JSON numbers (some as strings); they are read back to decimal strings exactly as written. */
function decimalString(value: number | string | undefined): string | null {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.trim();
  return /^-?\d+(\.\d+)?$/.test(text) ? text : null;
}

const locator = (tenantId: string, resource: string, id: string) => ({ kind: 'provider_record' as const, system: XERO_PROVIDER, site: tenantId, resource, id });

/** The organisation, normalized like every ledger company. The tax number is kept as its last four characters only. */
export function normalizeOrganisation(tenantId: string, body: string, responseKey: string): NormalizedEvidence {
  const parsed = JSON.parse(body) as { Organisations?: XeroOrganisation[] };
  const org = parsed.Organisations?.[0];
  if (!org) throw new XeroError('MALFORMED', 'Organisations missing from the response');
  const taxId = (org.TaxNumber || org.EmployerIdentificationNumber || '').replaceAll(/[^0-9A-Za-z]/g, '');
  const created = isoTime(org.CreatedDateUTC);
  const canonical = {
    company_name: org.Name ?? null,
    legal_name: org.LegalName ?? null,
    created_on: created?.slice(0, 10) ?? null,
    tax_id_last4: taxId ? taxId.slice(-4) : null,
    country: org.CountryCode ?? null,
    record_created_at: created,
  };
  return {
    evidenceType: LEDGER_COMPANY_EVIDENCE,
    sourceSystem: XERO_PROVIDER,
    sourceRecordId: `company:${tenantId}`,
    observedAt: created,
    canonical,
    locator: locator(tenantId, 'Organisation', tenantId),
    quote: JSON.stringify(canonical),
    responseKey,
  };
}

/** One page, normalized; records without an id, date or amount are reported, never filled. */
export function normalizeXeroPage(tenantId: string, entity: XeroEntity, body: string, responseKey: string): { records: NormalizedEvidence[]; count: number; skipped: number; invoices: { id: string; updatedAt: string | null }[] } {
  const parsed = JSON.parse(body) as Record<string, unknown>;
  const rows = parsed[entity];
  if (!Array.isArray(rows)) throw new XeroError('MALFORMED', `${entity} missing from the response`);
  const records: NormalizedEvidence[] = [];
  const invoices: { id: string; updatedAt: string | null }[] = [];
  let skipped = 0;
  for (const row of rows as (XeroInvoice & XeroPayment)[]) {
    const isInvoice = entity === 'Invoices';
    const id = isInvoice ? row.InvoiceID : row.PaymentID;
    const amount = decimalString(isInvoice ? row.Total : row.Amount);
    const txnDate = day(row.Date, isInvoice ? row.DateString : undefined);
    const contact = isInvoice ? row.Contact : row.Invoice?.Contact;
    if (!id || !amount || !txnDate) {
      skipped += 1;
      continue;
    }
    const updatedAt = isoTime(row.UpdatedDateUTC);
    const canonical = {
      kind: isInvoice ? 'INVOICE' : 'PAYMENT',
      record_id: id,
      doc_number: (isInvoice ? row.InvoiceNumber : row.Reference) || null,
      customer_ref: contact?.ContactID ?? null,
      customer_name: contact?.Name ?? null,
      txn_date: txnDate,
      // Xero states no record-created time on invoices or payments (verified absent, ADR 0078 §8).
      created_at: null,
      updated_at: updatedAt,
      amount,
      currency: (isInvoice ? row.CurrencyCode : row.Invoice?.CurrencyCode) ?? null,
      voided: row.Status === 'VOIDED' || row.Status === 'DELETED' ? 'true' : 'false',
    };
    if (isInvoice) invoices.push({ id, updatedAt });
    records.push({
      evidenceType: LEDGER_TRANSACTION_EVIDENCE,
      sourceSystem: XERO_PROVIDER,
      sourceRecordId: `${entity}:${id}`,
      observedAt: updatedAt,
      canonical,
      locator: locator(tenantId, entity, id),
      quote: JSON.stringify(canonical),
      responseKey,
    });
  }
  return { records, count: rows.length, skipped, invoices };
}

/**
 * An invoice's history, one record per entry. Only what changed and when are kept: `User` names a person
 * (rule 7) and `Details` is free text, so both stay in the encrypted response body only.
 */
export function normalizeInvoiceHistory(tenantId: string, invoiceId: string, body: string, responseKey: string): NormalizedEvidence[] {
  const parsed = JSON.parse(body) as { HistoryRecords?: XeroHistoryRecord[] };
  if (!Array.isArray(parsed.HistoryRecords)) throw new XeroError('MALFORMED', 'HistoryRecords missing from the response');
  return parsed.HistoryRecords.flatMap((entry, index) => {
    const at = isoTime(entry.DateUTC) ?? isoTime(entry.DateUTCString);
    if (!at) return [];
    const canonical = { kind: 'INVOICE_HISTORY', record_id: invoiceId, changes: entry.Changes ?? null, changed_at: at };
    return [
      {
        evidenceType: LEDGER_HISTORY_EVIDENCE,
        sourceSystem: XERO_PROVIDER,
        sourceRecordId: `Invoices:${invoiceId}:history:${at}:${index}`,
        observedAt: at,
        canonical,
        locator: locator(tenantId, 'Invoices/History', invoiceId),
        quote: JSON.stringify(canonical),
        responseKey,
      },
    ];
  });
}

/** The invoices whose history a pull reads: the most recently changed first, then by id, so a re-run reads the same ones. */
export function historyTargets(invoices: readonly { id: string; updatedAt: string | null }[]): string[] {
  return [...invoices]
    .sort((a, b) => ((b.updatedAt ?? '') < (a.updatedAt ?? '') ? -1 : (b.updatedAt ?? '') > (a.updatedAt ?? '') ? 1 : a.id < b.id ? -1 : 1))
    .slice(0, XERO_HISTORY_MAX_PER_PULL)
    .map((invoice) => invoice.id);
}

/** The full pull: the organisation, every page of every entity, then the history of the invoices changed most recently. */
export async function pullXero(transport: XeroTransport): Promise<EvidencePull & { responses: readonly ProviderResponse[] }> {
  const responses: ProviderResponse[] = [];
  const record = (raw: RawResponse): string => {
    const key = `r${responses.length + 1}`;
    responses.push({ key, provider: XERO_PROVIDER, accountRef: transport.tenantId, endpoint: raw.endpoint, pulledAt: raw.pulledAt, requestId: raw.requestId, httpStatus: raw.httpStatus, bytes: Buffer.byteLength(raw.body, 'utf8'), sha256: sha256(raw.body), body: raw.body });
    return key;
  };
  const records: NormalizedEvidence[] = [];
  const issues: EvidencePull['issues'][number][] = [];
  const invoices: { id: string; updatedAt: string | null }[] = [];
  const org = await transport.organisation();
  records.push(normalizeOrganisation(transport.tenantId, org.body, record(org)));
  for (const entity of XERO_ENTITIES) {
    let skipped = 0;
    for (let page = 1; ; page += 1) {
      if (page > XERO_MAX_PAGES) {
        issues.push({ dataset: `xero:${entity}`, row: null, code: 'MISSING_FIELD', detail: `Stopped after ${XERO_MAX_PAGES} pages of ${entity}; later records were not read` });
        break;
      }
      const raw = await transport.page(entity, page);
      const read = normalizeXeroPage(transport.tenantId, entity, raw.body, record(raw));
      records.push(...read.records);
      invoices.push(...read.invoices);
      skipped += read.skipped;
      if (read.count < XERO_PAGE_SIZE) break;
    }
    if (skipped > 0) issues.push({ dataset: `xero:${entity}`, row: null, code: 'MISSING_FIELD', detail: `${skipped} ${entity} record(s) without an id, date or amount were left out` });
  }
  const targets = historyTargets(invoices);
  let historyRead = 0;
  for (const invoiceId of targets) {
    let raw: RawResponse;
    try {
      raw = await transport.invoiceHistory(invoiceId);
    } catch (error) {
      // Xero's per-minute allowance ends the history read, not the pull; the shortfall is reported below.
      if (error instanceof XeroError && error.code === 'RATE_LIMITED') break;
      throw error;
    }
    records.push(...normalizeInvoiceHistory(transport.tenantId, invoiceId, raw.body, record(raw)));
    historyRead += 1;
  }
  if (historyRead < invoices.length)
    issues.push({ dataset: 'xero:Invoices/History', row: null, code: 'MISSING_FIELD', detail: `History read for ${historyRead} of ${invoices.length} invoices (the most recently changed); the rest were not read in this pull` });
  return { records, issues, responses };
}

export function xeroSource(transport: XeroTransport): EvidenceSource {
  return { provider: XERO_PROVIDER, version: transport.version, pull: () => pullXero(transport) };
}
