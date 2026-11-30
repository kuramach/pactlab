import { createHash, createHmac } from 'node:crypto';
import type { EvidencePull, EvidenceSource, NormalizedEvidence, ProviderResponse } from '@pactlab/domain';

/**
 * The seller's business bank feed through Plaid (T-200d, ADR 0078 slice 2): Transactions and Identity,
 * never Auth, so Pactlab never receives an account or routing number. Every name below was read from
 * Plaid's API reference on 2026-11-29 (plaid.com/docs/api, /api/products/transactions, /api/products/identity,
 * /api/items, /api/link, /link/web):
 * - hosts `https://sandbox.plaid.com` and `https://production.plaid.com`; every call is a JSON POST, with
 *   `client_id` and `secret` in the body or the `PLAID-CLIENT-ID` / `PLAID-SECRET` headers (headers here);
 * - `request_id` on every response; errors carry `error_type`, `error_code`, `error_message`;
 * - `/identity/get` returns `accounts[]` (`account_id`, `mask` "last 2-4 alphanumeric characters", `name`,
 *   `official_name`, `type`, `subtype`, `balances.iso_currency_code`) with `owners[].names` (only names are
 *   guaranteed; phones, emails and addresses are dropped here, never stored);
 * - `/transactions/get` takes `access_token`, `start_date`, `end_date`, `options.count` (at most 500) and
 *   `options.offset`, and returns `transactions` and `total_transactions`; a transaction has
 *   `transaction_id`, `account_id`, `amount` ("positive values when money moves out of the account;
 *   negative values when money moves in"), `iso_currency_code`, `date`, `authorized_date`, `name`,
 *   `merchant_name` and `pending`; history reaches back at most 730 days (`days_requested`);
 * - `/item/remove` takes `access_token` and ends per-Item (Transactions) billing.
 * Pending transactions are left out: Plaid replaces them with posted ones under a new id.
 */
export const PLAID_PROVIDER = 'plaid';
export const PLAID_HOSTS = { production: 'production.plaid.com', sandbox: 'sandbox.plaid.com' } as const;
export type PlaidEnvironment = keyof typeof PLAID_HOSTS;
/** Requested in Link; never `auth`. */
export const PLAID_PRODUCTS = ['transactions', 'identity'] as const;
export const PLAID_PAGE_SIZE = 500;
/** Plaid serves at most 730 days of transactions. */
export const PLAID_HISTORY_DAYS = 730;
/** Plaid's answer pages run at most this deep before the pull stops and says so. */
const MAX_PAGES = 200;

export const BANK_ACCOUNT_EVIDENCE = 'bank.account';
export const BANK_TRANSACTION_EVIDENCE = 'bank.transaction';

export class PlaidError extends Error {
  override readonly name = 'PlaidError';
  constructor(
    readonly code: 'UNAUTHORIZED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'MALFORMED' | 'NOT_ALLOWED',
    message: string,
  ) {
    super(message);
  }
}

export const sha256Text = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The opaque key an account is stored under: an HMAC of Plaid's account id with a per-pact key, so the
 * stored rows hold the bank's mask and this key, never an identifier that leads back to the account.
 */
export function bankAccountKeyer(secret: string, scope: string): (accountId: string) => string {
  const key = createHmac('sha256', secret).update(`pactlab-bank-account-1:${scope}`).digest();
  return (accountId) => createHmac('sha256', key).update(accountId).digest('hex').slice(0, 32);
}

interface PlaidAccount {
  readonly account_id?: string;
  readonly mask?: string | null;
  readonly name?: string | null;
  readonly official_name?: string | null;
  readonly type?: string | null;
  readonly subtype?: string | null;
  readonly balances?: { readonly iso_currency_code?: string | null } | null;
  readonly owners?: readonly { readonly names?: readonly string[] }[];
}
interface PlaidTransaction {
  readonly transaction_id?: string;
  readonly account_id?: string;
  readonly amount?: number | string;
  readonly iso_currency_code?: string | null;
  readonly date?: string | null;
  readonly authorized_date?: string | null;
  readonly name?: string | null;
  readonly merchant_name?: string | null;
  readonly pending?: boolean;
}

/** Amounts arrive as JSON numbers; they are read back to decimal strings exactly as written. */
function decimalString(value: number | string | undefined): string | null {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.trim();
  return /^-?\d+(\.\d+)?$/.test(text) ? text : null;
}
const day = (value: string | null | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
/** Only the mask's own characters: Plaid documents 2–4 alphanumerics. */
const maskOf = (value: string | null | undefined) => (value && /^[0-9A-Za-z]{2,4}$/.test(value) ? value : null);

/** Accounts and their owners' names, normalized. No account id, phone, email or address is kept. */
export function normalizeIdentity(itemRef: string, body: string, responseKey: string, accountKey: (accountId: string) => string): NormalizedEvidence[] {
  const parsed = JSON.parse(body) as { accounts?: PlaidAccount[] };
  if (!Array.isArray(parsed.accounts)) throw new PlaidError('MALFORMED', 'accounts missing from the identity response');
  return parsed.accounts.flatMap((account) => {
    if (!account.account_id) return [];
    const key = accountKey(account.account_id);
    const owners = [...new Set((account.owners ?? []).flatMap((owner) => owner.names ?? []).map((n) => n.trim()).filter(Boolean))];
    const canonical = {
      account_key: key,
      mask: maskOf(account.mask),
      name: account.name ?? null,
      official_name: account.official_name ?? null,
      type: account.type ?? null,
      subtype: account.subtype ?? null,
      currency: account.balances?.iso_currency_code ?? null,
      owner_names: owners.length ? owners.slice(0, 10).join('; ') : null,
    };
    return [
      {
        evidenceType: BANK_ACCOUNT_EVIDENCE,
        sourceSystem: PLAID_PROVIDER,
        sourceRecordId: `account:${key}`,
        observedAt: null,
        canonical,
        locator: { kind: 'provider_record', system: PLAID_PROVIDER, site: itemRef, resource: 'account', id: key },
        quote: JSON.stringify(canonical),
        responseKey,
      },
    ];
  });
}

/** One transactions page, normalized. Pending ones, and ones without an id, date or amount, are left out and counted. */
export function normalizeTransactionsPage(
  itemRef: string,
  body: string,
  responseKey: string,
  accountKey: (accountId: string) => string,
): { records: NormalizedEvidence[]; count: number; total: number; skipped: number; pending: number } {
  const parsed = JSON.parse(body) as { transactions?: PlaidTransaction[]; total_transactions?: number };
  if (!Array.isArray(parsed.transactions) || typeof parsed.total_transactions !== 'number') throw new PlaidError('MALFORMED', 'transactions missing from the response');
  const records: NormalizedEvidence[] = [];
  let skipped = 0;
  let pending = 0;
  for (const row of parsed.transactions) {
    if (row.pending === true) {
      pending += 1;
      continue;
    }
    const amount = decimalString(row.amount);
    const date = day(row.date);
    if (!row.transaction_id || !row.account_id || !amount || !date) {
      skipped += 1;
      continue;
    }
    // Plaid: positive is money out, negative money in. Stored as a direction and an amount without a sign.
    const inflow = amount.startsWith('-');
    const canonical = {
      record_id: row.transaction_id,
      account_key: accountKey(row.account_id),
      direction: inflow ? 'IN' : 'OUT',
      amount: inflow ? amount.slice(1) : amount,
      currency: row.iso_currency_code ?? null,
      date,
      authorized_date: day(row.authorized_date),
      counterparty: (row.merchant_name ?? row.name ?? '').trim().slice(0, 120) || null,
    };
    records.push({
      evidenceType: BANK_TRANSACTION_EVIDENCE,
      sourceSystem: PLAID_PROVIDER,
      sourceRecordId: `transaction:${row.transaction_id}`,
      observedAt: null,
      canonical,
      locator: { kind: 'provider_record', system: PLAID_PROVIDER, site: itemRef, resource: 'transaction', id: row.transaction_id },
      quote: JSON.stringify(canonical),
      responseKey,
    });
  }
  return { records, count: parsed.transactions.length, total: parsed.total_transactions, skipped, pending };
}

export interface PlaidRawResponse {
  readonly endpoint: string;
  readonly httpStatus: number;
  readonly requestId: string | null;
  readonly body: string;
  readonly pulledAt: string;
}

/** Reads raw responses. Fixture and live implement it; normalization is shared. */
export interface PlaidTransport {
  readonly version: string;
  /** Plaid's Item id: the provider account a verified connection names. */
  readonly itemRef: string;
  identity(): Promise<PlaidRawResponse>;
  transactions(startDate: string, endDate: string, offset: number): Promise<PlaidRawResponse>;
}

/** The window a pull reads: Plaid's full history, to the day before `now`. */
export function plaidWindow(now: Date): { startDate: string; endDate: string } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(end.getTime() - (PLAID_HISTORY_DAYS - 1) * 86_400_000);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

/** Accounts and owners, then every page of transactions. Each record names the response it came from. */
export async function pullPlaid(
  transport: PlaidTransport,
  options: { readonly accountKey: (accountId: string) => string; readonly now: Date },
): Promise<EvidencePull & { responses: readonly ProviderResponse[] }> {
  const responses: ProviderResponse[] = [];
  const record = (raw: PlaidRawResponse): string => {
    const key = `r${responses.length + 1}`;
    responses.push({ key, provider: PLAID_PROVIDER, accountRef: transport.itemRef, endpoint: raw.endpoint, pulledAt: raw.pulledAt, requestId: raw.requestId, httpStatus: raw.httpStatus, bytes: Buffer.byteLength(raw.body, 'utf8'), sha256: sha256Text(raw.body), body: raw.body });
    return key;
  };
  const records: NormalizedEvidence[] = [];
  const issues: EvidencePull['issues'][number][] = [];
  const identity = await transport.identity();
  records.push(...normalizeIdentity(transport.itemRef, identity.body, record(identity), options.accountKey));
  const { startDate, endDate } = plaidWindow(options.now);
  let offset = 0;
  let skipped = 0;
  let pending = 0;
  for (let pages = 0; ; pages += 1) {
    if (pages >= MAX_PAGES) {
      issues.push({ dataset: 'plaid:transactions', row: null, code: 'INVALID_VALUE', detail: `Stopped after ${MAX_PAGES} pages of transactions` });
      break;
    }
    const raw = await transport.transactions(startDate, endDate, offset);
    const page = normalizeTransactionsPage(transport.itemRef, raw.body, record(raw), options.accountKey);
    records.push(...page.records);
    skipped += page.skipped;
    pending += page.pending;
    offset += page.count;
    if (page.count === 0 || offset >= page.total) break;
  }
  if (skipped > 0) issues.push({ dataset: 'plaid:transactions', row: null, code: 'MISSING_FIELD', detail: `${skipped} transaction(s) without an id, date or amount were left out` });
  if (pending > 0) issues.push({ dataset: 'plaid:transactions', row: null, code: 'MISSING_FIELD', detail: `${pending} pending transaction(s) were left out until they post` });
  return { records, issues, responses };
}

export function plaidSource(transport: PlaidTransport, options: { readonly accountKey: (accountId: string) => string; readonly now: () => Date }): EvidenceSource {
  return { provider: PLAID_PROVIDER, version: transport.version, pull: () => pullPlaid(transport, { accountKey: options.accountKey, now: options.now() }) };
}
