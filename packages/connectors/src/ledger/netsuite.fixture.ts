import type { RawResponse } from './quickbooks';
import { NETSUITE_PAGE_SIZE, NETSUITE_SUITEQL_PATH, NetSuiteError, type NetSuiteQuery, type NetSuiteTransport } from './netsuite';

export const NETSUITE_FIXTURE_VERSION = 'netsuite-fixture-1';

/**
 * Synthetic NetSuite accounts, shaped like SuiteQL's REST responses (`links`, `count`, `hasMore`, `offset`,
 * `totalResults`, `items`, each item with its own `links`), so the fixture runs the same normalization,
 * provenance and forensics as a live pull. Every name ends "(synthetic)" or is a placeholder; no real
 * business is modelled.
 *
 * - `heron-clean`: an honest account, invoices entered within days of their date, amounts that follow the
 *   usual first-digit pattern, its legal name the target's.
 * - `heron-cooked`: FY2023–FY2025 invoices created in NetSuite in one fortnight of September 2026 (posting
 *   lag), round amounts growing by the same step every month, three reused invoice numbers, and another
 *   entity's legal name. NetSuite states no account creation date, so company age is NOT_AVAILABLE here.
 */
export const NETSUITE_FIXTURE_ACCOUNTS = {
  'heron-clean': { accountId: '9900001', target: 'Heron Logistics (synthetic)' },
  'heron-cooked': { accountId: '9900002', target: 'Heron Logistics (synthetic)' },
} as const;
export type NetSuiteFixtureAccount = keyof typeof NETSUITE_FIXTURE_ACCOUNTS;

type Item = Record<string, string | number | null>;
interface FixtureData {
  readonly subsidiaries: Item[];
  readonly invoices: Item[];
  readonly payments: Item[];
  readonly invoiceNotes: Item[];
}

function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** 36 months of history, November 2023 to October 2026. */
const MONTHS = Array.from({ length: 36 }, (_, i) => {
  const year = 2023 + Math.floor((10 + i) / 12);
  const month = ((10 + i) % 12) + 1;
  return { year, month, label: `${year}-${String(month).padStart(2, '0')}` };
});
const CUSTOMERS = Array.from({ length: 40 }, (_, i) => ({ id: String(500 + i), name: `Customer ${String(i + 1).padStart(2, '0')} (synthetic)` }));
const customer = (index: number) => CUSTOMERS[index % CUSTOMERS.length] as (typeof CUSTOMERS)[number];
const pad = (n: number) => String(n).padStart(2, '0');
const cents = (n: number) => Math.round(n * 100) / 100;
const seconds = (at: Date) => at.toISOString().slice(0, 19);

function invoice(id: number, txn: string, total: number, buyer: { id: string; name: string }, created: Date, number = id): Item {
  return {
    id: String(id),
    tranid: `INV${String(number).padStart(5, '0')}`,
    trandate: txn,
    createddate: seconds(created),
    lastmodifieddate: seconds(created),
    entity: buyer.id,
    entityname: buyer.name,
    foreigntotal: total,
    currency: 'USD',
    voided: 'F',
  };
}

const created = (row: Item) => new Date(`${String(row['createddate'])}Z`);
const note = (row: Item, type: number, field: string, at: Date): Item => ({ recordid: row['id'] as string, field, type, noted_at: seconds(at) });

function clean(): FixtureData {
  const rand = prng(20261130);
  const invoices: Item[] = [];
  let id = 1;
  for (const [i, m] of MONTHS.entries()) {
    const count = 34 + Math.floor(rand() * 12) + Math.floor(i / 3);
    for (let n = 0; n < count; n += 1) {
      const dayOfMonth = 1 + Math.floor(rand() * 27);
      const entered = new Date(Date.UTC(m.year, m.month - 1, dayOfMonth + Math.floor(rand() * 3), 9 + Math.floor(rand() * 8)));
      invoices.push(invoice(id, `${m.label}-${pad(dayOfMonth)}`, cents(10 ** (1.6 + rand() * 2.8)), customer(Math.floor(rand() ** 2 * CUSTOMERS.length)), entered));
      id += 1;
    }
  }
  const invoiceNotes = invoices.flatMap((row, i) => {
    const at = created(row);
    // A few invoices were later corrected, as any ledger is.
    return i % 25 === 0 ? [note(row, 1, 'TRANID', at), note(row, 4, 'MEMO', new Date(at.getTime() + 86_400_000))] : [note(row, 1, 'TRANID', at)];
  });
  return { subsidiaries: subsidiaries('Heron Logistics Inc (synthetic)', '00-0006543'), invoices, payments: payments(invoices), invoiceNotes };
}

function cooked(): FixtureData {
  const rand = prng(1777);
  const invoices: Item[] = [];
  let id = 1;
  for (const [i, m] of MONTHS.entries()) {
    // The same step every month: 30 invoices adding to 60,000 + 1,500 × month index.
    const target = 60_000 + 1_500 * i;
    const round = Array.from({ length: 29 }, () => 500 * (3 + Math.floor(rand() * 2)));
    const balance = target - round.reduce((a, b) => a + b, 0);
    for (const [n, amount] of [...round, balance].entries()) {
      const dayOfMonth = 1 + ((n * 7 + i) % 27);
      // FY2023–FY2025 were entered between 20 and 30 September 2026; 2026 as it happened.
      const entered = m.year < 2026 ? new Date(Date.UTC(2026, 8, 20 + Math.floor(rand() * 10), 10)) : new Date(Date.UTC(m.year, m.month - 1, dayOfMonth, 11));
      const reused = id === 120 || id === 480 || id === 900;
      invoices.push(invoice(id, `${m.label}-${pad(dayOfMonth)}`, amount, customer((n + i) % 12), entered, reused ? id - 50 : id));
      id += 1;
    }
  }
  const invoiceNotes = invoices.map((row) => note(row, 1, 'TRANID', created(row)));
  return { subsidiaries: subsidiaries('Egret Holdings LLC (synthetic)', '00-0003333'), invoices, payments: payments(invoices), invoiceNotes };
}

function subsidiaries(legalName: string, federalId: string): Item[] {
  return [
    { id: '1', name: 'Heron Logistics (synthetic)', legalname: legalName, federalidnumber: federalId, country: 'US', parent: null },
    { id: '2', name: 'Heron Logistics UK (synthetic)', legalname: 'Heron Logistics UK Ltd (synthetic)', federalidnumber: null, country: 'GB', parent: '1' },
  ];
}

function payments(invoices: readonly Item[]): Item[] {
  return invoices
    .filter((_, i) => i % 3 !== 0)
    .slice(0, 200)
    .map((row, i) => ({ ...row, id: String(100_000 + i), tranid: `PMT${i + 1}` }));
}

const cache = new Map<NetSuiteFixtureAccount, FixtureData>();
function dataOf(account: NetSuiteFixtureAccount): FixtureData {
  let data = cache.get(account);
  if (!data) {
    data = account === 'heron-clean' ? clean() : cooked();
    cache.set(account, data);
  }
  return data;
}

/** Replays a synthetic account through SuiteQL's response shape, page by page. */
export class NetSuiteFixtureTransport implements NetSuiteTransport {
  readonly version = NETSUITE_FIXTURE_VERSION;
  readonly accountId: string;
  private readonly now: () => Date;

  constructor(
    private readonly accountKey: NetSuiteFixtureAccount,
    options: { readonly now?: () => Date } = {},
  ) {
    if (!(accountKey in NETSUITE_FIXTURE_ACCOUNTS)) throw new NetSuiteError('NOT_ALLOWED', 'Not a synthetic NetSuite account');
    this.accountId = NETSUITE_FIXTURE_ACCOUNTS[accountKey].accountId;
    this.now = options.now ?? (() => new Date());
  }

  async query(name: NetSuiteQuery, page: number): Promise<RawResponse> {
    const all = dataOf(this.accountKey)[name];
    const offset = (page - 1) * NETSUITE_PAGE_SIZE;
    const items = all.slice(offset, offset + NETSUITE_PAGE_SIZE).map((row) => ({ links: [], ...row }));
    const search = `?limit=${NETSUITE_PAGE_SIZE}&offset=${offset}`;
    const body = JSON.stringify({ links: [], count: items.length, hasMore: offset + items.length < all.length, offset, totalResults: all.length, items });
    // NetSuite documents no request-id header, so the fixture carries none either.
    return { endpoint: `${NETSUITE_SUITEQL_PATH}${search}#${name}`, httpStatus: 200, requestId: null, body, pulledAt: this.now().toISOString() };
  }
}

export function isNetSuiteFixtureAccount(value: unknown): value is NetSuiteFixtureAccount {
  return typeof value === 'string' && value in NETSUITE_FIXTURE_ACCOUNTS;
}
