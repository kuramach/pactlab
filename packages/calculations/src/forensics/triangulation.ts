import { D, parseDecimal } from '../metrics/decimal';
import { FORENSIC_THRESHOLDS } from './checks';
import { FORENSICS_VERSION, type ForensicResult, type LedgerTransaction } from './types';

/** One independent system's figure per period, with the evidence it rests on. */
export interface PeriodFigure {
  readonly period: string;
  readonly amount: string;
  readonly evidenceIds: readonly string[];
}

export interface TriangulationSide {
  readonly system: string;
  /** Connection or credential identity: two sides must differ to count as independent. */
  readonly sourceKey: string;
  readonly figures: readonly PeriodFigure[];
}

export interface TriangulationOutcome {
  readonly result: ForensicResult;
  /** True when every period compared agrees within tolerance and the sides are independent: level 5. */
  readonly agrees: boolean;
  readonly periods: readonly { readonly period: string; readonly left: string; readonly right: string; readonly delta: string; readonly within: boolean }[];
}

/** Calendar quarter of a YYYY-MM-DD date. */
export function quarterOf(date: string): string {
  return `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
}

/** One dated amount a period total is summed from: an invoice, a line, a payout. */
export interface DatedAmount {
  /** YYYY-MM-DD. */
  readonly date: string;
  /** Decimal string. */
  readonly amount: string;
  readonly evidenceId: string;
}

/** How many records of each period a result cites; the totals use every one. */
export const CITED_PER_PERIOD = 3;

/**
 * Totals by calendar quarter, in decimal, with the first records of each quarter as its citations.
 * A record with an unreadable date or amount is left out and counted, never guessed.
 */
export function quarterlyTotals(items: readonly DatedAmount[]): { readonly figures: readonly PeriodFigure[]; readonly skipped: number } {
  const totals = new Map<string, { sum: InstanceType<typeof D>; ids: string[] }>();
  let skipped = 0;
  for (const item of items) {
    const amount = parseDecimal(item.amount);
    if (!amount || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      skipped += 1;
      continue;
    }
    const period = quarterOf(item.date);
    const entry = totals.get(period) ?? { sum: new D(0), ids: [] };
    entry.sum = entry.sum.plus(amount);
    if (entry.ids.length < CITED_PER_PERIOD) entry.ids.push(item.evidenceId);
    totals.set(period, entry);
  }
  return {
    figures: [...totals]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([period, entry]) => ({ period, amount: entry.sum.toFixed(), evidenceIds: entry.ids })),
    skipped,
  };
}

/**
 * Two independent systems' figures by period: agreement in every period compared, within the stated
 * tolerance of the larger figure, raises them to level 5; a mismatch in any period is a −1 draft
 * citing both sides. The same provider, or the same credential, is never independent.
 * `subject` names the figure compared ("Revenue"); without it the left system is named.
 */
export function triangulate(
  left: TriangulationSide,
  right: TriangulationSide,
  tolerance: string = FORENSIC_THRESHOLDS.TRIANGULATION_TOLERANCE,
  subjectOrOptions?:
    | string
    | {
        /** Names the figure compared ("Revenue"); without it the left system is named. */
        readonly subject?: string;
        /** The right side may fall short of the left by this much more (a processor's fees); never exceed it by more than the tolerance. */
        readonly rightShortfallAllowance?: string;
        /** A stable key for the pair; defaults to the two systems' names. */
        readonly key?: string;
      },
): TriangulationOutcome {
  const options = typeof subjectOrOptions === 'string' ? { subject: subjectOrOptions } : (subjectOrOptions ?? {});
  const subject = options.subject;
  const tol = new D(tolerance);
  if (tol.lt(0) || tol.gt(1)) throw new Error('Tolerance must be between 0 and 1');
  const allowance = new D(options.rightShortfallAllowance ?? '0');
  if (allowance.lt(0) || allowance.gt(1)) throw new Error('Allowance must be between 0 and 1');
  const key = options.key ?? `triangulation:${left.system}:${right.system}`;
  const thresholds = { TRIANGULATION_TOLERANCE: tolerance, ...(options.rightShortfallAllowance ? { PROCESSOR_FEE_ALLOWANCE: options.rightShortfallAllowance } : {}) };
  const independent = left.system !== right.system && left.sourceKey !== right.sourceKey;
  const rights = new Map(right.figures.map((f) => [f.period, f]));
  const periods = left.figures
    .flatMap((l) => {
      const r = rights.get(l.period);
      if (!r) return [];
      const a = parseDecimal(l.amount) ?? new D(0);
      const b = parseDecimal(r.amount) ?? new D(0);
      const larger = D.max(a.abs(), b.abs());
      const delta = a.minus(b).abs();
      const share = larger.isZero() ? new D(0) : delta.dividedBy(larger);
      const limit = b.lt(a) ? tol.plus(allowance) : tol;
      return [{ period: l.period, left: a.toFixed(), right: b.toFixed(), delta: delta.toFixed(), share, within: share.lte(limit), evidenceIds: [...l.evidenceIds, ...r.evidenceIds] }];
    })
    .sort((x, y) => (x.period < y.period ? -1 : 1));
  const shape = (rows: typeof periods) => rows.map(({ period, left: l, right: r, delta, within }) => ({ period, left: l, right: r, delta, within }));
  const base = { check: 'TRIANGULATION' as const, version: FORENSICS_VERSION as typeof FORENSICS_VERSION, key, thresholds };
  if (!independent || periods.length === 0)
    return {
      agrees: false,
      periods: shape(periods),
      result: { ...base, outcome: 'NOT_AVAILABLE', direction: 0, period: null, title: `${subject ?? left.system} cannot be compared with ${right.system}`, detail: !independent ? 'The two sides are not independent systems.' : right.figures.length === 0 ? `There are no ${right.system} figures to compare.` : left.figures.length === 0 ? `There are no ${left.system} figures to compare.` : 'They share no period.', figures: {}, evidenceIds: [] },
    };
  const misses = periods.filter((p) => !p.within);
  const worst = [...periods].sort((x, y) => y.share.comparedTo(x.share))[0] as (typeof periods)[number];
  const worstPct = worst.share.times(100).toDecimalPlaces(1, D.ROUND_HALF_EVEN).toFixed(1);
  if (misses.length === 0)
    return {
      agrees: true,
      periods: shape(periods),
      result: { ...base, outcome: 'PASS', direction: 0, period: null, title: `${subject ?? left.system} verified against ${right.system}: matches within ${worstPct}%`, detail: `${periods.length} period${periods.length === 1 ? '' : 's'} compared; the largest difference is ${worstPct}% (${worst.period}).`, figures: { periods: String(periods.length), largestDifferenceShare: worst.share.toDecimalPlaces(4).toFixed() }, evidenceIds: periods.flatMap((p) => p.evidenceIds).slice(0, 25) },
    };
  return {
    agrees: false,
    periods: shape(periods),
    result: {
      ...base,
      outcome: 'FLAG',
      direction: -1,
      period: misses.map((m) => m.period).join(', '),
      title: subject ? `${subject} in ${left.system} doesn't match ${right.system}` : `${left.system} doesn't match ${right.system}`,
      detail: `In ${misses.length} of ${periods.length} periods the two systems differ by more than ${new D(tolerance).times(100).toFixed()}%${allowance.gt(0) ? ` (${allowance.times(100).toFixed()}% more allowed below ${left.system} for fees)` : ''} (largest ${worstPct}% in ${worst.period}: ${worst.left} against ${worst.right}). Ask the seller to reconcile them.`,
      figures: { periods: String(periods.length), mismatched: String(misses.length), largestDifferenceShare: worst.share.toDecimalPlaces(4).toFixed() },
      evidenceIds: misses.flatMap((m) => m.evidenceIds).slice(0, 25),
    },
  };
}

/** Calendar quarters in date order between two YYYY-MM-DD dates, inclusive of the quarters they fall in. */
function quarterBounds(period: string): { start: string; end: string } {
  const year = Number(period.slice(0, 4));
  const q = Number(period.slice(6));
  const startMonth = (q - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
  return { start: `${year}-${String(startMonth).padStart(2, '0')}-01`, end: `${year}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}` };
}

/**
 * The span a side's records cover in whole months: from its earliest date (the next month's first day
 * unless that date is a 1st) to its latest (the previous month's last day unless that date ends a month).
 * A partly covered month at either end is never compared.
 */
export function wholeMonthCoverage(dates: Iterable<string>): { start: string; end: string } | null {
  let min: string | null = null;
  let max: string | null = null;
  for (const date of dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (min === null || date < min) min = date;
    if (max === null || date > max) max = date;
  }
  if (!min || !max) return null;
  const [y1, m1, d1] = min.split('-').map(Number) as [number, number, number];
  const start = d1 === 1 ? min : new Date(Date.UTC(y1, m1, 1)).toISOString().slice(0, 10);
  const [y2, m2, d2] = max.split('-').map(Number) as [number, number, number];
  const monthEnd = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
  const end = d2 === monthEnd ? max : new Date(Date.UTC(y2, m2 - 1, 0)).toISOString().slice(0, 10);
  return start <= end ? { start, end } : null;
}

/** Sums dated amounts by calendar quarter, keeping only quarters wholly inside `within`. */
export function byCompleteQuarter(
  rows: readonly { readonly date: string; readonly amount: string; readonly evidenceId: string }[],
  within: { readonly start: string; readonly end: string } | null,
): PeriodFigure[] {
  if (!within) return [];
  const totals = new Map<string, { amount: InstanceType<typeof D>; evidenceIds: string[] }>();
  for (const row of rows) {
    const amount = parseDecimal(row.amount);
    if (!amount || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
    const period = quarterOf(row.date);
    const bounds = quarterBounds(period);
    if (bounds.start < within.start || bounds.end > within.end) continue;
    const entry = totals.get(period) ?? { amount: new D(0), evidenceIds: [] };
    entry.amount = entry.amount.plus(amount);
    if (entry.evidenceIds.length < 25) entry.evidenceIds.push(row.evidenceId);
    totals.set(period, entry);
  }
  return [...totals].sort(([a], [b]) => (a < b ? -1 : 1)).map(([period, e]) => ({ period, amount: e.amount.toFixed(), evidenceIds: e.evidenceIds }));
}

/** One posted bank transaction as the bank feed normalizes it: a direction and an amount without a sign. */
export interface BankTransaction {
  readonly evidenceId: string;
  readonly accountKey: string;
  readonly direction: 'IN' | 'OUT';
  readonly amount: string;
  readonly date: string;
  readonly counterparty: string | null;
}

/** Money moved between the company's own accounts ("Online Transfer from Checking"): never revenue. A processor's "STRIPE TRANSFER" payout is not one. */
export const OWN_TRANSFER_PATTERN = /\btransfer\s+(?:from|to)\b|\b(?:online|internal|book)\s+transfer\b/i;
/** Deposits a processor pays out, by the name the bank gives them. */
export const STRIPE_DEPOSIT_PATTERN = /\bstripe\b/i;

/** Deposits: money in, leaving out transfers between the company's own accounts. */
export function bankDeposits(transactions: readonly BankTransaction[]): BankTransaction[] {
  return transactions.filter((t) => t.direction === 'IN' && !(t.counterparty && OWN_TRANSFER_PATTERN.test(t.counterparty)));
}

/** A date range covering both sides' whole months, or null when they share none. */
export function sharedCoverage(...sides: readonly ({ readonly start: string; readonly end: string } | null)[]): { start: string; end: string } | null {
  if (sides.some((s) => s === null)) return null;
  const spans = sides as readonly { readonly start: string; readonly end: string }[];
  const start = spans.reduce((a, s) => (s.start > a ? s.start : a), spans[0]?.start ?? '');
  const end = spans.reduce((a, s) => (s.end < a ? s.end : a), spans[0]?.end ?? '');
  return start && end && start <= end ? { start, end } : null;
}

export interface BankTriangulationInput {
  /** The verified ledger's invoices (QuickBooks), or none when no ledger is connected. */
  readonly ledger: { readonly system: string; readonly sourceKey: string; readonly transactions: readonly LedgerTransaction[] } | null;
  /** Every connected bank feed together: deposits are compared across all the company's accounts. */
  readonly bank: { readonly system: string; readonly sourceKey: string; readonly transactions: readonly BankTransaction[] };
  /** Stripe's billed invoice lines, from the pact's Stripe connection, or none. */
  readonly stripe: { readonly system: string; readonly sourceKey: string; readonly lines: readonly { readonly evidenceId: string; readonly amount: string; readonly date: string }[] } | null;
}

/**
 * The bank feed's two comparisons (ADR 0078 §3d), by complete calendar quarter inside the span both
 * sides cover: ledger revenue (invoices) against every deposit except transfers between the company's own
 * accounts; and Stripe's billed revenue against the deposits the bank names as Stripe's, allowing for
 * Stripe's fees. Each is a pass (level 5 for the figures it covers), a cited mismatch, or not comparable.
 */
export function bankTriangulations(input: BankTriangulationInput): { readonly ledgerBank: TriangulationOutcome | null; readonly stripeBank: TriangulationOutcome | null } {
  const bankCoverage = wholeMonthCoverage(input.bank.transactions.map((t) => t.date));
  const deposits = bankDeposits(input.bank.transactions);
  let ledgerBank: TriangulationOutcome | null = null;
  if (input.ledger) {
    const invoices = input.ledger.transactions.filter((t) => t.kind === 'INVOICE' && !t.voided);
    const within = sharedCoverage(wholeMonthCoverage(invoices.map((t) => t.txnDate)), bankCoverage);
    ledgerBank = triangulate(
      { system: `Ledger revenue (${input.ledger.system})`, sourceKey: input.ledger.sourceKey, figures: byCompleteQuarter(invoices.map((t) => ({ date: t.txnDate, amount: t.amount, evidenceId: t.evidenceId })), within) },
      { system: `bank deposits (${input.bank.system})`, sourceKey: input.bank.sourceKey, figures: byCompleteQuarter(deposits.map((t) => ({ date: t.date, amount: t.amount, evidenceId: t.evidenceId })), within) },
      FORENSIC_THRESHOLDS.TRIANGULATION_TOLERANCE,
      { key: 'triangulation:ledger-bank' },
    );
  }
  let stripeBank: TriangulationOutcome | null = null;
  if (input.stripe) {
    const payouts = deposits.filter((t) => t.counterparty && STRIPE_DEPOSIT_PATTERN.test(t.counterparty));
    const within = sharedCoverage(wholeMonthCoverage(input.stripe.lines.map((l) => l.date)), bankCoverage);
    stripeBank = triangulate(
      { system: `Stripe revenue (${input.stripe.system})`, sourceKey: input.stripe.sourceKey, figures: byCompleteQuarter(input.stripe.lines, within) },
      { system: `Stripe payouts in the bank (${input.bank.system})`, sourceKey: input.bank.sourceKey, figures: byCompleteQuarter(payouts.map((t) => ({ date: t.date, amount: t.amount, evidenceId: t.evidenceId })), within) },
      FORENSIC_THRESHOLDS.TRIANGULATION_TOLERANCE,
      { key: 'triangulation:stripe-bank', rightShortfallAllowance: FORENSIC_THRESHOLDS.PROCESSOR_FEE_ALLOWANCE },
    );
  }
  return { ledgerBank, stripeBank };
}
