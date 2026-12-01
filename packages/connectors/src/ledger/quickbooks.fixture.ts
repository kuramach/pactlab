import { buildiumFixtureCollectedByMonth } from '../property-management/buildium.fixture';
import { QuickBooksError, QUICKBOOKS_PAGE_SIZE, type QuickBooksEntity, type QuickBooksTransport, type RawResponse } from './quickbooks';

export const QUICKBOOKS_FIXTURE_VERSION = 'quickbooks-fixture-1';

/**
 * Synthetic QuickBooks companies, shaped exactly like the responses the live API returns, so the
 * fixture runs the same normalization, provenance and forensics as a live pull. Every name ends
 * "(synthetic)" or is a placeholder; no real business is modelled.
 *
 * - `northwind-clean`: an honest file: created years before its history, invoices entered as they
 *   happen, amounts that follow the usual first-digit pattern, its legal name the target's.
 * - `northwind-cooked`: the "cooked books" variant. Its company file was created in September 2026
 *   but claims three years; FY2023–FY2025 revenue was bulk-posted in one fortnight; the amounts are
 *   round and grow by the same step every month; three invoice numbers are reused; and its legal
 *   name is another entity's. Each planted defect surfaces as a draft finding.
 *
 * Each company also has a Stripe twin (`quickBooksFixtureStripeExport`): the same business's invoice
 * lines as Stripe billed them, for ledger ↔ Stripe triangulation (T-200c). The clean twin's Stripe
 * matches its ledger within 0.1% a quarter (a few small invoices paid by bank transfer); the cooked
 * company's Stripe billed 27–43% less than its ledger claims in every quarter before 2026, and exactly what it claims from 2026.
 */
export const QUICKBOOKS_FIXTURE_COMPANIES = {
  'northwind-clean': { realmId: '9130350000000001', target: 'Northwind Analytics (synthetic)' },
  'northwind-cooked': { realmId: '9130350000000002', target: 'Northwind Analytics (synthetic)' },
  // T-201: the owner's own books for Briarwood Commons, kept apart from its property-management system. Its monthly
  // deposits are the rent the clean Buildium account collects (within 0.5%), so the two systems triangulate.
  'briarwood-books': { realmId: '9130350000000003', target: 'Briarwood Commons (synthetic)' },
} as const;
export type QuickBooksFixtureCompany = keyof typeof QUICKBOOKS_FIXTURE_COMPANIES;

interface FixtureRow {
  readonly Id: string;
  readonly DocNumber: string;
  readonly TxnDate: string;
  readonly TotalAmt: number;
  readonly CustomerRef: { readonly value: string; readonly name: string };
  readonly CurrencyRef: { readonly value: string };
  readonly MetaData: { readonly CreateTime: string; readonly LastUpdatedTime: string };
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
const CUSTOMERS = Array.from({ length: 40 }, (_, i) => ({ value: String(100 + i), name: `Customer ${String(i + 1).padStart(2, '0')} (synthetic)` }));
const customer = (index: number) => CUSTOMERS[index % CUSTOMERS.length] as (typeof CUSTOMERS)[number];
const pad = (n: number) => String(n).padStart(2, '0');
const cents = (n: number) => Math.round(n * 100) / 100;

function cleanInvoices(): FixtureRow[] {
  const rand = prng(20261129);
  const rows: FixtureRow[] = [];
  let id = 1;
  for (const [i, m] of MONTHS.entries()) {
    const count = 34 + Math.floor(rand() * 12) + Math.floor(i / 3);
    for (let n = 0; n < count; n += 1) {
      const dayOfMonth = 1 + Math.floor(rand() * 27);
      const txn = `${m.label}-${pad(dayOfMonth)}`;
      const created = new Date(Date.UTC(m.year, m.month - 1, dayOfMonth + Math.floor(rand() * 3), 9 + Math.floor(rand() * 8)));
      const buyer = customer(Math.floor(rand() ** 2 * CUSTOMERS.length));
      rows.push({
        Id: String(id),
        DocNumber: String(1000 + id),
        TxnDate: txn,
        TotalAmt: cents(10 ** (1.6 + rand() * 2.8)),
        CustomerRef: buyer,
        CurrencyRef: { value: 'USD' },
        MetaData: { CreateTime: created.toISOString(), LastUpdatedTime: created.toISOString() },
      });
      id += 1;
    }
  }
  return rows;
}

function cookedInvoices(): FixtureRow[] {
  const rand = prng(777);
  const rows: FixtureRow[] = [];
  let id = 1;
  for (const [i, m] of MONTHS.entries()) {
    // The same step every month: 30 invoices adding to 60,000 + 1,500 × month index.
    const target = 60_000 + 1_500 * i;
    const round = Array.from({ length: 29 }, () => 500 * (3 + Math.floor(rand() * 2)));
    const balance = target - round.reduce((a, b) => a + b, 0);
    for (const [n, amount] of [...round, balance].entries()) {
      const dayOfMonth = 1 + ((n * 7 + i) % 27);
      const txn = `${m.label}-${pad(dayOfMonth)}`;
      // FY2023–FY2025 were entered between 20 and 30 September 2026; 2026 as it happened.
      const created = m.year < 2026 ? new Date(Date.UTC(2026, 8, 20 + Math.floor(rand() * 10), 10)) : new Date(Date.UTC(m.year, m.month - 1, dayOfMonth, 11));
      const reused = id === 120 || id === 480 || id === 900;
      rows.push({
        Id: String(id),
        DocNumber: reused ? String(1000 + id - 50) : String(1000 + id),
        TxnDate: txn,
        TotalAmt: amount,
        CustomerRef: customer((n + i) % 12),
        CurrencyRef: { value: 'USD' },
        MetaData: { CreateTime: created.toISOString(), LastUpdatedTime: created.toISOString() },
      });
      id += 1;
    }
  }
  return rows;
}

function payments(invoices: readonly FixtureRow[]): FixtureRow[] {
  return invoices.slice(0, 200).map((invoice, i) => ({ ...invoice, Id: String(50_000 + i), DocNumber: `PMT-${i + 1}` }));
}

const COMPANY_INFO = {
  'northwind-clean': { CompanyName: 'Northwind Analytics (synthetic)', LegalName: 'Northwind Analytics, Inc. (synthetic)', CompanyStartDate: '2019-03-04', EmployerId: '00-0006789', Country: 'US', MetaData: { CreateTime: '2019-03-04T15:00:00Z', LastUpdatedTime: '2026-01-10T09:00:00Z' } },
  'briarwood-books': { CompanyName: 'Briarwood Commons (synthetic)', LegalName: 'Briarwood Commons LLC (synthetic)', CompanyStartDate: '2019-04-02', EmployerId: '00-0004242', Country: 'US', MetaData: { CreateTime: '2019-04-02T15:00:00Z', LastUpdatedTime: '2026-11-01T09:00:00Z' } },
  'northwind-cooked': { CompanyName: 'Northwind Analytics (synthetic)', LegalName: 'Bluefin Trading LLC (synthetic)', CompanyStartDate: '2026-09-14', EmployerId: '00-0001111', Country: 'US', MetaData: { CreateTime: '2026-09-14T15:00:00Z', LastUpdatedTime: '2026-10-01T09:00:00Z' } },
} as const satisfies Record<QuickBooksFixtureCompany, object>;

function briarwoodDeposits(): FixtureRow[] {
  return [...buildiumFixtureCollectedByMonth('briarwood-clean')].map(([month, amount], i) => {
    const date = `${month}-06`;
    const created = `${date}T16:00:00.000Z`;
    // A small, deterministic difference: bank fees and timing at month ends, well inside the 2% tolerance.
    const total = Math.round(amount * (1 - (i % 4) * 0.001) * 100) / 100;
    return { Id: String(80_000 + i), DocNumber: `DEP-${i + 1}`, TxnDate: date, TotalAmt: total, CustomerRef: { value: '1', name: 'Rent deposits (synthetic)' }, CurrencyRef: { value: 'USD' }, MetaData: { CreateTime: created, LastUpdatedTime: created } };
  });
}

const cache = new Map<QuickBooksFixtureCompany, Record<QuickBooksEntity, FixtureRow[]>>();
function dataOf(company: QuickBooksFixtureCompany): Record<QuickBooksEntity, FixtureRow[]> {
  let data = cache.get(company);
  if (!data) {
    if (company === 'briarwood-books') data = { Invoice: [], Payment: [], Deposit: briarwoodDeposits() };
    else {
      const invoices = company === 'northwind-clean' ? cleanInvoices() : cookedInvoices();
      data = { Invoice: invoices, Payment: payments(invoices), Deposit: [] };
    }
    cache.set(company, data);
  }
  return data;
}

/** Replays a synthetic company through the live response shapes. */
export class QuickBooksFixtureTransport implements QuickBooksTransport {
  readonly version = QUICKBOOKS_FIXTURE_VERSION;
  readonly realmId: string;
  private readonly now: () => Date;

  constructor(
    private readonly company: QuickBooksFixtureCompany,
    options: { readonly now?: () => Date } = {},
  ) {
    if (!(company in QUICKBOOKS_FIXTURE_COMPANIES)) throw new QuickBooksError('NOT_ALLOWED', 'Not a synthetic QuickBooks company');
    this.realmId = QUICKBOOKS_FIXTURE_COMPANIES[company].realmId;
    this.now = options.now ?? (() => new Date());
  }

  async companyInfo(): Promise<RawResponse> {
    const body = JSON.stringify({ CompanyInfo: { Id: '1', ...COMPANY_INFO[this.company] }, time: this.now().toISOString() });
    return this.raw(`/v3/company/${this.realmId}/companyinfo/${this.realmId}`, body);
  }

  async query(entity: QuickBooksEntity, startPosition: number): Promise<RawResponse> {
    const rows = dataOf(this.company)[entity].slice(startPosition - 1, startPosition - 1 + QUICKBOOKS_PAGE_SIZE);
    const body = JSON.stringify({ QueryResponse: { [entity]: rows, startPosition, maxResults: rows.length }, time: this.now().toISOString() });
    return this.raw(`/v3/company/${this.realmId}/query?query=${encodeURIComponent(`SELECT * FROM ${entity} STARTPOSITION ${startPosition} MAXRESULTS ${QUICKBOOKS_PAGE_SIZE}`)}`, body);
  }

  private raw(endpoint: string, body: string): RawResponse {
    return { endpoint, httpStatus: 200, requestId: `fixture-${this.realmId}-${endpoint.length}`, body, pulledAt: this.now().toISOString() };
  }
}

/** Columns of the Stripe Sigma `invoice_line_items` export (amounts in cents), as the `stripe` billing template reads it. */
export const STRIPE_TWIN_COLUMNS = ['id', 'invoice_id', 'customer_id', 'subscription', 'price_id', 'currency', 'amount', 'period_start', 'period_end', 'invoice_status', 'created'] as const;

/** Whether Stripe billed this ledger invoice: what the planted gap between the two systems is. */
function billedInStripe(company: QuickBooksFixtureCompany, invoice: FixtureRow): boolean {
  const id = Number(invoice.Id);
  // An honest file: a handful of small invoices were paid by bank transfer, outside Stripe.
  if (company === 'northwind-clean') return !(id % 97 === 0 && invoice.TotalAmt < 500);
  // Cooked: one ledger invoice in four before 2026 was never billed anywhere.
  return !(invoice.TxnDate < '2026-01-01' && id % 4 === 0);
}

const nextMonth = (date: string) => {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  return month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`;
};

/**
 * The synthetic company's invoice lines as its Stripe account billed them, as a Sigma export CSV
 * (one line per invoice, amounts in cents, dates YYYY-MM-DD). Customers by Stripe id only, never by name,
 * so the export never names anyone the staged disclosure would not. Synthetic, deterministic, no real account.
 */
export function quickBooksFixtureStripeExport(company: QuickBooksFixtureCompany): string {
  if (!(company in QUICKBOOKS_FIXTURE_COMPANIES)) throw new QuickBooksError('NOT_ALLOWED', 'Not a synthetic QuickBooks company');
  const rows = dataOf(company)
    .Invoice.filter((invoice) => billedInStripe(company, invoice))
    .map((invoice) => {
      const start = `${invoice.TxnDate.slice(0, 7)}-01`;
      return [
        `il_nw_${invoice.Id.padStart(5, '0')}`,
        `in_nw_${invoice.Id.padStart(5, '0')}`,
        `cus_nw_${invoice.CustomerRef.value}`,
        `sub_nw_${invoice.CustomerRef.value}`,
        'price_nw_platform_m',
        'usd',
        String(Math.round(invoice.TotalAmt * 100)),
        start,
        nextMonth(start),
        'paid',
        invoice.TxnDate,
      ].join(',');
    });
  return `${[STRIPE_TWIN_COLUMNS.join(','), ...rows].join('\n')}\n`;
}

export function isQuickBooksFixtureCompany(value: unknown): value is QuickBooksFixtureCompany {
  return typeof value === 'string' && value in QUICKBOOKS_FIXTURE_COMPANIES;
}

/**
 * Invoice revenue by calendar month (YYYY-MM → integer cents) of a synthetic company, so the synthetic bank
 * feed (T-200d) can deposit what an honest company collects, or less than a cooked ledger claims.
 */
export function quickBooksFixtureMonthlyRevenue(company: QuickBooksFixtureCompany): ReadonlyMap<string, number> {
  const months = new Map<string, number>();
  for (const row of dataOf(company).Invoice) {
    const month = row.TxnDate.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + Math.round(row.TotalAmt * 100));
  }
  return months;
}

/** A synthetic company's invoices (date, amount, customer), for fixtures that pair with it (the CRM twins, T-200g). */
export function quickBooksFixtureInvoices(company: QuickBooksFixtureCompany): readonly { readonly txnDate: string; readonly amount: number; readonly customer: string }[] {
  return dataOf(company).Invoice.map((row) => ({ txnDate: row.TxnDate, amount: row.TotalAmt, customer: row.CustomerRef.name }));
}
