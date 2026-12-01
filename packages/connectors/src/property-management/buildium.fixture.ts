import {
  PM_BANK_DEPOSIT_EVIDENCE,
  PM_DELINQUENCY_EVIDENCE,
  PM_LEASE_EVIDENCE,
  PM_LEDGER_ENTRY_EVIDENCE,
  PM_PAGE_SIZE,
  PM_PROPERTY_EVIDENCE,
  PM_RENT_ROLL_EVIDENCE,
  PM_T12_EVIDENCE,
  PropertyManagementError,
  pmDay,
  pmDecimal,
  pmRecord,
  pmText,
  pmTime,
  type PmPage,
  type PmRawResponse,
  type PmResource,
  type PropertyManagementTransport,
} from './records';
import type { NormalizedEvidence } from '@pactlab/domain';

export const BUILDIUM_PROVIDER = 'buildium';
export const BUILDIUM_FIXTURE_VERSION = 'buildium-fixture-1';

/**
 * Synthetic Buildium accounts for a multifamily pact (T-201). Buildium's API reference could not be read
 * from the build environment (ADR 0078 addendum), so the fixture does not imitate Buildium's wire format:
 * it serves Pactlab's own exchange shape (`pactlab-pm-fixture-1`, snake_case, one page per resource), and
 * the live adapter will map Buildium's verified responses onto the same normalized records. Every name ends
 * "(synthetic)"; contact and payment details appear in the raw pages only to prove they are never kept.
 *
 * - `briarwood-clean`: Briarwood Commons, 120 units in buildings A–C, in the system since 2019; leases
 *   entered as they start, rents renewed on each lease's anniversary, every occupied unit paying.
 * - `briarwood-planted`: the same property with four planted defects, each surfacing as one draft:
 *   (a) Briarwood Annex, 12 occupied units added to the system seven weeks before the pull, with leases
 *   dated 2024–2025; (b) 15 Commons leases bulk-created in October 2026 with 2025 start dates; (c) 9
 *   occupied units with no payment in the last three months; (d) most renewals' rent raised 8% in the
 *   three months before the pull.
 */
export const BUILDIUM_FIXTURE_ACCOUNTS = {
  'briarwood-clean': { accountRef: 'bd-fixture-0001', target: 'Briarwood Commons (synthetic)' },
  'briarwood-planted': { accountRef: 'bd-fixture-0002', target: 'Briarwood Commons (synthetic)' },
} as const;
export type BuildiumFixtureAccount = keyof typeof BUILDIUM_FIXTURE_ACCOUNTS;

export function isBuildiumFixtureAccount(value: unknown): value is BuildiumFixtureAccount {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BUILDIUM_FIXTURE_ACCOUNTS, value);
}

/** The ledger window: 25 months, November 2024 to November 2026. */
export const BUILDIUM_FIXTURE_MONTHS = Array.from({ length: 25 }, (_, i) => {
  const year = 2024 + Math.floor((10 + i) / 12);
  const month = ((10 + i) % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
});

interface FixtureProperty { readonly id: string; readonly name: string; readonly created_at: string; readonly unit_count: number }
interface FixtureUnit { readonly id: string; readonly property_id: string; readonly unit_number: string; readonly building: string; readonly unit_type: string; readonly square_feet: number; readonly market_rent: number }
interface FixtureLease {
  readonly id: string;
  readonly unit_id: string;
  readonly property_id: string;
  readonly status: 'ACTIVE' | 'ENDED';
  readonly start_date: string;
  readonly end_date: string;
  readonly rent: number;
  readonly previous_rent: number | null;
  readonly rent_changed_on: string | null;
  readonly concession_monthly: number;
  readonly created_at: string;
  readonly tenant: { readonly id: string; readonly display_name: string; readonly email: string; readonly phone: string };
}
interface FixtureEntry { readonly id: string; readonly lease_id: string; readonly unit_id: string; readonly kind: 'CHARGE' | 'PAYMENT'; readonly date: string; readonly amount: number; readonly created_at: string; readonly payment_method?: string; readonly bank_account?: string }
interface FixtureDeposit { readonly id: string; readonly property_id: string; readonly date: string; readonly amount: number }
interface FixtureGlMonth { readonly month: string; readonly property_id: string; readonly rental_income: number; readonly other_income: number; readonly operating_expenses: number; readonly net_operating_income: number }
interface FixtureRentRollRow { readonly unit_id: string; readonly property_id: string; readonly unit_number: string; readonly building: string; readonly unit_type: string; readonly square_feet: number; readonly status: 'occupied' | 'vacant'; readonly lease_id: string | null; readonly lease_start: string | null; readonly lease_end: string | null; readonly rent: number; readonly market_rent: number; readonly balance_due: number }
interface FixtureDelinquencyRow { readonly unit_id: string; readonly unit_number: string; readonly building: string; readonly balance_due: number; readonly days_past_due: number }
interface FixtureAccount {
  readonly properties: FixtureProperty[];
  readonly 'rent-roll': FixtureRentRollRow[];
  readonly delinquency: FixtureDelinquencyRow[];
  readonly leases: FixtureLease[];
  readonly ledger: FixtureEntry[];
  readonly deposits: FixtureDeposit[];
  readonly 'gl-months': FixtureGlMonth[];
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const cents = (n: number) => Math.round(n * 100) / 100;
const TYPES = [
  { type: '1BR', sqft: 680, market: 1500 },
  { type: '2BR', sqft: 950, market: 1900 },
  { type: '3BR', sqft: 1200, market: 2300 },
] as const;
const MONTH_INDEX = (yyyyMm: string) => Number(yyyyMm.slice(0, 4)) * 12 + Number(yyyyMm.slice(5, 7)) - 1;
const monthLabel = (index: number) => `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
const PULL_DAY = '2026-11-29';
/** Commons units planted (c): occupied, no payment in September–November 2026. */
const NO_PAYMENT_UNITS = new Set([5, 18, 31, 44, 57, 70, 83, 96, 109]);
/** Commons units planted (b): leases bulk-created 20–23 October 2026, dated 2025. */
const BACKDATED_UNITS = new Set(Array.from({ length: 16 }, (_, i) => 3 + i * 7).filter((i) => i % 17 !== 0));

function build(planted: boolean): FixtureAccount {
  const properties: FixtureProperty[] = [{ id: 'P-1', name: 'Briarwood Commons (synthetic)', created_at: '2019-05-01T15:00:00Z', unit_count: 120 }];
  const units: FixtureUnit[] = [];
  const leases: FixtureLease[] = [];
  for (let i = 0; i < 120; i += 1) {
    const building = ['A', 'B', 'C'][Math.floor(i / 40)] as string;
    const t = TYPES[i % 3] as (typeof TYPES)[number];
    units.push({ id: `U-${1000 + i}`, property_id: 'P-1', unit_number: `${building}-${101 + (i % 40)}`, building, unit_type: t.type, square_feet: t.sqft, market_rent: t.market });
  }
  if (planted) {
    properties.push({ id: 'P-2', name: 'Briarwood Annex (synthetic)', created_at: '2026-10-10T15:00:00Z', unit_count: 12 });
    for (let i = 0; i < 12; i += 1) {
      const t = TYPES[i % 3] as (typeof TYPES)[number];
      units.push({ id: `U-${2000 + i}`, property_id: 'P-2', unit_number: `D-${101 + i}`, building: 'D', unit_type: t.type, square_feet: t.sqft, market_rent: t.market });
    }
  }
  const pullIndex = MONTH_INDEX(PULL_DAY);
  for (const [i, unit] of units.entries()) {
    const annex = unit.property_id === 'P-2';
    if (!annex && i % 17 === 0) continue; // vacant
    const moveIn = annex ? MONTH_INDEX('2024-03') + i % 15 : MONTH_INDEX('2022-01') + ((i * 7) % 46);
    const startDay = 1 + (i % 20);
    const start = `${monthLabel(moveIn)}-${pad(startDay)}`;
    // The current term runs to the next anniversary on or after the pull.
    let endYear = Number(start.slice(0, 4)) + 1;
    while (`${endYear}${start.slice(4)}` <= PULL_DAY) endYear += 1;
    const end = `${endYear}${start.slice(4)}`;
    const market = unit.market_rent;
    const base = cents(market * (0.94 + ((i * 13) % 7) / 100));
    const lastAnniversary = `${endYear - 1}${start.slice(4)}`;
    const renewed = lastAnniversary > start;
    const bumped = planted && !annex && i % 5 !== 0 && !BACKDATED_UNITS.has(i);
    const changedOn = bumped ? `2026-${pad(9 + (i % 3))}-${pad(1 + (i % 14))}` : renewed ? lastAnniversary : null;
    const rent = bumped ? cents(base * 1.08) : base;
    const previous = bumped ? base : renewed ? cents(base / 1.03) : null;
    const createdAt = annex
      ? `2026-10-12T${pad(9 + (i % 8))}:00:00Z`
      : planted && BACKDATED_UNITS.has(i)
        ? `2026-10-${pad(20 + (i % 4))}T${pad(10 + (i % 6))}:00:00Z`
        : `${monthLabel(moveIn)}-${pad(Math.max(1, startDay - 3))}T14:00:00Z`;
    const backStart = planted && BACKDATED_UNITS.has(i) ? `2025-${pad(1 + (i % 9))}-${pad(startDay)}` : start;
    leases.push({
      id: `L-${5000 + i}`,
      unit_id: unit.id,
      property_id: unit.property_id,
      status: 'ACTIVE',
      start_date: backStart,
      end_date: end,
      rent,
      previous_rent: previous,
      rent_changed_on: changedOn,
      concession_monthly: i % 9 === 0 ? 100 : 0,
      created_at: createdAt,
      tenant: { id: `T-${7000 + i}`, display_name: `Resident ${pad(i + 1, 3)} (synthetic)`, email: `resident${i + 1}@example.invalid`, phone: `+1 555 555 ${pad(i % 100)}` },
    });
    if (moveIn > pullIndex) throw new PropertyManagementError('MALFORMED', 'fixture lease after the pull');
  }
  const ledger: FixtureEntry[] = [];
  const paidByMonth = new Map<string, number>();
  let entryId = 1;
  for (const [i, lease] of leases.entries()) {
    const unitIndex = units.findIndex((u) => u.id === lease.unit_id);
    const annex = lease.property_id === 'P-2';
    const first = annex ? MONTH_INDEX('2026-10') : Math.max(MONTH_INDEX(BUILDIUM_FIXTURE_MONTHS[0] as string), MONTH_INDEX(lease.start_date));
    for (let m = first; m <= pullIndex; m += 1) {
      const month = monthLabel(m);
      const rent = lease.rent_changed_on && `${month}-28` < lease.rent_changed_on && lease.previous_rent !== null ? lease.previous_rent : lease.rent;
      const amount = cents(rent - lease.concession_monthly);
      ledger.push({ id: `E-${entryId++}`, lease_id: lease.id, unit_id: lease.unit_id, kind: 'CHARGE', date: `${month}-01`, amount, created_at: `${month}-01T06:00:00Z` });
      const silent = planted && !annex && NO_PAYMENT_UNITS.has(unitIndex) && m >= MONTH_INDEX('2026-09');
      if (silent) continue;
      const day = `${month}-${pad(1 + ((i + m) % 5))}`;
      ledger.push({ id: `E-${entryId++}`, lease_id: lease.id, unit_id: lease.unit_id, kind: 'PAYMENT', date: day, amount, created_at: `${day}T18:00:00Z`, payment_method: 'ACH', bank_account: `00000${pad(i % 1000, 4)}1234` });
      paidByMonth.set(`${lease.property_id}|${month}`, cents((paidByMonth.get(`${lease.property_id}|${month}`) ?? 0) + amount));
    }
  }
  const deposits: FixtureDeposit[] = [...paidByMonth].map(([key, amount], n) => {
    const [propertyId, month] = key.split('|') as [string, string];
    return { id: `D-${n + 1}`, property_id: propertyId, date: `${month}-06`, amount };
  });
  const charged = new Map<string, number>();
  for (const entry of ledger) if (entry.kind === 'CHARGE') charged.set(entry.date.slice(0, 7), cents((charged.get(entry.date.slice(0, 7)) ?? 0) + entry.amount));
  const glMonths: FixtureGlMonth[] = BUILDIUM_FIXTURE_MONTHS.slice(0, -1).map((month) => {
    const rental = charged.get(month) ?? 0;
    const other = cents(rental * 0.02);
    const opex = cents(rental * 0.44);
    return { month, property_id: 'P-1', rental_income: rental, other_income: other, operating_expenses: opex, net_operating_income: cents(rental + other - opex) };
  });
  const balance = new Map<string, number>();
  const unpaidSince = new Map<string, string>();
  for (const entry of ledger) {
    const sign = entry.kind === 'CHARGE' ? 1 : -1;
    balance.set(entry.lease_id, cents((balance.get(entry.lease_id) ?? 0) + sign * entry.amount));
  }
  for (const entry of ledger) if (entry.kind === 'CHARGE' && (balance.get(entry.lease_id) ?? 0) > 0 && !unpaidSince.has(entry.lease_id) && entry.date >= '2026-09-01') unpaidSince.set(entry.lease_id, entry.date);
  const leaseOf = new Map(leases.map((l) => [l.unit_id, l]));
  const rentRoll: FixtureRentRollRow[] = units.map((unit) => {
    const lease = leaseOf.get(unit.id);
    return {
      unit_id: unit.id,
      property_id: unit.property_id,
      unit_number: unit.unit_number,
      building: unit.building,
      unit_type: unit.unit_type,
      square_feet: unit.square_feet,
      status: lease ? 'occupied' : 'vacant',
      lease_id: lease?.id ?? null,
      lease_start: lease?.start_date ?? null,
      lease_end: lease?.end_date ?? null,
      rent: lease?.rent ?? 0,
      market_rent: unit.market_rent,
      balance_due: lease ? Math.max(0, balance.get(lease.id) ?? 0) : 0,
    };
  });
  const delinquency: FixtureDelinquencyRow[] = rentRoll
    .filter((row) => row.balance_due > 0 && row.lease_id)
    .map((row) => ({ unit_id: row.unit_id, unit_number: row.unit_number, building: row.building, balance_due: row.balance_due, days_past_due: Math.round((Date.parse(`${PULL_DAY}T00:00:00Z`) - Date.parse(`${unpaidSince.get(row.lease_id as string) ?? PULL_DAY}T00:00:00Z`)) / 86_400_000) }));
  return { properties, 'rent-roll': rentRoll, delinquency, leases, ledger, deposits, 'gl-months': glMonths };
}

const cache = new Map<BuildiumFixtureAccount, FixtureAccount>();
function dataOf(account: BuildiumFixtureAccount): FixtureAccount {
  let data = cache.get(account);
  if (!data) {
    data = build(account === 'briarwood-planted');
    cache.set(account, data);
  }
  return data;
}

/** Rent collected by calendar month in a synthetic account, as its ledger records it (for the books twin). */
export function buildiumFixtureCollectedByMonth(account: BuildiumFixtureAccount): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const entry of dataOf(account).ledger) if (entry.kind === 'PAYMENT') out.set(entry.date.slice(0, 7), cents((out.get(entry.date.slice(0, 7)) ?? 0) + entry.amount));
  return out;
}

/** Serves a synthetic account page by page, in Pactlab's fixture exchange shape. */
export class BuildiumFixtureTransport implements PropertyManagementTransport {
  readonly provider = BUILDIUM_PROVIDER;
  readonly version = BUILDIUM_FIXTURE_VERSION;
  readonly accountRef: string;
  private readonly now: () => Date;

  constructor(
    private readonly account: BuildiumFixtureAccount,
    options: { readonly now?: () => Date } = {},
  ) {
    if (!isBuildiumFixtureAccount(account)) throw new PropertyManagementError('NOT_ALLOWED', 'Not a synthetic Buildium account');
    this.accountRef = BUILDIUM_FIXTURE_ACCOUNTS[account].accountRef;
    this.now = options.now ?? (() => new Date());
  }

  async page(resource: PmResource, offset: number): Promise<PmRawResponse> {
    if (!Number.isInteger(offset) || offset < 0) throw new PropertyManagementError('NOT_ALLOWED', 'Offset must be a non-negative integer');
    const all = dataOf(this.account)[resource] as readonly unknown[];
    const items = all.slice(offset, offset + PM_PAGE_SIZE);
    const body = JSON.stringify({ shape: 'pactlab-pm-fixture-1', resource, offset, limit: PM_PAGE_SIZE, total: all.length, items });
    const endpoint = `/fixture/buildium/${this.accountRef}/${resource}?offset=${offset}&limit=${PM_PAGE_SIZE}`;
    return { endpoint, httpStatus: 200, requestId: `fixture-${this.accountRef}-${resource}-${offset}`, body, pulledAt: this.now().toISOString() };
  }

  normalize(resource: PmResource, body: string, responseKey: string): PmPage {
    return normalizeFixturePage(this.provider, this.accountRef, resource, body, responseKey);
  }
}

/**
 * Normalizes a fixture page. Every canonical record is built from an allowlist of fields; contact and
 * payment details in the page (email, phone, payment method, bank account) are never read.
 */
export function normalizeFixturePage(provider: string, accountRef: string, resource: PmResource, body: string, responseKey: string): PmPage {
  const parsed = JSON.parse(body) as { shape?: string; items?: unknown };
  if (parsed.shape !== 'pactlab-pm-fixture-1' || !Array.isArray(parsed.items)) throw new PropertyManagementError('MALFORMED', 'Not a fixture page');
  const items = parsed.items as Record<string, unknown>[];
  const records: NormalizedEvidence[] = [];
  let skipped = 0;
  const add = (type: string, id: unknown, observedAt: string | null, canonical: Record<string, string | null>) => {
    const ref = pmText(id);
    if (!ref) return void (skipped += 1);
    records.push(pmRecord(provider, accountRef, type, resource, ref, observedAt, canonical, responseKey));
  };
  for (const item of items) {
    switch (resource) {
      case 'properties':
        add(PM_PROPERTY_EVIDENCE, item['id'], pmTime(item['created_at']), { property_ref: pmText(item['id']), name: pmText(item['name']), unit_count: pmDecimal(item['unit_count']), created_at: pmTime(item['created_at']) });
        break;
      case 'rent-roll':
        // The rent roll in the import target's own shape (MULTIFAMILY_RENT_ROLL), plus the system's references.
        add(PM_RENT_ROLL_EVIDENCE, item['unit_id'], pmDay(item['lease_start']), {
          unit: pmText(item['unit_number']),
          building: pmText(item['building']),
          type: pmText(item['unit_type']),
          sqft: pmDecimal(item['square_feet']),
          status: item['status'] === 'occupied' ? 'occupied' : 'vacant',
          lease_start: pmDay(item['lease_start']),
          lease_end: pmDay(item['lease_end']),
          in_place_rent: pmDecimal(item['rent']) ?? '0',
          market_rent: pmDecimal(item['market_rent']),
          balance_due: pmDecimal(item['balance_due']),
          unit_ref: pmText(item['unit_id']),
          property_ref: pmText(item['property_id']),
          lease_ref: pmText(item['lease_id']),
        });
        break;
      case 'delinquency':
        add(PM_DELINQUENCY_EVIDENCE, item['unit_id'], null, { unit: pmText(item['unit_number']), building: pmText(item['building']), balance_due: pmDecimal(item['balance_due']), days_past_due: pmDecimal(item['days_past_due']), unit_ref: pmText(item['unit_id']) });
        break;
      case 'leases': {
        const tenant = (item['tenant'] ?? {}) as Record<string, unknown>;
        if (!pmDay(item['start_date']) || pmDecimal(item['rent']) === null) {
          skipped += 1;
          break;
        }
        add(PM_LEASE_EVIDENCE, item['id'], pmTime(item['created_at']), {
          lease_ref: pmText(item['id']),
          unit_ref: pmText(item['unit_id']),
          property_ref: pmText(item['property_id']),
          status: pmText(item['status']),
          start: pmDay(item['start_date']),
          end: pmDay(item['end_date']),
          rent: pmDecimal(item['rent']),
          previous_rent: pmDecimal(item['previous_rent']),
          rent_changed_on: pmDay(item['rent_changed_on']),
          concession_monthly: pmDecimal(item['concession_monthly']) ?? '0',
          created_at: pmTime(item['created_at']),
          tenant_ref: pmText(tenant['id']),
          tenant_name: pmText(tenant['display_name']),
        });
        break;
      }
      case 'ledger': {
        const amount = pmDecimal(item['amount']);
        const date = pmDay(item['date']);
        if (!amount || !date) {
          skipped += 1;
          break;
        }
        add(PM_LEDGER_ENTRY_EVIDENCE, item['id'], pmTime(item['created_at']), { entry_ref: pmText(item['id']), lease_ref: pmText(item['lease_id']), unit_ref: pmText(item['unit_id']), kind: pmText(item['kind']), date, amount, created_at: pmTime(item['created_at']) });
        break;
      }
      case 'deposits': {
        const amount = pmDecimal(item['amount']);
        const date = pmDay(item['date']);
        if (!amount || !date) {
          skipped += 1;
          break;
        }
        add(PM_BANK_DEPOSIT_EVIDENCE, item['id'], null, { deposit_ref: pmText(item['id']), property_ref: pmText(item['property_id']), date, amount });
        break;
      }
      case 'gl-months': {
        const rental = pmDecimal(item['rental_income']);
        const opex = pmDecimal(item['operating_expenses']);
        const other = pmDecimal(item['other_income']) ?? '0';
        const month = pmText(item['month']);
        if (!rental || !opex || !month) {
          skipped += 1;
          break;
        }
        add(PM_T12_EVIDENCE, `${pmText(item['property_id'])}:${month}`, null, { month, rental_income: rental, other_income: other, operating_expenses: opex, net_operating_income: pmDecimal(item['net_operating_income']), property_ref: pmText(item['property_id']) });
        break;
      }
    }
  }
  return { records, count: items.length, skipped };
}

