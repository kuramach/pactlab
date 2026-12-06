import { capReachedAt, defaultMoneyLocale, formatAmount, formatNumber, quotePact, type PriceBook } from '@pactlab/domain';
import { en, type Messages } from '../messages/en/ui';
import { fill } from './i18n/localize';
import { bookPlan, bpsPercent, planDiscount, PRICE_BOOKS } from './price-books';

/** The words a market's figures are set in (messages/<locale>/ui.ts `pricing.market`). */
export type MarketWords = Messages['pricing']['market'];

/**
 * What the Pricing page shows for each market (T-214 item 14), worked out at build time from that market's
 * live price book: the one-deal price and a table of what a deal costs at round sizes taken from the book's own
 * band edges (so every size reads exactly as priced), ending where the cap starts to bind. Every figure is the
 * engine's own quote; nothing here is typed. The page's market switch only picks one of these.
 */
export interface MarketPricing {
  market: string;
  /** The market's name on the switch: `UK`, `Germany`. */
  name: string;
  currency: string;
  /** The book's fixed fee: what one deal costs before its size. */
  fixed: string;
  /** The schedule in one sentence: the bands and the cap. */
  schedule: string;
  /** Each row: the deal's price one at a time, and on Team (T-215). */
  rows: { size: string; fixed: string; share: string; total: string; team: string; capped: boolean }[];
  /** Team in this market's book (T-215): the discount and the commitment, in its own currency. */
  team: MarketPlan;
  /** Firm and Enterprise (T-215b): the book's Firm discount as a floor, `From 30% off`; never its commitment. */
  firmFrom: string;
}

export interface MarketPlan {
  /** `20% off`. */
  discount: string;
  /** The commitment in words: the deals a year and the prepayment, in the market’s currency. */
  commitment: string;
}

/**
 * Round deal sizes from the book's band edges, in whole units: two fifths of the first edge, then each edge
 * with the point halfway to it from zero. On the US book: $10M, $25M, $50M, $100M.
 */
export function sampleSizes(book: PriceBook): string[] {
  const edges = book.bands.flatMap((band) => (band.upTo === null ? [] : [BigInt(band.upTo.split('.')[0] ?? '0')]));
  const sizes: bigint[] = [];
  edges.forEach((edge, index) => {
    const before = index === 0 ? (edge * 2n) / 5n : edge / 2n;
    for (const amount of [before, edge]) if (amount > (sizes.at(-1) ?? 0n)) sizes.push(amount);
  });
  return sizes.map(String);
}

export function marketPricing(book: PriceBook, words: MarketWords = en.pricing.market): MarketPricing {
  const money = (amount: string) => formatAmount(amount, book.currency, { display: 'symbol', fraction: 'trim' });
  // A deal size, shortened with up to two decimals in every currency (a money format would round ¥1.2B to the yen's
  // whole units, ¥1B): the market's symbol before the short figure, as the locale writes it.
  const symbol = formatAmount('0', book.currency, { display: 'symbol', fraction: 'none' }).replace('0', '');
  const size = (amount: string) => `${symbol}${formatNumber(amount, { compact: true, maximumFractionDigits: 2, locale: defaultMoneyLocale(book.currency) })}`;
  const row = (enterpriseValue: string, label = size(enterpriseValue)) => {
    const quote = quotePact(book, { enterpriseValue });
    const team = quotePact(book, { enterpriseValue, plan: 'TEAM' });
    return { size: label, fixed: money(quote.fixed), share: money(quote.variable.amount), total: money(quote.total), team: money(team.total), capped: quote.variable.capped || quote.variable.amount === quote.variable.cap };
  };
  const team = bookPlan(book, 'TEAM');

  const capAt = capReachedAt(book);
  const below = sampleSizes(book).filter((amount) => capAt === null || BigInt(amount) < BigInt(capAt));
  const rows = [...below.map((amount) => row(amount)), ...(capAt === null ? [] : [row(capAt, fill(words.andAbove, { size: size(capAt) }))])];

  let from: string | null = null;
  const bands = book.bands.map((band, index) => {
    const rate = bpsPercent(band.bps);
    const text =
      band.upTo === null
        ? fill(words.bandLast, { rate, from: size(from ?? '0') })
        : index === 0
          ? fill(words.bandFirst, { rate, to: size(band.upTo) })
          : fill(words.bandMiddle, { rate, from: size(from ?? '0'), to: size(band.upTo) });
    from = band.upTo;
    return text;
  });
  const listed = bands.length > 1 ? `${bands.slice(0, -1).join(words.listSeparator)}${words.listLast}${bands.at(-1)}` : (bands[0] ?? '');
  const names: Readonly<Record<string, string>> = words.names;
  return {
    market: book.market,
    name: names[book.market] ?? book.market,
    currency: book.currency,
    fixed: money(book.fixedFee),
    schedule: fill(words.schedule, { fixed: money(book.fixedFee), bands: listed, cap: money(book.variableCap) }),
    rows,
    team: { discount: fill(words.teamDiscount, { discount: planDiscount(team) }), commitment: fill(words.teamCommitment, { deals: team.includedPacts, prepaid: money(team.prepaidAmount) }) },
    firmFrom: fill(words.firmFrom, { discount: planDiscount(bookPlan(book, 'FIRM')) }),
  };
}

/** Get Team (T-215b): the app's sign-up, asked for Team, the self-serve path to the plan. */
export const teamSignUpUrl = (signUpUrl: string): string => {
  const url = new URL(signUpUrl);
  url.searchParams.set('plan', 'team');
  return url.toString();
};

/** Every market the site has a book for, US first, in the books' order. */
export const MARKET_PRICING: readonly MarketPricing[] = PRICE_BOOKS.books.map((book) => marketPricing(book));

/** Every market, in one language's words (T-214l): the same figures, from the same books. */
export const marketPricings = (words: MarketWords): readonly MarketPricing[] => PRICE_BOOKS.books.map((book) => marketPricing(book, words));
