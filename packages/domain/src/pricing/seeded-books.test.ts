import { describe, expect, it } from 'vitest';
import { priceBookProblems } from './book';
import { PRICING_MARKETS } from './markets';
import { quotePact } from './quote';
import { SEEDED_PRICE_BOOKS, SEEDED_US_PRICE_BOOK } from './seeded-books';

describe('the seeded price books (T-177a, T-195)', () => {
  it('holds one valid book per market', () => {
    expect(SEEDED_PRICE_BOOKS.map((book) => book.market).sort()).toEqual([...PRICING_MARKETS].sort());
    for (const book of SEEDED_PRICE_BOOKS) expect(priceBookProblems({ ...book, version: 1, effectiveFrom: '2026-11-28T00:00:00Z' }), book.market).toEqual([]);
  });

  it('quotes the ADR 0025 worked example: a $100M deal is $32,500', () => {
    const quote = quotePact({ ...SEEDED_US_PRICE_BOOK, version: 1, effectiveFrom: '2026-11-26T00:00:00Z' }, { enterpriseValue: '100000000' });
    expect(quote.total).toBe('32500.00');
  });
});
