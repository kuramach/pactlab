import type { RawResponse } from './quickbooks';
import { XERO_API_BASE, XERO_PAGE_SIZE, XeroError, xeroPageParams, type XeroEntity, type XeroTransport } from './xero';

export const XERO_FIXTURE_VERSION = 'xero-fixture-1';

/**
 * Synthetic Xero organisations, shaped exactly like the responses the live API returns (Xero's OpenAPI
 * spec 20.1.0: msdate dates with their ISO twins, `Organisations`, `Invoices`, `Payments`, `HistoryRecords`
 * envelopes), so the fixture runs the same normalization, provenance and forensics as a live pull. Every
 * name ends "(synthetic)" or is a placeholder; no real business is modelled.
 *
 * - `kestrel-clean`: an honest organisation, created years before its history, amounts that follow the
 *   usual first-digit pattern, its legal name the target's.
 * - `kestrel-cooked`: created in September 2026 but claiming three years; round amounts growing by the
 *   same step every month; three invoice numbers reused; another entity's legal name; FY2023–FY2025
 *   invoices whose history shows them approved in one fortnight of September 2026. Xero states no
 *   record-created time on invoices, so posting lag is NOT_AVAILABLE here, unlike on QuickBooks.
 */
export const XERO_FIXTURE_ORGANISATIONS = {
  'kestrel-clean': { tenantId: '5e4b1c2a-0000-4000-8000-000000000001', target: 'Kestrel Analytics (synthetic)' },
  'kestrel-cooked': { tenantId: '5e4b1c2a-0000-4000-8000-000000000002', target: 'Kestrel Analytics (synthetic)' },
} as const;
export type XeroFixtureOrganisation = keyof typeof XERO_FIXTURE_ORGANISATIONS;

interface FixtureInvoice {
  readonly InvoiceID: string;
  readonly InvoiceNumber: string;
  readonly Type: 'ACCREC';
  readonly Contact: { readonly ContactID: string; readonly Name: string };
  readonly DateString: string;
  readonly Date: string;
  readonly Status: 'AUTHORISED' | 'PAID';
  readonly Total: number;
  readonly CurrencyCode: string;
  readonly UpdatedDateUTC: string;
  readonly UpdatedDateUTCString: string;
}
interface FixtureData {
  readonly invoices: FixtureInvoice[];
  readonly payments: object[];
  /** When each invoice was approved, for its history; never on the invoice itself. */
  readonly approvedAt: Map<string, Date>;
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
const CONTACTS = Array.from({ length: 40 }, (_, i) => ({ ContactID: `c0a7ac70-0000-4000-8000-${String(100 + i).padStart(12, '0')}`, Name: `Customer ${String(i + 1).padStart(2, '0')} (synthetic)` }));
const contact = (index: number) => CONTACTS[index % CONTACTS.length] as (typeof CONTACTS)[number];
const pad = (n: number) => String(n).padStart(2, '0');
const cents = (n: number) => Math.round(n * 100) / 100;
const msDate = (at: Date) => `/Date(${at.getTime()}+0000)/`;
const isoSeconds = (at: Date) => at.toISOString().slice(0, 19);

function invoice(prefix: string, id: number, txn: string, total: number, buyer: { ContactID: string; Name: string }, updated: Date, number = id): FixtureInvoice {
  const date = new Date(`${txn}T00:00:00Z`);
  return {
    InvoiceID: `${prefix}-0000-4000-8000-${String(id).padStart(12, '0')}`,
    InvoiceNumber: `INV-${String(number).padStart(4, '0')}`,
    Type: 'ACCREC',
    Contact: buyer,
    DateString: isoSeconds(date),
    Date: msDate(date),
    Status: id % 3 === 0 ? 'AUTHORISED' : 'PAID',
    Total: total,
    CurrencyCode: 'USD',
    UpdatedDateUTC: msDate(updated),
    UpdatedDateUTCString: `${isoSeconds(updated)}Z`,
  };
}

function clean(): FixtureData {
  const rand = prng(20261129);
  const invoices: FixtureInvoice[] = [];
  const approvedAt = new Map<string, Date>();
  let id = 1;
  for (const [i, m] of MONTHS.entries()) {
    const count = 34 + Math.floor(rand() * 12) + Math.floor(i / 3);
    for (let n = 0; n < count; n += 1) {
      const dayOfMonth = 1 + Math.floor(rand() * 27);
      const approved = new Date(Date.UTC(m.year, m.month - 1, dayOfMonth + Math.floor(rand() * 3), 9 + Math.floor(rand() * 8)));
      const row = invoice('a11ce000', id, `${m.label}-${pad(dayOfMonth)}`, cents(10 ** (1.6 + rand() * 2.8)), contact(Math.floor(rand() ** 2 * CONTACTS.length)), approved);
      invoices.push(row);
      approvedAt.set(row.InvoiceID, approved);
      id += 1;
    }
  }
  return { invoices, payments: payments(invoices), approvedAt };
}

function cooked(): FixtureData {
  const rand = prng(777);
  const invoices: FixtureInvoice[] = [];
  const approvedAt = new Map<string, Date>();
  let id = 1;
  for (const [i, m] of MONTHS.entries()) {
    // The same step every month: 30 invoices adding to 60,000 + 1,500 × month index.
    const target = 60_000 + 1_500 * i;
    const round = Array.from({ length: 29 }, () => 500 * (3 + Math.floor(rand() * 2)));
    const balance = target - round.reduce((a, b) => a + b, 0);
    for (const [n, amount] of [...round, balance].entries()) {
      const dayOfMonth = 1 + ((n * 7 + i) % 27);
      // FY2023–FY2025 were approved between 20 and 30 September 2026; 2026 as it happened.
      const approved = m.year < 2026 ? new Date(Date.UTC(2026, 8, 20 + Math.floor(rand() * 10), 10)) : new Date(Date.UTC(m.year, m.month - 1, dayOfMonth, 11));
      const reused = id === 120 || id === 480 || id === 900;
      const row = invoice('c00ced00', id, `${m.label}-${pad(dayOfMonth)}`, amount, contact((n + i) % 12), approved, reused ? id - 50 : id);
      invoices.push(row);
      approvedAt.set(row.InvoiceID, approved);
      id += 1;
    }
  }
  return { invoices, payments: payments(invoices), approvedAt };
}

function payments(invoices: readonly FixtureInvoice[]): object[] {
  return invoices
    .filter((row) => row.Status === 'PAID')
    .slice(0, 200)
    .map((row, i) => ({
      PaymentID: `9a1d0000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      Date: row.Date,
      Amount: row.Total,
      Reference: `PMT-${i + 1}`,
      PaymentType: 'ACCRECPAYMENT',
      Status: 'AUTHORISED',
      Invoice: { InvoiceID: row.InvoiceID, InvoiceNumber: row.InvoiceNumber, Contact: row.Contact, CurrencyCode: row.CurrencyCode },
      UpdatedDateUTC: row.UpdatedDateUTC,
    }));
}

const ORGANISATION = {
  'kestrel-clean': { Name: 'Kestrel Analytics (synthetic)', LegalName: 'Kestrel Analytics Ltd (synthetic)', TaxNumber: '00-0004321', CountryCode: 'US', BaseCurrency: 'USD', OrganisationStatus: 'ACTIVE', CreatedDateUTC: msDate(new Date('2019-03-04T15:00:00Z')) },
  'kestrel-cooked': { Name: 'Kestrel Analytics (synthetic)', LegalName: 'Osprey Holdings LLC (synthetic)', TaxNumber: '00-0002222', CountryCode: 'US', BaseCurrency: 'USD', OrganisationStatus: 'ACTIVE', CreatedDateUTC: msDate(new Date('2026-09-14T15:00:00Z')) },
} as const satisfies Record<XeroFixtureOrganisation, object>;

const cache = new Map<XeroFixtureOrganisation, FixtureData>();
function dataOf(organisation: XeroFixtureOrganisation): FixtureData {
  let data = cache.get(organisation);
  if (!data) {
    data = organisation === 'kestrel-clean' ? clean() : cooked();
    cache.set(organisation, data);
  }
  return data;
}

/** Replays a synthetic organisation through the live response shapes. */
export class XeroFixtureTransport implements XeroTransport {
  readonly version = XERO_FIXTURE_VERSION;
  readonly tenantId: string;
  private readonly now: () => Date;
  private calls = 0;

  constructor(
    private readonly organisationKey: XeroFixtureOrganisation,
    options: { readonly now?: () => Date } = {},
  ) {
    if (!(organisationKey in XERO_FIXTURE_ORGANISATIONS)) throw new XeroError('NOT_ALLOWED', 'Not a synthetic Xero organisation');
    this.tenantId = XERO_FIXTURE_ORGANISATIONS[organisationKey].tenantId;
    this.now = options.now ?? (() => new Date());
  }

  async organisation(): Promise<RawResponse> {
    const org = { OrganisationID: this.tenantId, ...ORGANISATION[this.organisationKey] };
    return this.raw('/Organisation', '', { Organisations: [org] });
  }

  async page(entity: XeroEntity, page: number): Promise<RawResponse> {
    const data = dataOf(this.organisationKey);
    const all = entity === 'Invoices' ? data.invoices : data.payments;
    const rows = all.slice((page - 1) * XERO_PAGE_SIZE, page * XERO_PAGE_SIZE);
    const query = new URLSearchParams(xeroPageParams(entity, page)).toString();
    const pagination = { page, pageSize: XERO_PAGE_SIZE, pageCount: Math.ceil(all.length / XERO_PAGE_SIZE), itemCount: all.length };
    return this.raw(`/${entity}`, `?${query}`, { pagination, [entity]: rows });
  }

  async invoiceHistory(invoiceId: string): Promise<RawResponse> {
    const approved = dataOf(this.organisationKey).approvedAt.get(invoiceId);
    if (!approved) throw new XeroError('UNAVAILABLE', 'Xero answered 404');
    const entry = { Changes: 'Approved', DateUTCString: isoSeconds(approved), DateUTC: msDate(approved), User: 'System Generated', Details: 'Approved (synthetic).' };
    return this.raw(`/Invoices/${invoiceId}/History`, '', { HistoryRecords: [entry] });
  }

  private raw(path: string, search: string, payload: object): RawResponse {
    this.calls += 1;
    const body = JSON.stringify({ Id: `fixture-${this.calls}`, Status: 'OK', ProviderName: 'Pactlab (synthetic)', DateTimeUTC: `/Date(${this.now().getTime()})/`, ...payload });
    return { endpoint: `${XERO_API_BASE}${path}${search}`, httpStatus: 200, requestId: `fixture-${this.tenantId}-${this.calls}`, body, pulledAt: this.now().toISOString() };
  }
}

export function isXeroFixtureOrganisation(value: unknown): value is XeroFixtureOrganisation {
  return typeof value === 'string' && value in XERO_FIXTURE_ORGANISATIONS;
}
