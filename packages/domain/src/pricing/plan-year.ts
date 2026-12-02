import { currencyMinorUnits } from '../money/currencies';
import type { PriceBook } from './book';
import { fromScaled, toScaled } from './decimal';
import { drawPlanCredit, type PricePlanId } from './plans';
import { quotePact, QuoteInputError } from './quote';

/**
 * A year of pacts on a plan against the same pacts bought one at a time (T-215): the site's worked table and
 * the ADR's worked check. Each pact draws its plan fee from the prepaid credit; what the credit does not cover
 * is billed at the plan rate. The year costs the prepayment plus what was billed on top.
 */
export interface PlanYear {
  plan: PricePlanId;
  currency: string;
  pacts: number;
  /** The same pacts as single pacts. */
  single: string;
  /** The plan fees of the pacts (each the plan rate). */
  planFees: string;
  prepaid: string;
  /** Credit the pacts drew. */
  creditUsed: string;
  /** Billed at the plan rate once the credit ran out. */
  billed: string;
  /** What the year costs on the plan: the prepayment plus what was billed. */
  total: string;
}

export function planYear(book: PriceBook, plan: PricePlanId, enterpriseValues: readonly string[]): PlanYear {
  const terms = book.plans?.find((entry) => entry.plan === plan);
  if (!terms) throw new QuoteInputError(`The ${book.market} book offers no ${plan} plan.`);
  const of = (raw: string) => toScaled(raw) ?? 0n;
  let single = 0n;
  let fees = 0n;
  let billed = 0n;
  let balance = terms.prepaidAmount;
  for (const enterpriseValue of enterpriseValues) {
    single += of(quotePact(book, { enterpriseValue }).total);
    const fee = quotePact(book, { enterpriseValue, plan }).total;
    fees += of(fee);
    const draw = drawPlanCredit(balance, fee, book.currency);
    billed += of(draw.billed);
    balance = draw.balanceAfter;
  }
  const prepaid = of(terms.prepaidAmount);
  const show = (value: bigint) => fromScaled(value, Math.min(currencyMinorUnits(book.currency), 6));
  return {
    plan,
    currency: book.currency,
    pacts: enterpriseValues.length,
    single: show(single),
    planFees: show(fees),
    prepaid: show(prepaid),
    creditUsed: show(prepaid - of(balance)),
    billed: show(billed),
    total: show(prepaid + billed),
  };
}
