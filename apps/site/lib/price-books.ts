import { publicPriceBooksSchema } from '@pactlab/contracts';
import { formatAmount, planYear, quotePact, type PriceBook, type PricePlanId, type PricePlanTerms } from '@pactlab/domain';
import stored from './price-books.json';
import type { StoredPriceBooks } from './price-books-seed';

export { seededPriceBooks, type StoredPriceBooks } from './price-books-seed';

/**
 * The price book the site quotes (T-214 item 5). Every price on the site is read from here, never typed:
 *
 * - **Published builds** (`pnpm --filter @pactlab/site build`, scripts/price-books.ts) read every market's
 *   live book from the app (`GET /v1/public/pricing/books`) and write it to price-books.json first, so a
 *   book Kumar publishes in the console reaches the site at its next publish. A build that cannot read it fails.
 * - **Everything else** (tests, `next build` in e2e, a build with no app address) reads the copy committed
 *   here: version 1 of each book as the migrations seeded it (ADR 0025's T-177 addendum, T-195), which a test
 *   keeps equal to `SEEDED_PRICE_BOOKS`.
 */
export function readPriceBooks(value: unknown): StoredPriceBooks {
  const source = typeof value === 'object' && value !== null && typeof (value as { source?: unknown }).source === 'string' ? (value as { source: string }).source : null;
  if (!source) throw new Error('price-books.json has no source');
  return { source, ...publicPriceBooksSchema.parse({ books: (value as { books?: unknown }).books }) };
}

export const PRICE_BOOKS: StoredPriceBooks = readPriceBooks(stored);

/** The book a market is priced in; the site quotes the US book in US dollars. */
export function priceBook(market: string): PriceBook {
  const book = PRICE_BOOKS.books.find((entry) => entry.market === market);
  if (!book) throw new Error(`No ${market} price book`);
  return book;
}

export const US_BOOK = priceBook('US');

/** A US-dollar price as the site shows it: the symbol, whole dollars. */
export const usd = (amount: string) => formatAmount(amount, 'USD', { display: 'symbol', fraction: 'trim' });

/** A deal size in running text, in millions or billions of US dollars. */
export const usdSize = (amount: string) => formatAmount(amount, 'USD', { display: 'symbol', compact: true });

/** Basis points as a percentage: 5 → `0.05%`. */
export const bpsPercent = (bps: string) => `${(Number(bps) / 100).toString()}%`;

/** What one deal costs at a size, from the US book (the engine's own quote). */
export function usQuote(enterpriseValue: string): { size: string; total: string; capped: boolean } {
  const quote = quotePact(US_BOOK, { enterpriseValue });
  return { size: usdSize(enterpriseValue), total: usd(quote.total), capped: quote.variable.capped };
}

/**
 * A plan's terms in a book (T-215): Team and Firm are a percentage off every deal and a yearly commitment,
 * prepaid as credit, set per market in its own currency. Read from the book, never typed.
 */
export function bookPlan(book: PriceBook, plan: PricePlanId): PricePlanTerms {
  const terms = book.plans?.find((entry) => entry.plan === plan);
  if (!terms) throw new Error(`The ${book.market} book has no ${plan} plan`);
  return terms;
}

/** "20%": a plan's discount as the site says it (the fixed and size discounts are one figure on every book so far). */
export function planDiscount(terms: PricePlanTerms): string {
  if (terms.fixedDiscountPct !== terms.variableDiscountPct) throw new Error(`The ${terms.plan} plan discounts the fixed and size fees differently; say both`);
  return `${terms.fixedDiscountPct}%`;
}

/** The worked year (T-215's check): `count` deals of one size, one at a time and on a plan, from the US book. */
export function usPlanYear(plan: PricePlanId, count: number, enterpriseValue: string) {
  const year = planYear(US_BOOK, plan, Array.from({ length: count }, () => enterpriseValue));
  return { size: usdSize(enterpriseValue), single: usd(year.single), plan: usd(year.total), creditUsed: usd(year.creditUsed), billed: usd(year.billed) };
}

/**
 * The prices that are not in the per-deal book, each with the record that sets it. Venture Raise is the billing
 * plan the app sells (ADR 0025, seeded in T-087's billing migration); the SSO add-on is the decision in
 * docs/pricing-research.md ("Enterprise SSO pricing (decided 2026-11-28)"). Tests check both records.
 */
export const VENTURE_PRICES = {
  monthly: '99',
  yearly: '990',
  round: '500',
} as const;

export const SSO_ADD_ON = { setup: '2500', perConnectionYearly: '3600' } as const;
