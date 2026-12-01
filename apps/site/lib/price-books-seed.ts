import type { PublicPriceBooks } from '@pactlab/contracts';
import { SEEDED_PRICE_BOOKS, type PriceBook, type SeededPriceBook } from '@pactlab/domain';

export interface StoredPriceBooks extends PublicPriceBooks {
  /** `seed`: the committed copy of the seeded books. Otherwise the address the build read them from. */
  source: string;
}

/** Version 1 of every book as seeded, in the API's shape: what the committed copy holds. */
export function seededPriceBooks(): StoredPriceBooks {
  const at = '2026-11-28T00:00:00Z';
  const book = (seeded: SeededPriceBook): PriceBook => ({ ...seeded, version: 1, effectiveFrom: at });
  return { source: 'seed', books: SEEDED_PRICE_BOOKS.map(book) };
}
