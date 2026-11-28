import { currencyMinorUnits, isCurrencyCode } from '../money/currencies';
import { toScaled } from '../pricing/decimal';

/**
 * The reseller program's terms (T-093). Every figure is data: a stored, versioned terms row, never a
 * code default, and never published (the public page and llms.txt carry no rate or discount).
 */
export interface ProgramTerms {
  readonly version: number;
  /** Commission percent by customer-year: index 0 is year 1. Past the last year, nothing accrues. */
  readonly ratesByCustomerYear: readonly string[];
  /** The tagged customer's first-year discount. */
  readonly customerDiscount: { readonly percent: string; readonly months: number };
  /** Days a collected payment must clear (refund risk) before its commission is payable. */
  readonly clearanceDays: number;
  /** Days an approved deal registration pre-tags its prospect. */
  readonly dealRegistrationDays: number;
  /** The smallest self-serve payout, per accrual currency; a currency not listed has no self-serve payout. */
  readonly payoutMinimum: Readonly<Record<string, string>>;
}

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

function percentProblem(label: string, value: string): string | null {
  if (!PERCENT.test(value)) return `${label} must be a percent with at most two decimals`;
  const scaled = toScaled(value);
  if (scaled === null || scaled < 0n || scaled > 100_000_000n) return `${label} must be between 0 and 100`;
  return null;
}

/** Everything wrong with a terms row, in plain words; empty when it can be stored. */
export function programTermsProblems(terms: ProgramTerms): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(terms.version) || terms.version < 1) problems.push('Version must be a whole number from 1');
  if (terms.ratesByCustomerYear.length < 1 || terms.ratesByCustomerYear.length > 10) problems.push('The schedule names 1 to 10 customer-years');
  terms.ratesByCustomerYear.forEach((rate, index) => {
    const problem = percentProblem(`Year ${index + 1}`, rate);
    if (problem) problems.push(problem);
  });
  const discount = percentProblem('The customer discount', terms.customerDiscount.percent);
  if (discount) problems.push(discount);
  if (!Number.isInteger(terms.customerDiscount.months) || terms.customerDiscount.months < 0 || terms.customerDiscount.months > 36) problems.push('The discount lasts 0 to 36 months');
  if (!Number.isInteger(terms.clearanceDays) || terms.clearanceDays < 0 || terms.clearanceDays > 365) problems.push('The clearance window is 0 to 365 days');
  if (!Number.isInteger(terms.dealRegistrationDays) || terms.dealRegistrationDays < 1 || terms.dealRegistrationDays > 365) problems.push('A deal registration lasts 1 to 365 days');
  for (const [currency, minimum] of Object.entries(terms.payoutMinimum)) {
    if (!isCurrencyCode(currency)) {
      problems.push(`${currency} is not a currency code`);
      continue;
    }
    const scaled = toScaled(minimum);
    const fraction = /\.(\d+)$/.exec(minimum)?.[1]?.length ?? 0;
    if (scaled === null || scaled < 0n) problems.push(`The ${currency} payout minimum must be a positive amount`);
    else if (fraction > currencyMinorUnits(currency)) problems.push(`The ${currency} payout minimum has more decimals than ${currency} allows`);
  }
  return problems;
}

/** The commission years a customer earns for: the schedule's length. */
export const commissionYears = (terms: ProgramTerms): number => terms.ratesByCustomerYear.length;
