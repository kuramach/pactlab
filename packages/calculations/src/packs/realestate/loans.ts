import { parseDecimal } from '../../metrics/decimal';
import type { PackRuleEvidence } from '../rule-types';
import type { Decimal } from '../multifamily/shared';

/**
 * The shared real-estate loan and structured-capital layer (T-239): `realestate.loan_terms` rows, read the same way
 * by every real-estate pack. Evidence only: each loan as its documents state it, and each new-debt quote. No debt
 * service or refinance model lives here; a check that needs one builds it on top (the multifamily assumable-debt
 * lens, T-245, T-246).
 */
export const LOAN_TERMS = 'realestate.loan_terms';

export type LoanKind = 'existing' | 'quote';
export type LoanPosition = 'senior' | 'mezzanine' | 'preferred';
export type LoanInstrument = 'agency' | 'hud' | 'bank' | 'cmbs' | 'private';
export type AssumptionTerms = 'permitted' | 'lender_consent' | 'barred';

export interface LoanTerms {
  readonly evidenceId: string;
  readonly loanId: string;
  readonly kind: LoanKind;
  readonly lender: string;
  readonly position: string;
  readonly instrument: string;
  readonly program: string | null;
  /** Annual rate in percent, as stated (3.40 is 3.40%). */
  readonly ratePct: Decimal | null;
  readonly balance: Decimal | null;
  readonly balanceAsOf: string | null;
  readonly maturityDate: string | null;
  readonly termMonths: Decimal | null;
  readonly assumption: AssumptionTerms | null;
  readonly assumptionFeePct: Decimal | null;
  readonly assumptionFeeAmount: Decimal | null;
  readonly transferCosts: Decimal | null;
  readonly assumptionLockoutEnd: string | null;
  readonly prepaymentLockoutEnd: string | null;
  readonly approvalDays: Decimal | null;
  readonly source: string;
}

const text = (row: PackRuleEvidence, field: string) => {
  const value = row.canonical[field];
  return value && value.trim() ? value.trim() : null;
};
const decimal = (row: PackRuleEvidence, field: string) => parseDecimal(row.canonical[field]);
const ASSUMPTION: readonly AssumptionTerms[] = ['permitted', 'lender_consent', 'barred'];

/** The loan-terms rows in the evidence, read into their stated terms; a row of unknown kind is left out. */
export function loanTerms(evidence: readonly PackRuleEvidence[]): LoanTerms[] {
  return evidence
    .filter((row) => row.evidenceType === LOAN_TERMS)
    .flatMap((row): LoanTerms[] => {
      const kind = text(row, 'kind');
      if (kind !== 'existing' && kind !== 'quote') return [];
      const assumption = text(row, 'assumption');
      return [
        {
          evidenceId: row.id,
          loanId: text(row, 'loan_id') ?? row.sourceRecordId,
          kind,
          lender: text(row, 'lender') ?? '',
          position: text(row, 'position') ?? 'senior',
          instrument: text(row, 'instrument') ?? '',
          program: text(row, 'program'),
          ratePct: decimal(row, 'rate'),
          balance: decimal(row, 'outstanding_balance'),
          balanceAsOf: text(row, 'balance_as_of'),
          maturityDate: text(row, 'maturity_date'),
          termMonths: decimal(row, 'term_months'),
          assumption: ASSUMPTION.includes(assumption as AssumptionTerms) ? (assumption as AssumptionTerms) : null,
          assumptionFeePct: decimal(row, 'assumption_fee_pct'),
          assumptionFeeAmount: decimal(row, 'assumption_fee_amount'),
          transferCosts: decimal(row, 'transfer_costs'),
          assumptionLockoutEnd: text(row, 'assumption_lockout_end'),
          prepaymentLockoutEnd: text(row, 'prepayment_lockout_end'),
          approvalDays: decimal(row, 'approval_days'),
          source: text(row, 'source') ?? '',
        },
      ];
    })
    .sort((x, y) => x.loanId.localeCompare(y.loanId));
}

/** Whole months from one ISO date to another (a part month does not count); 0 when the second is not later. */
export function wholeMonthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const months = (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
  return Math.max(0, months);
}

/** An ISO date `days` before another (UTC). */
export function daysBefore(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - days);
  return at.toISOString().slice(0, 10);
}
