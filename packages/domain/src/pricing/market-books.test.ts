import { describe, expect, it } from 'vitest';
import { priceBookProblems, type PriceBook, type PriceBookAllowance } from './book';
import { marketCurrency, marketForCurrency, PRICING_MARKET_CURRENCIES } from './markets';
import { quotePact } from './quote';

/**
 * The local market price books (T-195): the books of record in docs/pricing-research.md, section "Local
 * market price books (researched, approved 2026-11-28)", as version 1 of each market holds them. A test
 * fixture: the live numbers are the stored books, seeded by migration 20270204000000_market_price_books.
 * What each band includes keeps the USD book's document counts; the AI budget is the USD allowance at the
 * 28 Nov 2026 snapshot, since it pays for AI spend priced in dollars.
 */
const includes = (documents: number, aiBudget: string): PriceBookAllowance => ({ documents, aiBudget });
const book = (market: string, currency: string, figures: { fixed: string; cap: string; pilot: string; bands: [string, string]; ai: [string, string, string, string]; rounding?: string }): PriceBook => ({
  market,
  currency,
  version: 1,
  effectiveFrom: '2026-11-28T00:00:00Z',
  fixedFee: figures.fixed,
  baseIncludes: includes(500, figures.ai[0]),
  bands: [
    { upTo: figures.bands[0], bps: '5', includes: includes(1000, figures.ai[1]) },
    { upTo: figures.bands[1], bps: '2', includes: includes(2500, figures.ai[2]) },
    { upTo: null, bps: '1', includes: includes(5000, figures.ai[3]) },
  ],
  variableCap: figures.cap,
  pilotFlat: figures.pilot,
  rounding: figures.rounding ?? '0.01',
});

const BOOKS = {
  GB: book('GB', 'GBP', { fixed: '4000', cap: '40000', pilot: '4000', bands: ['20000000', '80000000'], ai: ['38', '76', '191', '382'] }),
  DE: book('DE', 'EUR', { fixed: '4500', cap: '45000', pilot: '4500', bands: ['25000000', '100000000'], ai: ['46', '91', '229', '457'] }),
  FR: book('FR', 'EUR', { fixed: '3500', cap: '35000', pilot: '3500', bands: ['25000000', '100000000'], ai: ['46', '91', '229', '457'] }),
  JP: book('JP', 'JPY', { fixed: '750000', cap: '7500000', pilot: '750000', bands: ['3000000000', '15000000000'], ai: ['7975', '15950', '39875', '79750'], rounding: '1' }),
  IN: book('IN', 'INR', { fixed: '200000', cap: '2000000', pilot: '100000', bands: ['2000000000', '8000000000'], ai: ['4650', '9300', '23250', '46500'] }),
  CA: book('CA', 'CAD', { fixed: '7500', cap: '70000', pilot: '7500', bands: ['35000000', '140000000'], ai: ['71', '143', '356', '713'] }),
  AU: book('AU', 'AUD', { fixed: '7500', cap: '75000', pilot: '7500', bands: ['40000000', '150000000'], ai: ['75', '150', '376', '752'] }),
} as const;

/** The total as the pricing doc writes it: whole units, or to the nearest hundred in its $100M-equivalent column. */
const asDocumented = (total: string) => {
  const whole = total.replace(/\.00$/, '');
  return [whole, String(Math.round(Number(whole) / 100) * 100)];
};

describe('the local market books are valid books for their markets', () => {
  for (const [market, entry] of Object.entries(BOOKS)) {
    it(market, () => {
      expect(priceBookProblems(entry)).toEqual([]);
      expect(marketCurrency(market)).toBe(entry.currency);
    });
  }

  it('the euro has two markets, so a currency alone never picks a book', () => {
    expect(marketForCurrency('EUR')).toBeNull();
    expect(marketForCurrency('GBP')).toBe('GB');
    expect(PRICING_MARKET_CURRENCIES.map((entry) => entry.market)).toEqual(['US', 'GB', 'DE', 'FR', 'JP', 'IN', 'CA', 'AU']);
  });
});

describe('quotePact: the worked totals in the pricing doc, per market', () => {
  // [market, enterprise value, fixed, variable, total, the doc's figure]. The small deals are exact; the
  // $100M-equivalent deals use the console's sample size in that currency, and the doc rounds to the hundred.
  const cases: [keyof typeof BOOKS, string, string, string, string, string][] = [
    ['GB', '10000000', '4000.00', '5000.00', '9000.00', '9000'],
    ['GB', '76300000', '4000.00', '21260.00', '25260.00', '25300'],
    ['DE', '10000000', '4500.00', '5000.00', '9500.00', '9500'],
    ['DE', '91400000', '4500.00', '25780.00', '30280.00', '30300'],
    ['FR', '10000000', '3500.00', '5000.00', '8500.00', '8500'],
    ['FR', '91400000', '3500.00', '25780.00', '29280.00', '29300'],
    ['JP', '1000000000', '750000', '500000', '1250000', '1250000'],
    ['JP', '15950000000', '750000', '3995000', '4745000', '4745000'],
    // ₹100 crore and ₹930 crore (the $100M equivalent), whose variable hits the ₹20 lakh cap.
    ['IN', '1000000000', '200000.00', '500000.00', '700000.00', '700000'],
    ['IN', '9300000000', '200000.00', '2000000.00', '2200000.00', '2200000'],
    ['CA', '15000000', '7500.00', '7500.00', '15000.00', '15000'],
    ['CA', '142500000', '7500.00', '38750.00', '46250.00', '46250'],
    ['AU', '15000000', '7500.00', '7500.00', '15000.00', '15000'],
    ['AU', '150400000', '7500.00', '42040.00', '49540.00', '49500'],
  ];
  for (const [market, ev, fixed, variable, total, documented] of cases) {
    it(`${market} ${ev}`, () => {
      const quote = quotePact(BOOKS[market], { enterpriseValue: ev });
      expect(quote.market).toBe(market);
      expect(quote.fixed).toBe(fixed);
      expect(quote.variable.amount).toBe(variable);
      expect(quote.total).toBe(total);
      expect(asDocumented(quote.total)).toContain(documented);
    });
  }

  it('a German and a French pact at the same enterprise value quote different totals', () => {
    const [germany, france] = [quotePact(BOOKS.DE, { enterpriseValue: '91400000' }), quotePact(BOOKS.FR, { enterpriseValue: '91400000' })];
    expect([germany.currency, france.currency]).toEqual(['EUR', 'EUR']);
    expect([germany.total, france.total]).toEqual(['30280.00', '29280.00']);
  });

  it('India is banded in crore: ₹200 crore at 5 bps, to ₹800 crore at 2 bps, then 1 bp', () => {
    const quote = quotePact(BOOKS.IN, { enterpriseValue: '9300000000' });
    expect(quote.variable.bands.map((band) => [band.slice, band.amount])).toEqual([
      ['2000000000.00', '1000000.00'],
      ['6000000000.00', '1200000.00'],
      ['1300000000.00', '130000.00'],
    ]);
    expect([quote.variable.uncapped, quote.variable.capped, quote.variable.cap]).toEqual(['2330000.00', true, '2000000.00']);
  });

  it('Japan is banded at ¥3B and ¥15B, in whole yen', () => {
    const quote = quotePact(BOOKS.JP, { enterpriseValue: '15950000000' });
    expect(quote.variable.bands.map((band) => band.amount)).toEqual(['1500000', '2400000', '95000']);
  });

  it('prices each market’s pilot flat, with India’s at ₹1 lakh', () => {
    const pilots = Object.values(BOOKS).map((entry) => [entry.market, quotePact(entry, { enterpriseValue: '100000000', pilot: true }).total]);
    expect(pilots).toEqual([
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
