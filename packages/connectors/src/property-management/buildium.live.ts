import type { EvidencePull, EvidenceSource, NormalizedEvidence, ProviderResponse, SourceIssue } from '@pactlab/domain';
import { BUILDIUM_PROVIDER } from './buildium.fixture';
import {
  PM_BANK_DEPOSIT_EVIDENCE,
  PM_DELINQUENCY_EVIDENCE,
  PM_LEASE_EVIDENCE,
  PM_LEDGER_ENTRY_EVIDENCE,
  PM_PROPERTY_EVIDENCE,
  PM_RENT_ROLL_EVIDENCE,
  PM_T12_EVIDENCE,
  PropertyManagementError,
  pmDay,
  pmDecimal,
  pmRecord,
  pmSha256,
  pmText,
  pmTime,
} from './records';

/**
 * Live Buildium reads (T-201b, ADR 0078 §8). Verified 2026-12-01 against Buildium's OpenAPI document ("Open API,
 * powered by Buildium", OpenAPI 3.0.0, v1) as published through LeadSimple/buildium `bin/swagger.json`
 * (SHA-256 cea106c2…3ea1), which states it is generated from Buildium's OpenAPI:
 * - server `https://api.buildium.com`; every request sends `x-buildium-client-id` and `x-buildium-client-secret`;
 * - lists page with `offset` (zero-based) and `limit` (1–1000, default 50) and return `X-Total-Count`;
 * - 401 "The API key couldn't be authorized", 403 "The supplied credentials don't have permissions";
 * - no rate limit, no 429 and no request id header are documented: a 429 or 503 is still backed off and retried,
 *   and the request id is recorded as null.
 * GET only, to `api.buildium.com`, on a closed list of paths and query names; redirects are never followed.
 */
export const BUILDIUM_API_HOST = 'api.buildium.com';
export const BUILDIUM_LIVE_VERSION = 'buildium-live-1';
export const BUILDIUM_PAGE_LIMIT = 1000;
/** Requests one pull may make; beyond it the pull stops and says so (a large portfolio is read in part). */
export const BUILDIUM_MAX_REQUESTS = 3000;
/** Months of ledger, deposits and books read back from the pull's month. */
export const BUILDIUM_LEDGER_MONTHS = 24;
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const RETRIES = 4;
const MAX_WAIT_MS = 60_000;
/** GL account ids per general-ledger request (they travel as repeated query parameters). */
const GL_IDS_PER_REQUEST = 50;

/** The only paths Pactlab reads, each with the query names it may send. Anything else is refused before a request. */
export const BUILDIUM_PATHS: readonly { readonly pattern: RegExp; readonly query: readonly string[] }[] = [
  { pattern: /^\/v1\/administration\/account$/, query: [] },
  { pattern: /^\/v1\/rentals$/, query: ['offset', 'limit'] },
  { pattern: /^\/v1\/rentals\/units$/, query: ['offset', 'limit'] },
  { pattern: /^\/v1\/leases$/, query: ['offset', 'limit', 'leasestatuses'] },
  { pattern: /^\/v1\/leases\/\d{1,12}\/transactions$/, query: ['offset', 'limit', 'transactiondatefrom', 'transactiondateto'] },
  { pattern: /^\/v1\/leases\/\d{1,12}\/rent$/, query: ['offset', 'limit'] },
  { pattern: /^\/v1\/leases\/outstandingbalances$/, query: ['offset', 'limit'] },
  { pattern: /^\/v1\/glaccounts$/, query: ['offset', 'limit'] },
  { pattern: /^\/v1\/generalledger$/, query: ['offset', 'limit', 'accountingbasis', 'entitytype', 'entityid', 'glaccountids', 'startdate', 'enddate'] },
  { pattern: /^\/v1\/bankaccounts$/, query: ['offset', 'limit'] },
  { pattern: /^\/v1\/bankaccounts\/\d{1,12}\/deposits$/, query: ['offset', 'limit', 'startdate', 'enddate'] },
];

/** The seller's read-only API key: a client ID and a secret. Kept only in the credential store. */
export interface BuildiumKey {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** Shapes a key must have before it is sent anywhere (Buildium does not publish a format; printable, no spaces). */
export function isBuildiumKey(value: unknown): value is BuildiumKey {
  if (!value || typeof value !== 'object') return false;
  const { clientId, clientSecret } = value as Record<string, unknown>;
  const ok = (s: unknown) => typeof s === 'string' && /^[\x21-\x7e]{4,200}$/.test(s);
  return ok(clientId) && ok(clientSecret);
}

export interface BuildiumLiveOptions {
  readonly key: BuildiumKey;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
  /** Waits between retries; tests pass one that does not sleep. */
  readonly sleep?: (ms: number) => Promise<void>;
  readonly maxRequests?: number;
}

interface BuildiumResponse {
  readonly endpoint: string;
  readonly httpStatus: number;
  readonly body: string;
  readonly total: number | null;
  readonly pulledAt: string;
}

/** The plain-words message for a refused key, shown to the seller as it is. */
export const BUILDIUM_MESSAGES = {
  UNAUTHORIZED:
    'Buildium did not accept this client ID and secret. Check both were copied in full from Settings → Developer Tools, and that the key has not been deleted.',
  FORBIDDEN:
    'Buildium accepted the key but it cannot read everything Pactlab needs. Give the key View access to Administration (account information), Rentals (properties and units, leases, lease transactions, outstanding balances) and Accounting (bank accounts, general ledger accounts and transactions).',
  RATE_LIMITED: 'Buildium asked Pactlab to slow down. Nothing was lost; try again in a few minutes.',
  UNAVAILABLE: 'Buildium could not be reached. Nothing changed; try again in a minute.',
} as const;

/** One Buildium HTTP client per pull: GET only, the closed path list, timeouts, backoff on 429 and 503. */
export class BuildiumClient {
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxRequests: number;
  private made = 0;
  readonly responses: ProviderResponse[] = [];

  constructor(
    private readonly options: BuildiumLiveOptions,
    private readonly accountRef: string,
  ) {
    if (!isBuildiumKey(options.key)) throw new PropertyManagementError('NOT_ALLOWED', 'Not a Buildium client ID and secret');
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.maxRequests = options.maxRequests ?? BUILDIUM_MAX_REQUESTS;
  }

  get requestsMade(): number {
    return this.made;
  }
  get exhausted(): boolean {
    return this.made >= this.maxRequests;
  }

  /** One GET; the response is recorded (endpoint, time, status, bytes, SHA-256) and its key returned with the body. */
  async get(path: string, query: Readonly<Record<string, string | readonly string[]>> = {}): Promise<BuildiumResponse & { readonly key: string }> {
    const url = buildiumUrl(path, query);
    if (this.exhausted) throw new PropertyManagementError('NOT_ALLOWED', 'The pull reached its request limit');
    for (let attempt = 1; ; attempt += 1) {
      this.made += 1;
      const pulledAt = this.now().toISOString();
      let response: Response;
      try {
        response = await this.fetcher(url, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
          // The key travels only in these headers: never in the URL, the recorded endpoint or a message.
          headers: { Accept: 'application/json', 'x-buildium-client-id': this.options.key.clientId, 'x-buildium-client-secret': this.options.key.clientSecret },
        });
      } catch {
        if (attempt < RETRIES && !this.exhausted) {
          await this.sleep(backoff(attempt, null));
          continue;
        }
        throw new PropertyManagementError('UNAVAILABLE', BUILDIUM_MESSAGES.UNAVAILABLE);
      }
      if (response.status === 401) throw new PropertyManagementError('UNAUTHORIZED', BUILDIUM_MESSAGES.UNAUTHORIZED);
      if (response.status === 403) throw new PropertyManagementError('FORBIDDEN', BUILDIUM_MESSAGES.FORBIDDEN);
      if (response.status === 429 || response.status === 503) {
        if (attempt < RETRIES && !this.exhausted) {
          await this.sleep(backoff(attempt, response.headers.get('retry-after')));
          continue;
        }
        throw new PropertyManagementError(response.status === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE', response.status === 429 ? BUILDIUM_MESSAGES.RATE_LIMITED : BUILDIUM_MESSAGES.UNAVAILABLE);
      }
      if (response.status !== 200) throw new PropertyManagementError('UNAVAILABLE', `Buildium answered ${response.status}`);
      const body = await response.text();
      const bytes = Buffer.byteLength(body, 'utf8');
      if (bytes > MAX_BODY_BYTES) throw new PropertyManagementError('MALFORMED', 'Buildium response too large');
      const totalHeader = response.headers.get('x-total-count');
      const total = totalHeader !== null && /^\d{1,9}$/.test(totalHeader) ? Number(totalHeader) : null;
      const endpoint = `${url.pathname}${url.search}`;
      const key = `r${this.responses.length + 1}`;
      // Tenant data is people data (rule 7): the body is hashed here and never retained by the API (T-201).
      this.responses.push({ key, provider: BUILDIUM_PROVIDER, accountRef: this.accountRef, endpoint, pulledAt, requestId: null, httpStatus: 200, bytes, sha256: pmSha256(body), body });
      return { key, endpoint, httpStatus: 200, body, total, pulledAt };
    }
  }

  /** Every page of a list, `limit` 1000, until `X-Total-Count` (or a short page) says it is done, within the request cap. */
  async all(path: string, query: Readonly<Record<string, string | readonly string[]>> = {}): Promise<{ readonly items: readonly { readonly item: Record<string, unknown>; readonly key: string }[]; readonly complete: boolean }> {
    const items: { item: Record<string, unknown>; key: string }[] = [];
    for (let offset = 0; ; offset += BUILDIUM_PAGE_LIMIT) {
      if (this.exhausted) return { items, complete: false };
      const page = await this.get(path, { ...query, offset: String(offset), limit: String(BUILDIUM_PAGE_LIMIT) });
      const rows = parseArray(page.body);
      for (const item of rows) items.push({ item, key: page.key });
      const done = page.total !== null ? offset + rows.length >= page.total : rows.length < BUILDIUM_PAGE_LIMIT;
      if (done || rows.length === 0) return { items, complete: true };
    }
  }
}

/** The request URL, refused unless its path and every query name are on the closed list. */
export function buildiumUrl(path: string, query: Readonly<Record<string, string | readonly string[]>> = {}): URL {
  const allowed = BUILDIUM_PATHS.find((entry) => entry.pattern.test(path));
  if (!allowed) throw new PropertyManagementError('NOT_ALLOWED', 'Refused a Buildium path outside the closed list');
  const url = new URL(`https://${BUILDIUM_API_HOST}${path}`);
  for (const [name, value] of Object.entries(query)) {
    if (!allowed.query.includes(name)) throw new PropertyManagementError('NOT_ALLOWED', `Refused the query parameter ${name}`);
    for (const one of typeof value === 'string' ? [value] : value) {
      if (!/^[A-Za-z0-9\-:]{1,40}$/.test(one)) throw new PropertyManagementError('NOT_ALLOWED', `Refused the value of ${name}`);
      url.searchParams.append(name, one);
    }
  }
  if (url.protocol !== 'https:' || url.host !== BUILDIUM_API_HOST || url.pathname !== path) throw new PropertyManagementError('NOT_ALLOWED', 'Refused a request outside the Buildium API');
  return url;
}

/** Exponential backoff from one second, or Buildium's own Retry-After (seconds), capped at a minute. */
export function backoff(attempt: number, retryAfter: string | null): number {
  if (retryAfter && /^\d{1,4}$/.test(retryAfter.trim())) return Math.min(Number(retryAfter.trim()) * 1000, MAX_WAIT_MS);
  return Math.min(1000 * 2 ** (attempt - 1), MAX_WAIT_MS);
}

function parseArray(body: string): Record<string, unknown>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new PropertyManagementError('MALFORMED', 'Buildium sent a response that is not JSON');
  }
  if (!Array.isArray(parsed)) throw new PropertyManagementError('MALFORMED', 'Buildium sent a list response that is not an array');
  return parsed.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object' && !Array.isArray(row));
}

function parseObject(body: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new PropertyManagementError('MALFORMED', 'Buildium sent a response that is not JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new PropertyManagementError('MALFORMED', 'Buildium sent an unexpected response');
  return parsed as Record<string, unknown>;
}

// ---------------------------------------------------------------- the cheap check

export interface BuildiumAccountCheck {
  /** Buildium's account id (`AccountInfoMessage.Id`): the connection's account reference. */
  readonly accountId: string;
  readonly companyName: string | null;
  /** Rental properties the key can read (`X-Total-Count` of `/v1/rentals`). */
  readonly properties: number | null;
}

/**
 * Checks a key at once with two cheap reads: the account (`GET /v1/administration/account`) and one rental
 * (`GET /v1/rentals?limit=1`, reading `X-Total-Count`). A 401 or 403 throws with the plain message for the seller.
 */
export async function checkBuildiumKey(options: BuildiumLiveOptions): Promise<BuildiumAccountCheck> {
  const client = new BuildiumClient({ ...options, maxRequests: 8 }, 'unknown');
  const account = parseObject((await client.get('/v1/administration/account')).body);
  const accountId = pmText(account['Id']);
  if (!accountId || !/^\d{1,12}$/.test(accountId)) throw new PropertyManagementError('MALFORMED', 'Buildium did not name the account');
  const rentals = await client.get('/v1/rentals', { offset: '0', limit: '1' });
  return { accountId, companyName: pmText(account['CompanyName']), properties: rentals.total };
}

// ---------------------------------------------------------------- the pull

const BEDROOMS: Readonly<Record<string, string>> = {
  Studio: 'Studio', OneBed: '1BR', TwoBed: '2BR', ThreeBed: '3BR', FourBed: '4BR', FiveBed: '5BR', SixBed: '6BR', SevenBed: '7BR', EightBed: '8BR', NineBedPlus: '9BR+',
};
const LEASE_STATUS: Readonly<Record<string, string>> = { Active: 'ACTIVE', Past: 'ENDED', Future: 'FUTURE' };
const id = (value: unknown) => {
  const text = pmText(value);
  return text && /^\d{1,12}$/.test(text) ? text : null;
};
const obj = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const arr = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(obj) : []);
const monthsBack = (pullDay: string, months: number) => {
  const y = Number(pullDay.slice(0, 4));
  const m = Number(pullDay.slice(5, 7)) - 1;
  const start = new Date(Date.UTC(y, m - (months - 1), 1));
  return start.toISOString().slice(0, 10);
};
const monthsBetween = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 7) <= to.slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) out.push(d.toISOString().slice(0, 7));
  return out;
};
const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
const abs = (value: string) => (value.startsWith('-') ? value.slice(1) : value);
/** Decimal strings summed in cents without floating point (Buildium amounts carry at most two places). */
function addMoney(a: string, b: string): string {
  const cents = (s: string) => {
    const negative = s.startsWith('-');
    const [whole = '0', fraction = ''] = (negative ? s.slice(1) : s).split('.');
    const value = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
    return negative ? -value : value;
  };
  const total = cents(a) + cents(b);
  const sign = total < 0n ? '-' : '';
  const magnitude = total < 0n ? -total : total;
  return `${sign}${magnitude / 100n}.${String(magnitude % 100n).padStart(2, '0')}`;
}

/**
 * The full pull, mapped onto T-201's records (the same shapes the fixture produces), so every check, triangulation
 * and disclosure reads it unchanged. Tenants keep a reference and a display name only (rule 7): Buildium's
 * email, phone, address, date of birth and tax id on a tenant are never read, and a bank account's number is never read.
 */
export async function pullBuildium(options: BuildiumLiveOptions, accountId: string): Promise<EvidencePull & { responses: readonly ProviderResponse[] }> {
  if (!/^\d{1,12}$/.test(accountId)) throw new PropertyManagementError('NOT_ALLOWED', 'A Buildium account id is digits only');
  const client = new BuildiumClient(options, accountId);
  const now = options.now ?? (() => new Date());
  const pullDay = now().toISOString().slice(0, 10);
  const from = monthsBack(pullDay, BUILDIUM_LEDGER_MONTHS);
  const records: NormalizedEvidence[] = [];
  const issues: SourceIssue[] = [];
  const add = (type: string, resource: string, ref: string, observedAt: string | null, canonical: Record<string, string | null>, key: string) =>
    records.push(pmRecord(BUILDIUM_PROVIDER, accountId, type, resource, ref, observedAt, canonical, key));
  const partly = (dataset: string, detail: string) => issues.push({ dataset: `buildium:${dataset}`, row: null, code: 'MISSING_RECORD_ID', detail });

  await client.get('/v1/administration/account');

  // Properties. Buildium states no date a property was added, so the "added late" check reads as not available.
  const rentals = await client.all('/v1/rentals');
  if (!rentals.complete) partly('properties', 'Not every property was read within the request limit');
  for (const { item, key } of rentals.items) {
    const ref = id(item['Id']);
    if (!ref) continue;
    add(PM_PROPERTY_EVIDENCE, 'properties', ref, null, { property_ref: ref, name: pmText(item['Name']), unit_count: pmDecimal(item['NumberUnits']), created_at: null }, key);
  }

  const units = await client.all('/v1/rentals/units');
  const leases = await client.all('/v1/leases');
  const balances = await client.all('/v1/leases/outstandingbalances');
  if (!units.complete || !leases.complete || !balances.complete) partly('rent-roll', 'Not every unit, lease or balance was read within the request limit');

  const balanceOf = new Map<string, Record<string, unknown>>();
  for (const { item } of balances.items) {
    const lease = id(item['LeaseId']);
    if (lease) balanceOf.set(lease, item);
  }
  const activeLeaseOfUnit = new Map<string, Record<string, unknown>>();
  for (const { item } of leases.items) {
    const unit = id(item['UnitId']);
    if (unit && item['LeaseStatus'] === 'Active') activeLeaseOfUnit.set(unit, item);
  }

  // The rent roll in the import target's own shape (MULTIFAMILY_RENT_ROLL), one row per unit.
  const unitOf = new Map<string, Record<string, unknown>>();
  for (const { item, key } of units.items) {
    const ref = id(item['Id']);
    if (!ref) continue;
    unitOf.set(ref, item);
    const lease = activeLeaseOfUnit.get(ref);
    const leaseRef = lease ? id(lease['Id']) : null;
    const balance = leaseRef ? balanceOf.get(leaseRef) : undefined;
    add(PM_RENT_ROLL_EVIDENCE, 'rent-roll', ref, pmDay(lease?.['LeaseFromDate']), {
      unit: pmText(item['UnitNumber']),
      building: pmText(item['BuildingName']),
      type: BEDROOMS[String(item['UnitBedrooms'])] ?? null,
      sqft: pmDecimal(item['UnitSize']),
      status: lease ? 'occupied' : 'vacant',
      lease_start: pmDay(lease?.['LeaseFromDate']),
      lease_end: pmDay(lease?.['LeaseToDate']),
      in_place_rent: (lease ? pmDecimal(obj(lease['AccountDetails'])['Rent']) : null) ?? '0',
      market_rent: pmDecimal(item['MarketRent']),
      balance_due: balance ? pmDecimal(balance['TotalBalance']) : lease ? '0' : '0',
      unit_ref: ref,
      property_ref: id(item['PropertyId']),
      lease_ref: leaseRef,
    }, key);
  }

  // Delinquency from Buildium's own aged balances: days past due is the start of the oldest bucket with a balance.
  for (const { item, key } of balances.items) {
    const unitRef = id(item['UnitId']);
    const total = pmDecimal(item['TotalBalance']);
    if (!unitRef || !total || !/[1-9]/.test(total) || total.startsWith('-')) continue;
    const bucket = (name: string) => /[1-9]/.test(pmDecimal(item[name]) ?? '0');
    const days = bucket('BalanceOver90Days') ? '91' : bucket('Balance61To90Days') ? '61' : bucket('Balance31To60Days') ? '31' : '0';
    const unit = unitOf.get(unitRef) ?? {};
    add(PM_DELINQUENCY_EVIDENCE, 'delinquency', unitRef, null, { unit: pmText(unit['UnitNumber']), building: pmText(unit['BuildingName']), balance_due: total, days_past_due: days, unit_ref: unitRef }, key);
  }

  // Leases, with the rent history of active ones (`/v1/leases/{id}/rent`) and the ledger of those in the window.
  for (const { item, key } of leases.items) {
    const ref = id(item['Id']);
    const start = pmDay(item['LeaseFromDate']);
    const rent = pmDecimal(obj(item['AccountDetails'])['Rent']);
    if (!ref || !start || rent === null) continue;
    const status = LEASE_STATUS[String(item['LeaseStatus'])] ?? null;
    let previousRent: string | null = null;
    let changedOn: string | null = null;
    if (status === 'ACTIVE' && !client.exhausted) {
      const history = (await client.all(`/v1/leases/${ref}/rent`)).items
        .map(({ item: row }) => ({ start: pmDay(row['StartDate']), amount: pmDecimal(row['TotalAmount']) }))
        .filter((row): row is { start: string; amount: string } => !!row.start && row.amount !== null)
        .sort((a, b) => a.start.localeCompare(b.start));
      const latest = history.at(-1);
      const before = history.at(-2);
      if (latest && before && latest.amount !== before.amount) {
        previousRent = before.amount;
        changedOn = latest.start;
      }
    }
    // Names only (rule 7): the first current tenant's first and last name; nothing else of the tenant is read.
    const tenant = arr(item['CurrentTenants'])[0] ?? {};
    const name = [pmText(tenant['FirstName']), pmText(tenant['LastName'])].filter(Boolean).join(' ') || null;
    add(PM_LEASE_EVIDENCE, 'leases', ref, pmTime(item['CreatedDateTime']), {
      lease_ref: ref,
      unit_ref: id(item['UnitId']),
      property_ref: id(item['PropertyId']),
      status,
      start,
      end: pmDay(item['LeaseToDate']),
      rent,
      previous_rent: previousRent,
      rent_changed_on: changedOn,
      // Buildium states no concession on a lease; concessions are compared with the lease files (T-201d).
      concession_monthly: null,
      created_at: pmTime(item['CreatedDateTime']),
      tenant_ref: id(tenant['Id']),
      tenant_name: name,
    }, key);
    const end = pmDay(item['LeaseToDate']);
    if (status === 'FUTURE' || (end && end < from) || client.exhausted) continue;
    const ledger = await client.all(`/v1/leases/${ref}/transactions`, { transactiondatefrom: from, transactiondateto: pullDay });
    for (const { item: row, key: rowKey } of ledger.items) {
      const kind = row['TransactionTypeEnum'] ?? row['TransactionType'];
      const entry = id(row['Id']);
      const date = pmDay(row['Date']);
      const total = pmDecimal(row['TotalAmount']);
      if (!entry || !date || total === null) continue;
      // Charges and payments only; a reversed payment is a payment with its sign turned.
      const mapped = kind === 'Charge' ? 'CHARGE' : kind === 'Payment' ? 'PAYMENT' : kind === 'ReversePayment' ? 'PAYMENT' : null;
      if (!mapped) continue;
      const amount = kind === 'ReversePayment' ? `-${abs(total)}` : abs(total);
      // Buildium states no time a ledger entry was entered.
      add(PM_LEDGER_ENTRY_EVIDENCE, 'ledger', entry, null, { entry_ref: entry, lease_ref: ref, unit_ref: id(item['UnitId']), kind: mapped, date, amount, created_at: null }, rowKey);
    }
  }
  if (client.exhausted) partly('leases', 'Not every lease’s rent history and ledger was read within the request limit');

  // Bank deposits (the account number is never read).
  if (!client.exhausted) {
    for (const { item } of (await client.all('/v1/bankaccounts')).items) {
      const account = id(item['Id']);
      if (!account || item['IsActive'] === false || client.exhausted) continue;
      for (const { item: row, key } of (await client.all(`/v1/bankaccounts/${account}/deposits`, { startdate: from, enddate: pullDay })).items) {
        const ref = id(row['Id']);
        const date = pmDay(row['EntryDate']);
        const amount = pmDecimal(row['TotalAmount']);
        if (!ref || !date || amount === null) continue;
        add(PM_BANK_DEPOSIT_EVIDENCE, 'deposits', ref, null, { deposit_ref: ref, property_ref: null, date, amount }, key);
      }
    }
  }

  // The books by month and property (T-12 shape): income accounts named for rent, other income, expenses.
  // Buildium's spec does not state the sign of a GL total, so each account's total is read as its magnitude.
  if (!client.exhausted) {
    const gl = (await client.all('/v1/glaccounts')).items.map(({ item }) => item);
    const kindOf = new Map<string, 'rental' | 'other' | 'expense'>();
    for (const account of gl) {
      const ref = id(account['Id']);
      if (!ref || account['IsActive'] === false) continue;
      if (account['Type'] === 'Income') kindOf.set(ref, /rent/i.test(String(account['Name'] ?? '')) ? 'rental' : 'other');
      else if (account['Type'] === 'Expense') kindOf.set(ref, 'expense');
    }
    const ids = [...kindOf.keys()];
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += GL_IDS_PER_REQUEST) chunks.push(ids.slice(i, i + GL_IDS_PER_REQUEST));
    const months = monthsBetween(from, pullDay).filter((month) => month < pullDay.slice(0, 7));
    const properties = records.filter((r) => r.evidenceType === PM_PROPERTY_EVIDENCE).map((r) => r.canonical['property_ref'] as string);
    outer: for (const property of properties) {
      for (const month of months) {
        const sums = { rental: '0.00', other: '0.00', expense: '0.00' };
        let key: string | null = null;
        for (const chunk of chunks) {
          if (client.exhausted) break outer;
          const page = await client.all('/v1/generalledger', { accountingbasis: 'Accrual', entitytype: 'Rental', entityid: property, glaccountids: chunk, startdate: `${month}-01`, enddate: lastDay(month) });
          for (const { item, key: rowKey } of page.items) {
            const kind = kindOf.get(id(item['GLAccountId']) ?? '');
            const total = pmDecimal(item['TotalAmount']);
            if (!kind || total === null) continue;
            sums[kind] = addMoney(sums[kind], abs(total));
            key = rowKey;
          }
        }
        if (!key) continue;
        const noi = addMoney(addMoney(sums.rental, sums.other), `-${sums.expense}`);
        add(PM_T12_EVIDENCE, 'gl-months', `${property}:${month}`, null, { month, rental_income: sums.rental, other_income: sums.other, operating_expenses: sums.expense, net_operating_income: noi, property_ref: property }, key);
      }
    }
    if (client.exhausted) partly('gl-months', 'Not every month of the books was read within the request limit');
  }

  return { records, issues, responses: client.responses };
}

/** Live Buildium as an evidence source for the sync engine (replay-safe: the engine dedupes by content). */
export function buildiumLiveSource(options: BuildiumLiveOptions, accountId: string): EvidenceSource {
  return { provider: BUILDIUM_PROVIDER, version: BUILDIUM_LIVE_VERSION, pull: () => pullBuildium(options, accountId) };
}
