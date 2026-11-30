import type { EvidencePull, EvidenceSource, NormalizedEvidence, ProviderResponse } from '@pactlab/domain';
import { LEDGER_COMPANY_EVIDENCE, LEDGER_TRANSACTION_EVIDENCE, sha256, type RawResponse } from './quickbooks';
import { LEDGER_HISTORY_EVIDENCE } from './xero';

/**
 * NetSuite, read server to server through SuiteQL over REST web services (T-200f, ADR 0078 §8).
 *
 * Verified in Oracle's NetSuite help (docs.oracle.com/en/cloud/saas/netsuite/ns-online-help, read 2026-11-29):
 * - SuiteQL is `POST https://<accountID>.suitetalk.api.netsuite.com/services/rest/query/v1/suiteql?limit=&offset=`
 *   with the query in the body as `q`, bound values as `params`, and "`Prefer: transient` is a required header"
 *   (section_157909186990); pages carry `items`, `count`, `hasMore`, `offset`, `totalResults`; 1000 a page,
 *   "the offset is divisible by the limit", and "a maximum of 100,000 results" (section_156414087576);
 * - `transaction` columns `id`, `type`, `tranid`, `trandate`, `postingperiod`, `status`, `entity`, and
 *   `BUILTIN.DF(...)` for a display value (N/query examples, section_158039627694); type codes are written
 *   like `'SalesOrd'` there;
 * - System Notes: "can't be edited by any user, script or app", record id `systemnote`; through SuiteQL "you
 *   must have the Administrator role, the Core Administrator Permissions, or the System Notes for Analytics
 *   and REST permission … [otherwise] you can only see system notes for changes you made yourself"; the
 *   NetSuite2.com `type` is numeric (chapter_158644279544, section_1500043125, subsect_96115732745), with
 *   values -1 Deleted, 1 Created, 2 Set, 3 Unset, 4 Changed (Oracle's NS_TO_NS2_OperationFieldValues.xlsx);
 *   and "Log System Notes on Updates Only" can mean no note is written when a transaction is created
 *   (section_N555355);
 * - no request-id response header is documented (section_156570709583), so `requestId` is null.
 *
 * **Not yet confirmed in Oracle's Records Catalog** (it needs a NetSuite login; T-200k confirms them in a
 * sandbox before live is enabled), taken from CData's published SuiteQL schema: `transaction.createddate`,
 * `lastmodifieddate`, `foreigntotal`, `currency`, `voided`; `subsidiary.name`, `legalname`, `federalidnumber`,
 * `country`, `parent`, `iselimination`; `currency.symbol`; `systemnote.recordid`, `recordtypeid`, `field`,
 * `date`; and the codes `CustInvc`, `CustPymt` and transaction record type `-30`. No NetSuite table states
 * when the account was created, so the company-age check is NOT_AVAILABLE on NetSuite; it is never inferred.
 */
export const NETSUITE_PROVIDER = 'netsuite';
/** NetSuite offers no read-only scope (ADR 0078 §8); access is the role the seller grants. Pactlab asks for REST web services only. */
export const NETSUITE_SCOPE = 'rest_webservices';
export const NETSUITE_SUITEQL_PATH = '/services/rest/query/v1/suiteql';
export const NETSUITE_PAGE_SIZE = 1000;
/** SuiteQL returns at most 100,000 rows to one query; 100 pages of 1000 reach all of them. */
export const NETSUITE_MAX_PAGES = 100;

/** Production `1234567`, sandbox `1234567_SB1`, release preview `1234567_RP`. */
const ACCOUNT_ID = /^\d{1,12}(_(SB\d{1,3}|RP))?$/i;

export class NetSuiteError extends Error {
  override readonly name = 'NetSuiteError';
  constructor(
    readonly code: 'UNAUTHORIZED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'MALFORMED' | 'NOT_ALLOWED',
    message: string,
  ) {
    super(message);
  }
}

export function isNetSuiteAccountId(value: unknown): value is string {
  return typeof value === 'string' && ACCOUNT_ID.test(value);
}

/** An account's own host label: lower case, the sandbox underscore as a hyphen (`1234567-sb1`). */
export function netSuiteHostLabel(accountId: string): string {
  if (!isNetSuiteAccountId(accountId)) throw new NetSuiteError('NOT_ALLOWED', 'Not a NetSuite account id');
  return accountId.toLowerCase().replace('_', '-');
}

// Dates are read through TO_CHAR so they never depend on the connecting user's date-format preference.
const DAY = (column: string) => `TO_CHAR(${column}, 'YYYY-MM-DD')`;
const TIME = (column: string) => `TO_CHAR(${column}, 'YYYY-MM-DD"T"HH24:MI:SS')`;
const transactionsOf = (type: 'CustInvc' | 'CustPymt') =>
  `SELECT t.id, t.tranid, ${DAY('t.trandate')} AS trandate, ${TIME('t.createddate')} AS createddate, ${TIME('t.lastmodifieddate')} AS lastmodifieddate, t.entity, BUILTIN.DF(t.entity) AS entityname, t.foreigntotal, c.symbol AS currency, t.voided FROM transaction t LEFT JOIN currency c ON c.id = t.currency WHERE t.type = '${type}' ORDER BY t.id`;

/**
 * Every query Pactlab ever sends, as constant text. SuiteQL is SELECT only, but it travels as a POST, so the
 * allowlist is the query itself: the live transport sends one of these by name and nothing else. System
 * notes are read without `name` (who made the change, rule 7) and without the old and new values.
 */
export const NETSUITE_QUERIES = {
  subsidiaries: `SELECT s.id, s.name, s.legalname, s.federalidnumber, s.country, s.parent FROM subsidiary s WHERE s.iselimination = 'F' ORDER BY s.id`,
  invoices: transactionsOf('CustInvc'),
  payments: transactionsOf('CustPymt'),
  invoiceNotes: `SELECT n.recordid, n.field, n.type, ${TIME('n.date')} AS noted_at FROM systemnote n WHERE n.recordtypeid = -30 AND n.recordid IN (SELECT t.id FROM transaction t WHERE t.type = 'CustInvc') ORDER BY n.date, n.recordid, n.field`,
} as const;
export type NetSuiteQuery = keyof typeof NETSUITE_QUERIES;
/** Read in this order after the subsidiaries. */
export const NETSUITE_ENTITIES = ['invoices', 'payments'] as const;
export type NetSuiteEntity = (typeof NETSUITE_ENTITIES)[number];

/** NetSuite2.com `systemnote.type` (Oracle's NS_TO_NS2_OperationFieldValues.xlsx). */
export const NETSUITE_NOTE_TYPES: Readonly<Record<string, string>> = { '-1': 'Deleted', '1': 'Created', '2': 'Set', '3': 'Unset', '4': 'Changed' };

/** Reads raw responses. Fixture and live implement it; normalization is shared. */
export interface NetSuiteTransport {
  readonly version: string;
  /** The NetSuite account id (`company` on the consent redirect). */
  readonly accountId: string;
  /** One page of one allowlisted query; `page` counts from 1. */
  query(name: NetSuiteQuery, page: number): Promise<RawResponse>;
}

type Row = Record<string, unknown>;
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : null);

/** A SuiteQL page: its rows and whether there are more. */
export function suiteQlPage(body: string): { items: Row[]; hasMore: boolean } {
  const parsed = JSON.parse(body) as { items?: unknown; hasMore?: unknown };
  if (!Array.isArray(parsed.items) || typeof parsed.hasMore !== 'boolean') throw new NetSuiteError('MALFORMED', 'items or hasMore missing from the SuiteQL response');
  return { items: parsed.items as Row[], hasMore: parsed.hasMore };
}

/** Amounts arrive as JSON numbers or strings; they are read back to decimal strings exactly as written. */
function decimalString(value: unknown): string | null {
  const raw = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : typeof value === 'string' ? value.trim() : '';
  return /^-?\d+(\.\d+)?$/.test(raw) ? raw : null;
}
const day = (value: unknown) => {
  const raw = text(value);
  return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
};
/**
 * A `TO_CHAR` time, read as UTC. NetSuite states it in the account's time zone (not confirmed); the error is
 * at most a day, far inside the posting-lag windows (14 and 60 days).
 */
const isoTime = (value: unknown) => {
  const raw = text(value);
  if (!raw || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(raw)) return null;
  const parsed = Date.parse(`${raw}Z`);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
};
const truthy = (value: unknown) => value === true || value === 'T' || value === 't' || value === 'true';

const locator = (accountId: string, resource: string, id: string) => ({ kind: 'provider_record' as const, system: NETSUITE_PROVIDER, site: accountId, resource, id });

/**
 * The company, from the top-level subsidiary (no parent; the first by id). NetSuite states no account
 * creation date, so `created_on` is null. The federal id is kept as its last four characters only.
 */
export function normalizeSubsidiaries(accountId: string, body: string, responseKey: string): { record: NormalizedEvidence; others: number } {
  const { items } = suiteQlPage(body);
  const root = items.find((row) => text(row['parent']) === null) ?? items[0];
  if (!root || !text(root['id'])) throw new NetSuiteError('MALFORMED', 'No subsidiary in the response');
  const taxId = (text(root['federalidnumber']) ?? '').replaceAll(/[^0-9A-Za-z]/g, '');
  const canonical = {
    company_name: text(root['name']),
    legal_name: text(root['legalname']),
    // Verified absent: no NetSuite table states when the account was created (ADR 0078 §8).
    created_on: null,
    tax_id_last4: taxId ? taxId.slice(-4) : null,
    country: text(root['country']),
    record_created_at: null,
  };
  return {
    record: {
      evidenceType: LEDGER_COMPANY_EVIDENCE,
      sourceSystem: NETSUITE_PROVIDER,
      sourceRecordId: `company:${accountId}`,
      observedAt: null,
      canonical,
      locator: locator(accountId, 'subsidiary', text(root['id']) as string),
      quote: JSON.stringify(canonical),
      responseKey,
    },
    others: items.length - 1,
  };
}

/** One page of invoices or payments, normalized; rows without an id, date or amount are reported, never filled. */
export function normalizeNetSuitePage(accountId: string, entity: NetSuiteEntity, body: string, responseKey: string): { records: NormalizedEvidence[]; hasMore: boolean; skipped: number } {
  const { items, hasMore } = suiteQlPage(body);
  const records: NormalizedEvidence[] = [];
  let skipped = 0;
  for (const row of items) {
    const id = text(row['id']);
    const amount = decimalString(row['foreigntotal']);
    const txnDate = day(row['trandate']);
    if (!id || !amount || !txnDate) {
      skipped += 1;
      continue;
    }
    const createdAt = isoTime(row['createddate']);
    const canonical = {
      kind: entity === 'invoices' ? 'INVOICE' : 'PAYMENT',
      record_id: id,
      doc_number: text(row['tranid']),
      customer_ref: text(row['entity']),
      customer_name: text(row['entityname']),
      txn_date: txnDate,
      created_at: createdAt,
      updated_at: isoTime(row['lastmodifieddate']),
      amount,
      currency: text(row['currency']),
      voided: truthy(row['voided']) ? 'true' : 'false',
    };
    records.push({
      evidenceType: LEDGER_TRANSACTION_EVIDENCE,
      sourceSystem: NETSUITE_PROVIDER,
      sourceRecordId: `transaction:${id}`,
      observedAt: createdAt,
      canonical,
      locator: locator(accountId, 'transaction', id),
      quote: JSON.stringify(canonical),
      responseKey,
    });
  }
  return { records, hasMore, skipped };
}

/** One page of invoice system notes: what changed (the operation and the field) and when, never who or the values. */
export function normalizeSystemNotes(accountId: string, body: string, responseKey: string, offset: number): { records: NormalizedEvidence[]; hasMore: boolean } {
  const { items, hasMore } = suiteQlPage(body);
  const records = items.flatMap((row, index): NormalizedEvidence[] => {
    const recordId = text(row['recordid']);
    const at = isoTime(row['noted_at']);
    if (!recordId || !at) return [];
    const operation = NETSUITE_NOTE_TYPES[text(row['type']) ?? ''] ?? null;
    const canonical = { kind: 'INVOICE_HISTORY', record_id: recordId, changes: operation, field: text(row['field']), changed_at: at };
    return [
      {
        evidenceType: LEDGER_HISTORY_EVIDENCE,
        sourceSystem: NETSUITE_PROVIDER,
        sourceRecordId: `transaction:${recordId}:note:${at}:${offset + index}`,
        observedAt: at,
        canonical,
        locator: locator(accountId, 'systemnote', recordId),
        quote: JSON.stringify(canonical),
        responseKey,
      },
    ];
  });
  return { records, hasMore };
}

/** The full pull: the subsidiaries, every page of invoices and payments, then the invoices' system notes. */
export async function pullNetSuite(transport: NetSuiteTransport): Promise<EvidencePull & { responses: readonly ProviderResponse[] }> {
  const responses: ProviderResponse[] = [];
  const record = (raw: RawResponse): string => {
    const key = `r${responses.length + 1}`;
    responses.push({ key, provider: NETSUITE_PROVIDER, accountRef: transport.accountId, endpoint: raw.endpoint, pulledAt: raw.pulledAt, requestId: raw.requestId, httpStatus: raw.httpStatus, bytes: Buffer.byteLength(raw.body, 'utf8'), sha256: sha256(raw.body), body: raw.body });
    return key;
  };
  const records: NormalizedEvidence[] = [];
  const issues: EvidencePull['issues'][number][] = [];
  const stopped = (dataset: string) => issues.push({ dataset, row: null, code: 'MISSING_FIELD', detail: `Stopped after ${NETSUITE_MAX_PAGES} pages (SuiteQL's 100,000-row limit); later records were not read` });

  const subsidiaries = await transport.query('subsidiaries', 1);
  const company = normalizeSubsidiaries(transport.accountId, subsidiaries.body, record(subsidiaries));
  records.push(company.record);
  if (company.others > 0) issues.push({ dataset: 'netsuite:subsidiary', row: null, code: 'MISSING_FIELD', detail: `${company.others} other subsidiar${company.others === 1 ? 'y was' : 'ies were'} read; only the top-level subsidiary's name is compared with the target` });

  for (const entity of NETSUITE_ENTITIES) {
    let skipped = 0;
    for (let page = 1; ; page += 1) {
      if (page > NETSUITE_MAX_PAGES) {
        stopped(`netsuite:${entity}`);
        break;
      }
      const raw = await transport.query(entity, page);
      const read = normalizeNetSuitePage(transport.accountId, entity, raw.body, record(raw));
      records.push(...read.records);
      skipped += read.skipped;
      if (!read.hasMore) break;
    }
    if (skipped > 0) issues.push({ dataset: `netsuite:${entity}`, row: null, code: 'MISSING_FIELD', detail: `${skipped} ${entity} record(s) without an id, date or amount were left out` });
  }

  let notes = 0;
  for (let page = 1; ; page += 1) {
    if (page > NETSUITE_MAX_PAGES) {
      stopped('netsuite:systemnote');
      break;
    }
    const raw = await transport.query('invoiceNotes', page);
    const read = normalizeSystemNotes(transport.accountId, raw.body, record(raw), (page - 1) * NETSUITE_PAGE_SIZE);
    records.push(...read.records);
    notes += read.records.length;
    if (!read.hasMore) break;
  }
  // An empty trail is not proof of no edits: without the permission NetSuite returns only the integration user's own changes.
  if (notes === 0)
    issues.push({ dataset: 'netsuite:systemnote', row: null, code: 'PERMISSION_DENIED', detail: "No system notes were returned for invoices. The role may lack 'System Notes for Analytics and REST', so no edit trail was read" });
  return { records, issues, responses };
}

export function netSuiteSource(transport: NetSuiteTransport): EvidenceSource {
  return { provider: NETSUITE_PROVIDER, version: transport.version, pull: () => pullNetSuite(transport) };
}
