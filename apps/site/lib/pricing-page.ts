import { capReachedAt, defaultMoneyLocale, formatAmount, formatNumber, quotePact, type PriceBook } from '@pactlab/domain';
import { bpsPercent, PRICE_BOOKS } from './price-books';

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
  rows: { size: string; fixed: string; share: string; total: string; capped: boolean }[];
}

const MARKET_NAMES: Record<string, string> = {
  US: 'US',
  GB: 'UK',
  DE: 'Germany',
  FR: 'France',
  JP: 'Japan',
  IN: 'India',
  CA: 'Canada',
  AU: 'Australia',
};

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

export function marketPricing(book: PriceBook): MarketPricing {
  const money = (amount: string) => formatAmount(amount, book.currency, { display: 'symbol', fraction: 'trim' });
  // A deal size, shortened with up to two decimals in every currency (a money format would round ¥1.2B to the yen's
  // whole units, ¥1B): the market's symbol before the short figure, as the locale writes it.
  const symbol = formatAmount('0', book.currency, { display: 'symbol', fraction: 'none' }).replace('0', '');
  const size = (amount: string) => `${symbol}${formatNumber(amount, { compact: true, maximumFractionDigits: 2, locale: defaultMoneyLocale(book.currency) })}`;
  const row = (enterpriseValue: string, label = size(enterpriseValue)) => {
    const quote = quotePact(book, { enterpriseValue });
    return { size: label, fixed: money(quote.fixed), share: money(quote.variable.amount), total: money(quote.total), capped: quote.variable.capped || quote.variable.amount === quote.variable.cap };
  };

  const capAt = capReachedAt(book);
  const below = sampleSizes(book).filter((amount) => capAt === null || BigInt(amount) < BigInt(capAt));
  const rows = [...below.map((amount) => row(amount)), ...(capAt === null ? [] : [row(capAt, `${size(capAt)} and above`)])];

  let from: string | null = null;
  const bands = book.bands.map((band, index) => {
    const rate = bpsPercent(band.bps);
    const text =
      band.upTo === null ? `${rate} above ${size(from ?? '0')}` : index === 0 ? `${rate} of the first ${size(band.upTo)}` : `${rate} from ${size(from ?? '0')} to ${size(band.upTo)}`;
    from = band.upTo;
    return text;
  });
  const listed = bands.length > 1 ? `${bands.slice(0, -1).join(', ')} and ${bands.at(-1)}` : (bands[0] ?? '');
  return {
    market: book.market,
    name: MARKET_NAMES[book.market] ?? book.market,
    currency: book.currency,
    fixed: money(book.fixedFee),
    schedule: `${money(book.fixedFee)} per deal, plus a share of the deal’s size: ${listed}, at most ${money(book.variableCap)} in all.`,
    rows,
  };
}

/** Every market the site has a book for, US first, in the books' order. */
export const MARKET_PRICING: readonly MarketPricing[] = PRICE_BOOKS.books.map(marketPricing);
