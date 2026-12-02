import { currencyMinorUnits } from '../money/currencies';
import { FACTOR, fromScaled, roundToUnit, toScaled } from './decimal';

/**
 * Team and Firm as a volume discount on the per-pact formula (T-215, ADR 0025 addendum "T-215"). A plan is a
 * percentage off the fixed fee and off the size fee (so the size fee's cap falls by the same share), and a
 * yearly commitment of a number of pacts, prepaid as a credit balance each pact on the plan draws its
 * discounted fee from. Once the balance is used up, pacts check out at the plan rate: never below it.
 * Each market's book holds its own terms in its own currency; nothing is converted.
 */
export const PRICE_PLANS = ['TEAM', 'FIRM'] as const;
export type PricePlanId = (typeof PRICE_PLANS)[number];

export function isPricePlan(value: string): value is PricePlanId {
  return (PRICE_PLANS as readonly string[]).includes(value);
}

export interface PricePlanTerms {
  plan: PricePlanId;
  /** Percent off the fixed fee per pact (0–100, exclusive of 100). */
  fixedDiscountPct: string;
  /** Percent off the size fee per pact, applied after the cap, so the cap falls by the same share. */
  variableDiscountPct: string;
  /** Pacts a year the commitment is sized for. */
  includedPacts: number;
  /** The yearly prepayment, in the book's currency: the credit balance a purchase creates. */
  prepaidAmount: string;
}

export interface PlanTermsProblem {
  path: string;
  message: string;
}

/** Everything wrong with a book's plans (`unit` is the book's rounding unit, scaled), or nothing. */
export function planTermsProblems(plans: readonly PricePlanTerms[], unit: bigint | null): PlanTermsProblem[] {
  const problems: PlanTermsProblem[] = [];
  const seen = new Set<string>();
  const hundred = 100n * FACTOR;
  plans.forEach((terms, index) => {
    const path = `plans.${index}`;
    if (!isPricePlan(terms.plan)) problems.push({ path: `${path}.plan`, message: `One of ${PRICE_PLANS.join(', ')}.` });
    else if (seen.has(terms.plan)) problems.push({ path: `${path}.plan`, message: 'Each plan once per book.' });
    seen.add(terms.plan);
    for (const field of ['fixedDiscountPct', 'variableDiscountPct'] as const) {
      const value = toScaled(terms[field]);
      if (value === null || value < 0n || value >= hundred) problems.push({ path: `${path}.${field}`, message: 'A percentage from 0 to under 100.' });
    }
    if (!Number.isInteger(terms.includedPacts) || terms.includedPacts < 1 || terms.includedPacts > 1000) problems.push({ path: `${path}.includedPacts`, message: 'A whole number of pacts, 1 to 1000.' });
    const prepaid = toScaled(terms.prepaidAmount);
    if (prepaid === null || prepaid < 0n) problems.push({ path: `${path}.prepaidAmount`, message: 'A plain non-negative amount, like 40000.' });
    else if (unit !== null && prepaid % unit !== 0n) problems.push({ path: `${path}.prepaidAmount`, message: 'Must be a whole number of the book’s rounding unit.' });
  });
  return problems;
}

/** `amount × percent ÷ 100`, rounded once to the book's unit (half to even). */
export function percentOfAmount(amount: bigint, percent: string, unit: bigint): bigint {
  const rate = toScaled(percent) ?? 0n;
  return roundToUnit(amount * rate, 100n, unit);
}

/**
 * The standard terms of a plan in a book: the discounts and the commitment, with the prepayment set to the
 * commitment at the discounted fixed fee (US: 10 × $4,000 = $40,000 for Team; 30 × $3,500 = $105,000 for
 * Firm). Every market's prepayment follows from its own fixed fee, rounded to its unit: never a conversion.
 */
export function standardPlanTerms(book: { fixedFee: string; rounding: string }, plan: { plan: PricePlanId; fixedDiscountPct: string; variableDiscountPct: string; includedPacts: number }): PricePlanTerms {
  const unit = toScaled(book.rounding) ?? FACTOR;
  const fixed = toScaled(book.fixedFee) ?? 0n;
  const discountedFixed = fixed - percentOfAmount(fixed, plan.fixedDiscountPct, unit);
  return { ...plan, prepaidAmount: plainAmount(discountedFixed * BigInt(plan.includedPacts)) };
}

/** A scaled amount as the shortest plain decimal: 40000, 2450.5. */
function plainAmount(value: bigint): string {
  return fromScaled(value, 6).replace(/\.?0+$/, '');
}

/** Kumar's decision (2026-12-02): Team 20% off every pact with a 10-pact commitment; Firm 30% off with 30. */
export const STANDARD_PLANS = [
  { plan: 'TEAM', fixedDiscountPct: '20', variableDiscountPct: '20', includedPacts: 10 },
  { plan: 'FIRM', fixedDiscountPct: '30', variableDiscountPct: '30', includedPacts: 30 },
] as const satisfies readonly Omit<PricePlanTerms, 'prepaidAmount'>[];

/** One pact drawn against a plan's credit balance. */
export interface PlanCreditDraw {
  /** The pact's fee at the plan rate. */
  planFee: string;
  /** What the credit balance paid. */
  drawn: string;
  /** What is billed on top, at the plan rate: the fee less what the credit paid, never less. */
  billed: string;
  balanceBefore: string;
  balanceAfter: string;
}

/**
 * Draws one pact's plan fee from the credit balance: what the balance covers is drawn, the rest is billed at
 * the plan rate. `drawn + billed` is always the plan fee, so an extra pact can never cost less than the rate.
 */
export function drawPlanCredit(balance: string, planFee: string, currency: string): PlanCreditDraw {
  const before = toScaled(balance);
  const fee = toScaled(planFee);
  if (before === null || before < 0n) throw new RangeError('The credit balance is a non-negative amount.');
  if (fee === null || fee < 0n) throw new RangeError('The plan fee is a non-negative amount.');
  const drawn = fee < before ? fee : before;
  const show = (value: bigint) => fromScaled(value, Math.min(currencyMinorUnits(currency), 6));
  return { planFee: show(fee), drawn: show(drawn), billed: show(fee - drawn), balanceBefore: show(before), balanceAfter: show(before - drawn) };
}
