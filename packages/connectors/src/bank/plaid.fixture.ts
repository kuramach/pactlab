import { quickBooksFixtureMonthlyRevenue } from '../ledger/quickbooks.fixture';
import { buildiumFixtureCollectedByMonth } from '../property-management/buildium.fixture';
import { PlaidError, PLAID_PAGE_SIZE, type PlaidRawResponse, type PlaidTransport } from './plaid';

export const PLAID_FIXTURE_VERSION = 'plaid-fixture-1';

/**
 * Synthetic business bank feeds, shaped exactly like Plaid's `/identity/get` and `/transactions/get`
 * responses, so the fixture runs the same normalization, provenance and triangulation as a live pull.
 * Every name ends "(synthetic)"; no real bank or business is modelled.
 *
 * - `northwind-clean`: the honest company's bank. Every month deposits what its ledger invoiced, within a
 *   fraction of a percent (timing), so ledger revenue and bank deposits agree: level 5.
 * - `northwind-cooked`: the cooked-books company's bank. Through 2025 it deposits about 70% of what the
 *   ledger claims; from 2026 the two agree. The "ledger revenue doesn't match bank deposits" defect.
 * - `northwind-many-accounts`: six accounts, one more than the default cap on connected bank accounts.
 * - `briarwood-rent`: an apartment owner's operating account (T-202b, Riverside Apartments). Every month it
 *   receives the rent the synthetic Buildium account `briarwood-planted` records as collected, in a few
 *   deposits, and pays the property manager; there is no ledger behind it.
 * Each bank also holds outgoing payroll and rent, and a transfer between the company's own accounts,
 * which the deposits comparison leaves out.
 */
export const PLAID_FIXTURE_BANKS = {
  'northwind-clean': { itemRef: 'item-synthetic-northwind-clean', ledger: 'northwind-clean', owner: 'Northwind Analytics, Inc. (synthetic)', accounts: 2 },
  'northwind-cooked': { itemRef: 'item-synthetic-northwind-cooked', ledger: 'northwind-cooked', owner: 'Northwind Analytics, Inc. (synthetic)', accounts: 2 },
  'northwind-many-accounts': { itemRef: 'item-synthetic-northwind-many', ledger: 'northwind-clean', owner: 'Northwind Analytics, Inc. (synthetic)', accounts: 6 },
  'briarwood-rent': { itemRef: 'item-synthetic-briarwood-rent', rent: 'briarwood-planted', owner: 'Briarwood Commons LLC (synthetic)', accounts: 2 },
} as const;
export type PlaidFixtureBank = keyof typeof PLAID_FIXTURE_BANKS;

export function isPlaidFixtureBank(value: unknown): value is PlaidFixtureBank {
  return typeof value === 'string' && Object.hasOwn(PLAID_FIXTURE_BANKS, value);
}

interface FixtureTransaction {
  readonly transaction_id: string;
  readonly account_id: string;
  readonly amount: number;
  readonly iso_currency_code: 'USD';
  readonly date: string;
  readonly authorized_date: string;
  readonly name: string;
  readonly merchant_name: string | null;
  readonly pending: boolean;
}

function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const pad = (n: number) => String(n).padStart(2, '0');

const ACCOUNT_NAMES = ['Business Checking', 'Business Savings', 'Payroll Account', 'Operating Reserve', 'Tax Reserve', 'Escrow Account'];
const accountsOf = (bank: PlaidFixtureBank) =>
  Array.from({ length: PLAID_FIXTURE_BANKS[bank].accounts }, (_, i) => ({
    account_id: `acc-${bank}-${i + 1}`,
    mask: String(4321 + i * 1111).slice(-4),
    name: ACCOUNT_NAMES[i] ?? `Account ${i + 1}`,
    official_name: `${ACCOUNT_NAMES[i] ?? 'Account'} (synthetic)`,
    type: 'depository',
    subtype: i === 1 ? 'savings' : 'checking',
    balances: { available: null, current: 100_000, limit: null, iso_currency_code: 'USD', unofficial_currency_code: null },
  }));

const cache = new Map<PlaidFixtureBank, FixtureTransaction[]>();
function transactionsOf(bank: PlaidFixtureBank): FixtureTransaction[] {
  const cached = cache.get(bank);
  if (cached) return cached;
  const config = PLAID_FIXTURE_BANKS[bank];
  const rand = prng(bank === 'northwind-cooked' ? 4242 : 1129);
  const checking = `acc-${bank}-1`;
  const savings = `acc-${bank}-2`;
  const rows: FixtureTransaction[] = [];
  let n = 1;
  const add = (accountId: string, cents: number, date: string, name: string, merchant: string | null = null) => {
    rows.push({ transaction_id: `txn-${bank}-${n}`, account_id: accountId, amount: cents / 100, iso_currency_code: 'USD', date, authorized_date: date, name, merchant_name: merchant, pending: false });
    n += 1;
  };
  if ('rent' in config) {
    // Rent collected (dollars) as a few deposits a month, the manager's fee out, and a transfer to savings.
    for (const [month, collected] of buildiumFixtureCollectedByMonth(config.rent)) {
      let remaining = Math.round(collected * 100);
      for (let part = 0; part < 4; part += 1) {
        const cents = part === 3 ? remaining : Math.round(remaining * (0.2 + rand() * 0.1));
        remaining -= cents;
        add(checking, -cents, `${month}-${pad(3 + part * 6)}`, `RENT DEPOSIT BATCH ${part + 1} (synthetic)`);
      }
      add(checking, Math.round(collected * 100 * 0.06), `${month}-25`, 'PROPERTY MANAGEMENT FEE (synthetic)', 'Synthetic Property Management (synthetic)');
      add(savings, -500_000, `${month}-26`, 'Online Transfer from Checking (synthetic)');
      add(checking, 500_000, `${month}-26`, 'Online Transfer to Savings (synthetic)');
    }
    rows.sort((a, b) => (a.date === b.date ? a.transaction_id.localeCompare(b.transaction_id) : a.date < b.date ? 1 : -1));
    cache.set(bank, rows);
    return rows;
  }
  for (const [month, invoiced] of quickBooksFixtureMonthlyRevenue(config.ledger)) {
    const [year] = month.split('-').map(Number) as [number];
    // Collected this month: the honest bank within ±0.4%; the cooked one about 70% until 2026.
    const factor = bank === 'northwind-cooked' && year < 2026 ? 0.7 : 1 + (rand() - 0.5) * 0.008;
    let remaining = Math.round(invoiced * factor);
    for (let part = 0; part < 6; part += 1) {
      const cents = part === 5 ? remaining : Math.round(remaining * (0.12 + rand() * 0.08));
      remaining -= cents;
      add(checking, -cents, `${month}-${pad(2 + part * 4)}`, `ACH CREDIT CUSTOMER ${pad(1 + Math.floor(rand() * 40))} (synthetic)`);
    }
    add(checking, Math.round(invoiced * 0.38), `${month}-15`, 'PAYROLL (synthetic)', 'Gusto (synthetic)');
    add(checking, 850_000, `${month}-01`, 'OFFICE RENT (synthetic)');
    // Between the company's own accounts: not revenue, left out of the deposits comparison.
    add(savings, -250_000, `${month}-20`, 'Online Transfer from Checking (synthetic)');
    add(checking, 250_000, `${month}-20`, 'Online Transfer to Savings (synthetic)');
  }
  rows.sort((a, b) => (a.date === b.date ? a.transaction_id.localeCompare(b.transaction_id) : a.date < b.date ? 1 : -1));
  cache.set(bank, rows);
  return rows;
}

/** Replays a synthetic bank through Plaid's response shapes. */
export class PlaidFixtureTransport implements PlaidTransport {
  readonly version = PLAID_FIXTURE_VERSION;
  readonly itemRef: string;
  private readonly now: () => Date;

  constructor(
    private readonly bank: PlaidFixtureBank,
    options: { readonly now?: () => Date } = {},
  ) {
    if (!isPlaidFixtureBank(bank)) throw new PlaidError('NOT_ALLOWED', 'Not a synthetic bank');
    this.itemRef = PLAID_FIXTURE_BANKS[bank].itemRef;
    this.now = options.now ?? (() => new Date());
  }

  async identity(): Promise<PlaidRawResponse> {
    const owner = { names: [PLAID_FIXTURE_BANKS[this.bank].owner], phone_numbers: [{ data: '+1 555 555 0100', primary: true, type: 'work' }], emails: [{ data: 'finance@example.com', primary: true, type: 'primary' }], addresses: [] };
    const body = JSON.stringify({ accounts: accountsOf(this.bank).map((a) => ({ ...a, owners: [owner] })), item: { item_id: this.itemRef }, request_id: `fixture-identity-${this.bank}` });
    return this.raw('/identity/get', body, `fixture-identity-${this.bank}`);
  }

  async transactions(startDate: string, endDate: string, offset: number): Promise<PlaidRawResponse> {
    const inWindow = transactionsOf(this.bank).filter((t) => t.date >= startDate && t.date <= endDate);
    const page = inWindow.slice(offset, offset + PLAID_PAGE_SIZE);
    const requestId = `fixture-transactions-${this.bank}-${offset}`;
    const body = JSON.stringify({ accounts: accountsOf(this.bank), transactions: page, total_transactions: inWindow.length, item: { item_id: this.itemRef }, request_id: requestId });
    return this.raw('/transactions/get', body, requestId);
  }

  private raw(endpoint: string, body: string, requestId: string): PlaidRawResponse {
    return { endpoint, httpStatus: 200, requestId, body, pulledAt: this.now().toISOString() };
  }
}

/** The number of accounts a synthetic bank holds, as Link would report them before the Item is exchanged. */
export function plaidFixtureAccountCount(bank: PlaidFixtureBank): number {
  return PLAID_FIXTURE_BANKS[bank].accounts;
}
