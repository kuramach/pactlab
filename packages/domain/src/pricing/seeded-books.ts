import type { PriceBook } from './book';
import { STANDARD_PLANS, standardPlanTerms } from './plans';
import { RESEARCH_PRICE_BOOKS } from './research-books';

/** A book's numbers without its version and effective time: what a migration seeds as version 1. */
export type SeededPriceBook = Omit<PriceBook, 'version' | 'effectiveFrom'>;

/**
 * The US book as the T-177a migration seeded it (USD v1, ADR 0025's T-177 addendum): $5,000 fixed; 5 bps on
 * the first $25M of enterprise value, 2 bps to $100M, 1 bp above; the variable capped at $50,000; pilot
 * $5,000 flat. A reference record like RESEARCH_PRICE_BOOKS: the live books are the stored versions, and the
 * API's tests check what it serves against this.
 */
export const SEEDED_US_PRICE_BOOK: SeededPriceBook = {
  market: 'US',
  currency: 'USD',
  fixedFee: '5000',
  baseIncludes: { documents: 500, aiBudget: '50' },
  bands: [
    { upTo: '25000000', bps: '5', includes: { documents: 1000, aiBudget: '100' } },
    { upTo: '100000000', bps: '2', includes: { documents: 2500, aiBudget: '250' } },
    { upTo: null, bps: '1', includes: { documents: 5000, aiBudget: '500' } },
  ],
  variableCap: '50000',
  pilotFlat: '5000',
  rounding: '0.01',
};

/**
 * A book with the standard Team and Firm plans (T-215): 20% and 30% off the fixed and size fees, commitments
 * of 10 and 30 pacts, each prepaid at the discounted fixed fee in the book's own currency (US: $40,000 and
 * $105,000). The migration seeds these terms onto every market's live book for Kumar to confirm or edit.
 */
export function withStandardPlans(book: SeededPriceBook): SeededPriceBook {
  return { ...book, plans: STANDARD_PLANS.map((plan) => standardPlanTerms(book, plan)) };
}

/**
 * Every market's live book as seeded: the US book (T-177a) and the seven local books (T-195), each with the
 * standard plans the T-215 migration added to it.
 */
export const SEEDED_PRICE_BOOKS: readonly SeededPriceBook[] = [SEEDED_US_PRICE_BOOK, ...RESEARCH_PRICE_BOOKS].map(withStandardPlans);
