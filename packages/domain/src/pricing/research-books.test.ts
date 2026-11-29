import { describe, expect, it } from 'vitest';
import { priceBookProblems, type PriceBook } from './book';
import { marketCurrency, PRICING_MARKETS, type PricingMarket } from './markets';
import { quotePact } from './quote';
import { RESEARCH_PRICE_BOOKS, RESEARCH_WORKED_TOTALS } from './research-books';

const books = new Map(RESEARCH_PRICE_BOOKS.map((book) => [book.market, { ...book, version: 1, effectiveFrom: '2026-11-28T00:00:00Z' } satisfies PriceBook]));
const of = (market: string) => {
  const book = books.get(market);
  if (!book) throw new Error(`No ${market} book`);
  return book;
};

/** The approved local books (T-195): each book reproduces the worked totals the pricing doc states. */
describe('the local market price books (approved 2026-11-28)', () => {
  it('covers every market but the US reference, each in its market’s currency, each a valid book', () => {
    expect([...books.keys()].sort()).toEqual(PRICING_MARKETS.filter((market) => market !== 'US').sort());
    for (const book of books.values()) {
      expect(book.currency).toBe(marketCurrency(book.market as PricingMarket));
      expect(priceBookProblems(book)).toEqual([]);
    }
  });

  it('Germany and France share the euro and hold different books', () => {
    expect([of('DE').currency, of('FR').currency]).toEqual(['EUR', 'EUR']);
    expect([of('DE').fixedFee, of('FR').fixedFee]).toEqual(['4500', '3500']);
    expect([of('DE').variableCap, of('FR').variableCap]).toEqual(['45000', '35000']);
  });

  for (const worked of RESEARCH_WORKED_TOTALS) {
    it(`${worked.market} ${worked.enterpriseValue}: ${worked.total}`, () => {
      const quote = quotePact(of(worked.market), { enterpriseValue: worked.enterpriseValue });
      expect(quote.total).toBe(worked.total);
      expect(quote.variable.capped).toBe(worked.capped);
      // The doc prints the exact quote, or the quote rounded to the nearest hundred.
      const hundreds = (BigInt(quote.total.split('.')[0]!) + 50n) / 100n * 100n;
      expect([quote.total.split('.')[0], hundreds.toString()]).toContain(worked.docTotal);
    });
  }

  it('India is denominated in crore: ₹100 crore → ₹7,00,000; ₹930 crore hits the ₹20 lakh cap → ₹22,00,000', () => {
    const hundredCrore = quotePact(of('IN'), { enterpriseValue: '1000000000' });
    expect(hundredCrore.variable.bands).toEqual([{ from: '0.00', upTo: '2000000000.00', bps: '5', slice: '1000000000.00', amount: '500000.00' }]);
    expect(hundredCrore.total).toBe('700000.00');
    const capped = quotePact(of('IN'), { enterpriseValue: '9300000000' });
    expect([capped.variable.uncapped, capped.variable.amount, capped.total]).toEqual(['2330000.00', '2000000.00', '2200000.00']);
  });

  it('Japan’s thresholds are scaled to ¥3B and ¥15B: ¥15.95B touches all three bands', () => {
    const quote = quotePact(of('JP'), { enterpriseValue: '15950000000' });
    expect(quote.variable.bands.map((band) => [band.slice, band.amount])).toEqual([
      ['3000000000', '1500000'],
      ['12000000000', '2400000'],
      ['950000000', '95000'],
    ]);
  });

  it('every pilot is the book’s flat price', () => {
    expect(RESEARCH_PRICE_BOOKS.map((book) => [book.market, quotePact(of(book.market), { enterpriseValue: '9300000000', pilot: true }).total])).toEqual([
      ['GB', '4000.00'],
      ['DE', '4500.00'],
      ['FR', '3500.00'],
      ['JP', '750000'],
      ['IN', '100000.00'],
      ['CA', '7500.00'],
      ['AU', '7500.00'],
    ]);
  });
});
