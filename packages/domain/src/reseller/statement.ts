import { scaled, show } from './arithmetic';
import type { LedgerEntry, LedgerState, PayoutConversion } from './commission';

/** A monthly statement (T-093 Part 2): customer, charge, rate, amount, state; and the payouts made. */
export interface StatementLine {
  readonly id: string;
  readonly at: Date;
  readonly customer: string;
  readonly kind: LedgerEntry['kind'];
  readonly charge: string | null;
  readonly customerYear: number;
  readonly rate: string;
  readonly amount: string;
  readonly currency: string;
  readonly state: LedgerState;
}

export interface Statement {
  readonly period: string;
  readonly lines: StatementLine[];
  /** One total per accrual currency. */
  readonly totals: { currency: string; amount: string }[];
  readonly payouts: (PayoutConversion & { id: string; at: Date })[];
}

/** "2026-11": the calendar month in UTC. */
export const periodOf = (at: Date): string => `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`;

export function statement(input: {
  period: string;
  entries: readonly LedgerEntry[];
  customerName: (organizationId: string) => string;
  charges: ReadonlyMap<string, string>;
  payouts: readonly (PayoutConversion & { id: string; at: Date })[];
}): Statement {
  const inPeriod = input.entries.filter((entry) => periodOf(entry.at) === input.period).sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id));
  const totals = new Map<string, bigint>();
  for (const entry of inPeriod) totals.set(entry.currency, (totals.get(entry.currency) ?? 0n) + scaled(entry.amount));
  return {
    period: input.period,
    lines: inPeriod.map((entry) => ({
      id: entry.id,
      at: entry.at,
      customer: input.customerName(entry.customerOrgId),
      kind: entry.kind,
      charge: entry.kind === 'COMMISSION' ? (input.charges.get(entry.paymentId) ?? null) : null,
      customerYear: entry.customerYear,
      rate: entry.rate,
      amount: entry.amount,
      currency: entry.currency,
      state: entry.state,
    })),
    totals: [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount: show(amount, currency) })),
    payouts: input.payouts.filter((payout) => periodOf(payout.at) === input.period),
  };
}
