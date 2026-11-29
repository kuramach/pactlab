import { describe, expect, it } from 'vitest';
import { pactQuoteRequestSchema, previewPriceBookSchema, previewSampleSizes, priceBookSchema, PRICING_CURRENCIES } from './pricing';

const book = {
  market: 'US',
  currency: 'USD',
  version: 1,
  effectiveFrom: '2026-12-01T00:00:00Z',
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

describe('priceBookSchema', () => {
  it('accepts a valid book', () => {
    expect(priceBookSchema.safeParse(book).success).toBe(true);
  });

  it('carries the domain’s checks to the field that is wrong', () => {
    const result = priceBookSchema.safeParse({ ...book, bands: [book.bands[1], book.bands[0], book.bands[2]] });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['bands', 1, 'upTo']]);
  });

  it('names the market, in its own currency', () => {
    expect(priceBookSchema.safeParse({ ...book, market: 'DE', currency: 'EUR' }).success).toBe(true);
    expect(priceBookSchema.safeParse({ ...book, market: 'DE' }).error?.issues.map((issue) => issue.path)).toEqual([['currency']]);
    expect(priceBookSchema.safeParse({ ...book, market: 'EU' }).success).toBe(false);
  });

  it('rejects unknown fields and floats', () => {
    expect(priceBookSchema.safeParse({ ...book, discount: '10' }).success).toBe(false);
    expect(priceBookSchema.safeParse({ ...book, fixedFee: 5000 }).success).toBe(false);
  });
});

describe('pactQuoteRequestSchema', () => {
  it('keeps the partner and promo codes as separate fields', () => {
    expect(pactQuoteRequestSchema.parse({ currency: 'JPY', enterpriseValue: '10000000000' })).toEqual({ currency: 'JPY', enterpriseValue: '10000000000', partnerCode: null, promoCode: null });
    expect(pactQuoteRequestSchema.safeParse({ currency: 'USD', enterpriseValue: '1', code: 'X' }).success).toBe(false);
  });

  it('selects by market; a currency given with it must be the market’s', () => {
    expect(pactQuoteRequestSchema.parse({ market: 'FR', enterpriseValue: '1' }).market).toBe('FR');
    expect(pactQuoteRequestSchema.safeParse({ market: 'FR', currency: 'EUR', enterpriseValue: '1' }).success).toBe(true);
    expect(pactQuoteRequestSchema.safeParse({ market: 'FR', currency: 'GBP', enterpriseValue: '1' }).success).toBe(false);
    expect(pactQuoteRequestSchema.safeParse({ enterpriseValue: '1' }).success).toBe(false);
  });
});

describe('previewSampleSizes', () => {
  it('previews $10M to $500M, and the same in each market’s currency, as amounts the preview accepts', () => {
    expect(previewSampleSizes('USD').map((size) => size.amount)).toEqual(['10000000', '25000000', '50000000', '100000000', '250000000', '500000000']);
    expect(previewSampleSizes('JPY')[3]).toEqual({ usd: '100000000', amount: '15950000000' });
    expect(previewSampleSizes('INR')[0]).toEqual({ usd: '10000000', amount: '930000000' });
    expect(previewSampleSizes('CAD')[3]).toEqual({ usd: '100000000', amount: '142500000' });
    expect(previewSampleSizes('AUD')[3]).toEqual({ usd: '100000000', amount: '150400000' });
    for (const market of PRICING_CURRENCIES) {
      expect(previewPriceBookSchema.safeParse({ enterpriseValues: previewSampleSizes(market).map((size) => size.amount) }).success, market).toBe(true);
    }
  });

  it('falls back to the dollar figures for a market it does not list', () => {
    expect(previewSampleSizes('CHF').map((size) => size.amount)).toEqual(previewSampleSizes('USD').map((size) => size.amount));
  });
});
