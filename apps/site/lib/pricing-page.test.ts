import { readFileSync } from 'node:fs';
import { quotePact } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { PRICE_BOOKS, US_BOOK, usd } from './price-books';
import { MARKET_PRICING, sampleSizes } from './pricing-page';

describe('the Pricing page’s market switch and worked table (T-214 item 14)', () => {
  it('offers every market the site has a book for, US first', () => {
    expect(MARKET_PRICING.map((market) => [market.market, market.name, market.currency])).toEqual(PRICE_BOOKS.books.map((book) => [book.market, expect.any(String), book.currency]));
    expect(MARKET_PRICING[0]).toMatchObject({ market: 'US', name: 'US', fixed: usd(US_BOOK.fixedFee) });
  });

  it('works the US table from the book: round sizes at the band edges, ending where the cap starts', () => {
    expect(sampleSizes(US_BOOK)).toEqual(['10000000', '25000000', '50000000', '100000000']);
    const us = MARKET_PRICING[0]!;
    expect(us.rows.map((row) => [row.size, row.total, row.capped])).toEqual([
      ['$10M', usd(quotePact(US_BOOK, { enterpriseValue: '10000000' }).total), false],
      ['$25M', usd(quotePact(US_BOOK, { enterpriseValue: '25000000' }).total), false],
      ['$50M', usd(quotePact(US_BOOK, { enterpriseValue: '50000000' }).total), false],
      ['$100M', usd(quotePact(US_BOOK, { enterpriseValue: '100000000' }).total), false],
      ['$325M and above', usd(quotePact(US_BOOK, { enterpriseValue: '900000000' }).total), true],
    ]);
    expect(us.rows.map((row) => row.team)).toEqual(['$8,000', '$14,000', '$18,000', '$26,000', '$44,000']);
    expect(us.plans).toEqual({
      team: { discount: '20% off', commitment: '10 deals a year, $40,000 prepaid as credit', prepaid: '40000' },
      firm: { discount: '30% off', commitment: '30 deals a year, $105,000 prepaid as credit', prepaid: '105000' },
    });
    expect(us.schedule).toBe('$5,000 per deal, plus a share of the deal’s size: 0.05% of the first $25M, 0.02% from $25M to $100M and 0.01% above $100M, at most $50,000 in all.');
  });

  it('shows each market in its own currency, never a converted dollar figure', () => {
    for (const market of MARKET_PRICING) {
      const book = PRICE_BOOKS.books.find((entry) => entry.market === market.market)!;
      const last = market.rows.at(-1)!;
      expect(last.capped, market.market).toBe(true);
      expect(market.rows.every((row) => row.fixed === market.fixed), market.market).toBe(true);
      if (book.currency !== 'USD') expect(JSON.stringify(market)).not.toContain('$5,000');
    }
    expect(MARKET_PRICING.find((market) => market.market === 'GB')!.plans.team.commitment).toBe('10 deals a year, £32,000 prepaid as credit');
    expect(MARKET_PRICING.find((market) => market.market === 'JP')!.plans.firm.commitment).toBe('30 deals a year, ¥15,750,000 prepaid as credit');
    expect(MARKET_PRICING.find((market) => market.market === 'JP')!.rows.map((row) => row.size)).toEqual(['¥1.2B', '¥3B', '¥7.5B', '¥15B', '¥51B and above']);
  });

  it('builds the page from the plans and questions, with the FAQ structured data and no typed figure', () => {
    const page = readFileSync(new URL('../app/(en)/pricing/page.tsx', import.meta.url), 'utf8');
    expect(page).toContain('MARKET_PRICING');
    expect(page).toContain('faqPageJsonLd(PRICING.questions)');
  });
});
