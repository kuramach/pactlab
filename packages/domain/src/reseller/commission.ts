import { convert, percentOf, scaled, show } from './arithmetic';
import { commissionYears, type ProgramTerms } from './terms';

/**
 * The commission engine (T-093 Part 2). Deterministic: it reads only collected payments mirrored from
 * Stripe and the terms the reseller agreed to. "Revenue" is what was actually collected from the tagged
 * customer (already net of the customer discount and of refunds); customer-years run from that customer's
 * first collected payment; commission accrues on collection, never on booking.
 */

const DAY_MS = 86_400_000;

/** The date `years` calendar years after `from`, in UTC (29 February falls back to 28 February). */
export function addYears(from: Date, years: number): Date {
  const target = new Date(Date.UTC(from.getUTCFullYear() + years, from.getUTCMonth(), 1, from.getUTCHours(), from.getUTCMinutes(), from.getUTCSeconds(), from.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return target;
}

export const addDays = (from: Date, days: number): Date => new Date(from.getTime() + days * DAY_MS);

/** Which customer-year `at` falls in (1 from the first collected payment), or 0 before it. */
export function customerYear(firstCollectedAt: Date, at: Date): number {
  if (at < firstCollectedAt) return 0;
  let year = 1;
  while (at >= addYears(firstCollectedAt, year)) year += 1;
  return year;
}

/** The rate for a customer-year; "0" past the schedule. */
export function rateForYear(terms: ProgramTerms, year: number): string {
  if (year < 1 || year > commissionYears(terms)) return '0';
  return terms.ratesByCustomerYear[year - 1] ?? '0';
}

export interface RateWindow {
  readonly year: number;
  readonly rate: string;
  /** When this rate ends (the next anniversary), or null once commission has ended. */
  readonly until: Date | null;
  readonly ended: boolean;
}

/** What the portal shows plainly per customer: "Year 1 at <rate> until <date>". */
export function rateWindow(terms: ProgramTerms, firstCollectedAt: Date | null, at: Date): RateWindow | null {
  if (!firstCollectedAt) return null;
  const year = Math.max(1, customerYear(firstCollectedAt, at));
  const ended = year > commissionYears(terms);
  return { year, rate: rateForYear(terms, year), until: ended ? null : addYears(firstCollectedAt, year), ended };
}

/** Whether the customer discount still applies to a charge at `at` (no first payment yet: it does). */
export function customerDiscountApplies(terms: ProgramTerms, firstCollectedAt: Date | null, at: Date): boolean {
  if (terms.customerDiscount.months === 0) return false;
  if (!firstCollectedAt) return true;
  const end = new Date(firstCollectedAt);
  end.setUTCMonth(end.getUTCMonth() + terms.customerDiscount.months);
  return at < end;
}

export type ResellerStanding = 'ACTIVE' | 'EXITED' | 'TERMINATED_FOR_CAUSE';

export interface AttributionForAccrual {
  readonly resellerId: string;
  readonly customerOrgId: string;
  /** The customer's first collected payment, or null when this payment is the first. */
  readonly firstCollectedAt: Date | null;
  readonly selfDealing: boolean;
  readonly standing: ResellerStanding;
  /** When the reseller was terminated for cause; payments collected from then on earn nothing. */
  readonly terminatedAt: Date | null;
}

export interface CollectedPayment {
  readonly id: string;
  readonly customerOrgId: string;
  readonly collectedAt: Date;
  /** Collected, in the payment's own currency (already net of the customer discount). */
  readonly amount: string;
  readonly currency: string;
}

export type NoCommission = 'SELF_DEALING' | 'TERMINATED_FOR_CAUSE' | 'SCHEDULE_ENDED' | 'NOT_COLLECTED';

export interface Accrual {
  readonly earns: boolean;
  readonly reason: NoCommission | null;
  readonly customerYear: number;
  readonly rate: string;
  readonly amount: string;
  readonly currency: string;
  /** When the payment clears its refund-risk window and the commission becomes payable. */
  readonly clearsAt: Date;
}

/** The commission one collected payment accrues, at the rate of the customer's current year. */
export function accrue(terms: ProgramTerms, attribution: AttributionForAccrual, payment: CollectedPayment): Accrual {
  const first = attribution.firstCollectedAt ?? payment.collectedAt;
  const year = customerYear(first, payment.collectedAt);
  const clearsAt = addDays(payment.collectedAt, terms.clearanceDays);
  const zero = (reason: NoCommission): Accrual => ({ earns: false, reason, customerYear: year, rate: '0', amount: show(0n, payment.currency), currency: payment.currency, clearsAt });
  if (scaled(payment.amount) <= 0n) return zero('NOT_COLLECTED');
  if (attribution.selfDealing) return zero('SELF_DEALING');
  if (attribution.standing === 'TERMINATED_FOR_CAUSE' && attribution.terminatedAt && payment.collectedAt >= attribution.terminatedAt) return zero('TERMINATED_FOR_CAUSE');
  const rate = rateForYear(terms, year);
  if (scaled(rate) === 0n) return zero('SCHEDULE_ENDED');
  return { earns: true, reason: null, customerYear: year, rate, amount: show(percentOf(scaled(payment.amount), rate, payment.currency), payment.currency), currency: payment.currency, clearsAt };
}

// --- The ledger ------------------------------------------------------------------------------------

export type LedgerState = 'ACCRUED' | 'PAYABLE' | 'PAID';
export type LedgerKind = 'COMMISSION' | 'REVERSAL' | 'CLAWBACK';

/** One append-only ledger movement. Amounts are in the collected currency: never converted. */
export interface LedgerEntry {
  readonly id: string;
  readonly kind: LedgerKind;
  readonly paymentId: string;
  readonly customerOrgId: string;
  readonly customerYear: number;
  readonly rate: string;
  /** Signed: a reversal or clawback is negative. */
  readonly amount: string;
  readonly currency: string;
  readonly state: LedgerState;
  readonly at: Date;
  readonly clearsAt: Date;
  readonly payoutId: string | null;
}

/**
 * The movement a refund causes. Before payout, a reversal nets the commission inside the same state
 * (in clearance or payable). After payout, a clawback is payable at once: recovered from the next payout,
 * and the balance shows negative until it is.
 */
export function refundMovement(original: LedgerEntry, refunded: string, at: Date, id: string): LedgerEntry {
  const back = -percentOf(scaled(refunded), original.rate, original.currency);
  const paid = original.state === 'PAID';
  return {
    id,
    kind: paid ? 'CLAWBACK' : 'REVERSAL',
    paymentId: original.paymentId,
    customerOrgId: original.customerOrgId,
    customerYear: original.customerYear,
    rate: original.rate,
    amount: show(back, original.currency),
    currency: original.currency,
    state: paid ? 'PAYABLE' : original.state,
    at,
    clearsAt: paid ? at : original.clearsAt,
    payoutId: null,
  };
}

/** The ids of entries whose clearance has passed at `now` (they move from in-clearance to payable). */
export const clearedAt = (entries: readonly LedgerEntry[], now: Date): string[] =>
  entries.filter((entry) => entry.state === 'ACCRUED' && entry.clearsAt <= now).map((entry) => entry.id);

export interface Balance {
  readonly currency: string;
  readonly inClearance: string;
  /** May be negative: a clawback not yet recovered. */
  readonly payable: string;
  readonly paid: string;
}

/** The balance by state, one row per accrual currency (never summed across currencies). */
export function balances(entries: readonly LedgerEntry[]): Balance[] {
  const by = new Map<string, { ACCRUED: bigint; PAYABLE: bigint; PAID: bigint }>();
  for (const entry of entries) {
    const row = by.get(entry.currency) ?? { ACCRUED: 0n, PAYABLE: 0n, PAID: 0n };
    row[entry.state] += scaled(entry.amount);
    by.set(entry.currency, row);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, row]) => ({ currency, inClearance: show(row.ACCRUED, currency), payable: show(row.PAYABLE, currency), paid: show(row.PAID, currency) }));
}

export type PayoutRefusal = 'NOTHING_PAYABLE' | 'BELOW_MINIMUM' | 'NO_SELF_SERVE_MINIMUM';

export interface PayoutPlan {
  readonly ok: boolean;
  readonly refusal: PayoutRefusal | null;
  readonly currency: string;
  readonly amount: string;
  /** The payable entries the payout settles (negative clawbacks included: that is the recovery). */
  readonly entryIds: string[];
}

/** A self-serve payout of the whole payable balance in one accrual currency, above its minimum. */
export function planPayout(terms: ProgramTerms, entries: readonly LedgerEntry[], currency: string): PayoutPlan {
  const payable = entries.filter((entry) => entry.state === 'PAYABLE' && entry.currency === currency);
  const total = payable.reduce((sum, entry) => sum + scaled(entry.amount), 0n);
  const plan = (refusal: PayoutRefusal | null): PayoutPlan => ({ ok: refusal === null, refusal, currency, amount: show(total, currency), entryIds: refusal === null ? payable.map((entry) => entry.id) : [] });
  const minimum = terms.payoutMinimum[currency];
  if (total <= 0n) return plan('NOTHING_PAYABLE');
  if (minimum === undefined) return plan('NO_SELF_SERVE_MINIMUM');
  if (total < scaled(minimum)) return plan('BELOW_MINIMUM');
  return plan(null);
}

export interface PayoutConversion {
  readonly amount: string;
  readonly currency: string;
  readonly payoutAmount: string;
  readonly payoutCurrency: string;
  /** Null when no conversion happened. */
  readonly rate: string | null;
  readonly rateDate: string | null;
}

/**
 * The payout in the reseller's payout currency. The rate and its date are Stripe's (recorded on the
 * payout); the ledger keeps the collected currency's amount.
 */
export function payoutConversion(amount: string, currency: string, payoutCurrency: string, fx: { rate: string; date: string } | null): PayoutConversion {
  if (payoutCurrency === currency) return { amount, currency, payoutAmount: amount, payoutCurrency, rate: null, rateDate: null };
  if (!fx) throw new RangeError(`A ${currency} to ${payoutCurrency} payout needs the rate used and its date`);
  return { amount, currency, payoutAmount: show(convert(scaled(amount), fx.rate, payoutCurrency), payoutCurrency), payoutCurrency, rate: fx.rate, rateDate: fx.date };
}
