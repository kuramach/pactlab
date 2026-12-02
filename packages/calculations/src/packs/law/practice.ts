import { D, parseDecimal } from '../../metrics/decimal';
import type { PackRuleEvidence } from '../rule-types';
import { STRUCTURE_ITEM } from '../structure';

/**
 * The law firm pack's model (T-209, ADR 0081): deterministic reads of the imported rows, decimal-only. The two
 * entities and each office's regime; fees by year, client, fee arrangement and originator; the ageing reports;
 * carrier panel rates; the partner register; the conflicts-check record and the trust reconciliations. Every
 * figure keeps the rows it rests on, so a finding cites them by year. Originators and partners are pseudonymous
 * references (rule 7). Nothing here is a legal conclusion: regimes are stated as each state's rule is recorded
 * here, for counsel to confirm.
 */
export const LAW_PRACTICE_VERSION = 'law-practice-1';

export const LAW_OFFICE = 'law.office';
export const LAW_ENTITY_ITEM = 'law.entity_item';
export const LAW_BILLING_MONTH = 'law.billing_month';
export const LAW_AGEING_BAND = 'law.ageing_band';
export const LAW_PANEL_RATE = 'law.panel_rate';
export const LAW_PARTNER = 'law.partner';
export const LAW_CONFLICT_HIT = 'law.conflict_hit';
export const LAW_TRUST_RECONCILIATION = 'law.trust_reconciliation';

type Decimal = InstanceType<typeof D>;
const text = (row: PackRuleEvidence, field: string) => (row.canonical[field] ?? '').trim();
const lower = (row: PackRuleEvidence, field: string) => text(row, field).toLowerCase();
const amount = (row: PackRuleEvidence, field: string) => parseDecimal(row.canonical[field]) ?? new D(0);
const yes = (row: PackRuleEvidence, field: string) => /^(?:y|yes|true|1)$/i.test(text(row, field));
const of = (evidence: readonly PackRuleEvidence[], type: string) => evidence.filter((row) => row.evidenceType === type);
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

// ---- The two-entity structure ----

/**
 * One structure pattern (T-210c): the law pack reads the shared structure register (`../structure`) against counsel's
 * ownership regime register. A pact that imported the law pack's own two-entity map (`LAW_ENTITY_MAP`) before then
 * keeps reading it, with the regimes below, until the structure register is imported; then the shared rules take over
 * and the map is ignored. The map, `regimeOf` and the leak reads are retired in a later contract step.
 */
export const onSharedRegister = (evidence: readonly PackRuleEvidence[]) => evidence.some((row) => row.evidenceType === STRUCTURE_ITEM);

/**
 * Legacy (pacts on `LAW_ENTITY_MAP` only, T-210c). Who may own a law practice, by the office's state, as this pack
 * recorded it (Kumar, 2026-11-30): most states keep
 * a version of ABA Model Rule 5.4, under which nonlawyers may not own a practice or share its legal fees; Arizona
 * licenses alternative business structures; Utah's Supreme Court runs a regulatory sandbox. Counsel confirms each.
 */
export type OwnershipRegime = 'STANDARD' | 'ARIZONA_ABS' | 'UTAH_SANDBOX';
export const REGIME_LABELS: Readonly<Record<OwnershipRegime, string>> = {
  STANDARD: 'standard prohibition (nonlawyers may not own the practice or share its fees)',
  ARIZONA_ABS: 'Arizona alternative business structure (licensed by the Arizona Supreme Court)',
  UTAH_SANDBOX: 'Utah regulatory sandbox (authorized by the Utah Supreme Court)',
};

export function regimeOf(state: string): OwnershipRegime {
  const code = state.trim().toUpperCase();
  if (code === 'AZ' || code === 'ARIZONA') return 'ARIZONA_ABS';
  if (code === 'UT' || code === 'UTAH') return 'UTAH_SANDBOX';
  return 'STANDARD';
}

/** Items that are the practice itself: where the state's rule applies, they belong with the lawyer-owned entity. */
export const PRACTICE_KINDS = ['legal_fees', 'lawyer_staff', 'client_trust_account', 'client_files'] as const;
export type PracticeKind = (typeof PRACTICE_KINDS)[number];
export const PRACTICE_KIND_LABELS: Readonly<Record<PracticeKind, string>> = {
  legal_fees: 'legal fee revenue',
  lawyer_staff: 'lawyers employed',
  client_trust_account: 'a client trust account',
  client_files: 'client files',
};
const isPracticeKind = (kind: string): kind is PracticeKind => (PRACTICE_KINDS as readonly string[]).includes(kind);

export interface Office {
  readonly office: string;
  readonly state: string;
  readonly regime: OwnershipRegime;
  readonly lawyers: Decimal;
  readonly row: PackRuleEvidence;
}

export interface EntityItem {
  readonly item: string;
  readonly kind: string;
  readonly entity: 'MSO' | 'PC' | 'OTHER';
  readonly office: string | null;
  readonly annualAmount: Decimal | null;
  readonly headcount: Decimal | null;
  readonly row: PackRuleEvidence;
}

export function offices(evidence: readonly PackRuleEvidence[]): Office[] {
  return of(evidence, LAW_OFFICE)
    .map((row) => ({ office: text(row, 'office'), state: text(row, 'state').toUpperCase(), regime: regimeOf(text(row, 'state')), lawyers: amount(row, 'lawyers'), row }))
    .sort((a, b) => a.office.localeCompare(b.office));
}

export function entityItems(evidence: readonly PackRuleEvidence[]): EntityItem[] {
  return of(evidence, LAW_ENTITY_ITEM).map((row) => {
    const entity = text(row, 'entity').toUpperCase();
    return {
      item: text(row, 'item'),
      kind: lower(row, 'kind'),
      entity: entity === 'MSO' ? 'MSO' : entity === 'PC' || entity === 'PRACTICE' || entity === 'PLLC' || entity === 'PA' ? 'PC' : 'OTHER',
      office: text(row, 'office') || null,
      annualAmount: parseDecimal(row.canonical['annual_amount']),
      headcount: parseDecimal(row.canonical['headcount']),
      row,
    };
  });
}

/**
 * A practice item on the MSO's side, where the rule of a state it touches keeps it with lawyers. An item naming an
 * office reads that office's state; a firm-wide item reads every office, and leaks when any is under the standard
 * prohibition. An office missing from the register reads as standard (the stricter reading), and says so.
 */
export interface Leak {
  readonly item: EntityItem;
  readonly kind: PracticeKind;
  readonly offices: readonly Office[];
  readonly unknownOffice: boolean;
}

export function structureLeaks(evidence: readonly PackRuleEvidence[]): Leak[] {
  const register = offices(evidence);
  const leaks: Leak[] = [];
  for (const item of entityItems(evidence)) {
    if (item.entity !== 'MSO' || !isPracticeKind(item.kind)) continue;
    const named = item.office ? register.filter((office) => office.office.toLowerCase() === item.office?.toLowerCase()) : register;
    const unknownOffice = Boolean(item.office) && named.length === 0;
    const standard = named.filter((office) => office.regime === 'STANDARD');
    if (standard.length === 0 && !unknownOffice && named.length > 0) continue;
    leaks.push({ item, kind: item.kind, offices: standard, unknownOffice });
  }
  return leaks;
}

// ---- Fees by year: realization, collection, fee mix, panels, origination ----

export interface BillingRow {
  readonly month: string;
  readonly client: string;
  readonly arrangement: string;
  readonly originator: string;
  readonly panel: boolean;
  readonly standard: Decimal;
  readonly billed: Decimal;
  readonly collected: Decimal | null;
  readonly row: PackRuleEvidence;
}

export function billingRows(evidence: readonly PackRuleEvidence[]): BillingRow[] {
  return of(evidence, LAW_BILLING_MONTH)
    .filter((row) => MONTH.test(text(row, 'month')))
    .map((row) => ({
      month: text(row, 'month'),
      client: text(row, 'client'),
      arrangement: lower(row, 'fee_arrangement') || 'hourly',
      originator: text(row, 'originator'),
      panel: yes(row, 'panel'),
      standard: amount(row, 'standard_value'),
      billed: amount(row, 'billed'),
      collected: parseDecimal(row.canonical['collected']),
      row,
    }));
}

export const sumOf = <T>(items: readonly T[], value: (item: T) => Decimal) => items.reduce((total, item) => total.plus(value(item)), new D(0));

/** The twelve calendar months ending with the latest month in the export, when all twelve are there. */
export function trailingWindow(rows: readonly BillingRow[]): { months: string[]; rows: BillingRow[]; complete: boolean } | null {
  const months = [...new Set(rows.map((row) => row.month))].sort();
  const last = months.at(-1);
  if (!last) return null;
  const [year, month] = last.split('-').map(Number) as [number, number];
  const window = Array.from({ length: 12 }, (_, index) => {
    const offset = month - 1 - (11 - index);
    const y = year + Math.floor(offset / 12);
    const m = ((offset % 12) + 12) % 12;
    return `${y}-${String(m + 1).padStart(2, '0')}`;
  });
  return { months: window, rows: rows.filter((row) => window.includes(row.month)), complete: window.every((entry) => months.includes(entry)) };
}

export interface Share {
  readonly key: string;
  readonly billed: Decimal;
  readonly share: Decimal;
  readonly rows: readonly BillingRow[];
}

/** Fees grouped by a key, largest first, each as a share of all fees in the rows. */
export function sharesBy(rows: readonly BillingRow[], keyOf: (row: BillingRow) => string): Share[] {
  const total = sumOf(rows, (row) => row.billed);
  const groups = new Map<string, BillingRow[]>();
  for (const row of rows) groups.set(keyOf(row), [...(groups.get(keyOf(row)) ?? []), row]);
  return [...groups.entries()]
    .map(([key, grouped]) => {
      const billed = sumOf(grouped, (row) => row.billed);
      return { key, billed, share: total.gt(0) ? billed.div(total) : new D(0), rows: grouped };
    })
    .sort((a, b) => b.billed.comparedTo(a.billed) || a.key.localeCompare(b.key));
}

/** Fee arrangements and the risk each carries to the earnings read (stated, never priced). */
export const FEE_ARRANGEMENTS = ['hourly', 'contingency', 'flat', 'subscription'] as const;
export const FEE_MIX_READ: Readonly<Record<(typeof FEE_ARRANGEMENTS)[number], string>> = {
  hourly: 'hourly fees move with realization and the rates clients and carriers accept',
  contingency: 'contingency fees arrive when matters resolve, so a year can swing and recorded time is not yet revenue',
  flat: 'flat fees carry scope risk: a matter that runs long costs the firm, not the client',
  subscription: 'subscription fees recur, and read closest to contracted revenue',
};

// ---- Ageing ----

export interface AgeingReport {
  readonly asOf: string;
  readonly ledger: 'wip' | 'ar';
  readonly total: Decimal;
  readonly over90: Decimal;
  readonly rows: readonly PackRuleEvidence[];
}

/** Each ledger's latest report in each year: the balance and what is over 90 days. */
export function ageingByYear(evidence: readonly PackRuleEvidence[]): AgeingReport[] {
  const reports = new Map<string, PackRuleEvidence[]>();
  for (const row of of(evidence, LAW_AGEING_BAND)) {
    const ledger = lower(row, 'ledger') === 'ar' ? 'ar' : 'wip';
    const asOf = text(row, 'as_of').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) continue;
    reports.set(`${ledger}|${asOf}`, [...(reports.get(`${ledger}|${asOf}`) ?? []), row]);
  }
  const latest = new Map<string, AgeingReport>();
  for (const [key, rows] of reports) {
    const [ledger, asOf] = key.split('|') as ['wip' | 'ar', string];
    const over90 = sumOf(
      rows.filter((row) => /^(?:91|181|over|>)/.test(lower(row, 'band')) || /\+$/.test(lower(row, 'band'))),
      (row) => amount(row, 'amount'),
    );
    const report = { asOf, ledger, total: sumOf(rows, (row) => amount(row, 'amount')), over90, rows };
    const slot = `${ledger}|${asOf.slice(0, 4)}`;
    if (!latest.has(slot) || (latest.get(slot)?.asOf ?? '') < asOf) latest.set(slot, report);
  }
  return [...latest.values()].sort((a, b) => a.ledger.localeCompare(b.ledger) || a.asOf.localeCompare(b.asOf));
}

// ---- Panel rates ----

export interface PanelRateSeries {
  readonly carrier: string;
  readonly timekeeper: string;
  readonly years: readonly { readonly year: string; readonly rate: Decimal; readonly row: PackRuleEvidence }[];
}

export function panelRates(evidence: readonly PackRuleEvidence[]): PanelRateSeries[] {
  const series = new Map<string, { year: string; rate: Decimal; row: PackRuleEvidence }[]>();
  for (const row of of(evidence, LAW_PANEL_RATE)) {
    const year = text(row, 'year').slice(0, 4);
    if (!/^\d{4}$/.test(year)) continue;
    const key = `${text(row, 'carrier')}|${lower(row, 'timekeeper')}`;
    series.set(key, [...(series.get(key) ?? []), { year, rate: amount(row, 'hourly_rate'), row }]);
  }
  return [...series.entries()]
    .map(([key, years]) => {
      const [carrier = '', timekeeper = ''] = key.split('|');
      return { carrier, timekeeper, years: years.sort((a, b) => a.year.localeCompare(b.year)) };
    })
    .sort((a, b) => a.carrier.localeCompare(b.carrier) || a.timekeeper.localeCompare(b.timekeeper));
}

// ---- Partners ----

export interface Partner {
  readonly ref: string;
  readonly age: Decimal | null;
  readonly tenure: Decimal | null;
  readonly msoEquity: boolean;
  readonly guaranteeYears: Decimal;
  readonly nonCompete: boolean;
  readonly barStatus: string;
  readonly discipline: string;
  readonly row: PackRuleEvidence;
}

export function partners(evidence: readonly PackRuleEvidence[]): Partner[] {
  return of(evidence, LAW_PARTNER).map((row) => ({
    ref: text(row, 'partner_ref'),
    age: parseDecimal(row.canonical['age']),
    tenure: parseDecimal(row.canonical['tenure_years']),
    msoEquity: yes(row, 'mso_equity'),
    guaranteeYears: amount(row, 'guarantee_years'),
    nonCompete: yes(row, 'non_compete'),
    barStatus: lower(row, 'bar_status') || 'active',
    discipline: text(row, 'discipline'),
    row,
  }));
}

// ---- Conflicts and trust ----

export function unresolvedAdverse(evidence: readonly PackRuleEvidence[]): PackRuleEvidence[] {
  return of(evidence, LAW_CONFLICT_HIT).filter((row) => lower(row, 'relation') === 'adverse' && lower(row, 'matter_status') === 'open' && !['cleared', 'waiver', 'waived'].includes(lower(row, 'resolution')));
}

export interface TrustGap {
  readonly account: string;
  readonly from: string;
  readonly to: string;
  /** Months between the first and last on record with no row, or a row not reconciled three ways. */
  readonly missing: readonly string[];
  readonly unreconciled: readonly { readonly month: string; readonly differences: string; readonly row: PackRuleEvidence }[];
  readonly rows: readonly PackRuleEvidence[];
}

const monthsBetween = (from: string, to: string) => {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m === 13) [y, m] = [y + 1, 1];
  }
  return out;
};

/**
 * Each trust account's months from its first to its last row: a month with no row, or whose bank, book and client
 * ledger balances differ, or that has no reconciliation date, is a gap. A gap is a noted gap, never a clean pass.
 */
export function trustGaps(evidence: readonly PackRuleEvidence[]): TrustGap[] {
  const byAccount = new Map<string, PackRuleEvidence[]>();
  for (const row of of(evidence, LAW_TRUST_RECONCILIATION)) if (MONTH.test(text(row, 'month'))) byAccount.set(text(row, 'account'), [...(byAccount.get(text(row, 'account')) ?? []), row]);
  const gaps: TrustGap[] = [];
  for (const [account, rows] of [...byAccount.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const months = rows.map((row) => text(row, 'month')).sort();
    const from = months[0] as string;
    const to = months.at(-1) as string;
    const seen = new Set(months);
    const missing = monthsBetween(from, to).filter((month) => !seen.has(month));
    const unreconciled = rows
      .map((row) => {
        const bank = amount(row, 'bank_balance');
        const book = amount(row, 'book_balance');
        const ledgers = amount(row, 'client_ledgers');
        const differences = [
          !bank.eq(book) ? `bank ${bank.toFixed(2)} against book ${book.toFixed(2)}` : '',
          !book.eq(ledgers) ? `book ${book.toFixed(2)} against client ledgers ${ledgers.toFixed(2)}` : '',
          text(row, 'reconciled_on') ? '' : 'no reconciliation date',
        ].filter(Boolean);
        return { month: text(row, 'month'), differences: differences.join('; '), row };
      })
      .filter((entry) => entry.differences)
      .sort((a, b) => a.month.localeCompare(b.month));
    if (missing.length || unreconciled.length) gaps.push({ account, from, to, missing, unreconciled, rows });
  }
  return gaps;
}
