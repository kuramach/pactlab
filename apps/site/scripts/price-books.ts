import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicPriceBooksSchema } from '@pactlab/contracts';
import { priceBookProblems } from '@pactlab/domain';
import { seededPriceBooks, type StoredPriceBooks } from '../lib/price-books-seed';

/**
 * Every site build (T-214 item 5): read the live price books into lib/price-books.json before `next build`,
 * so Pricing and its structured data quote the book, never a typed copy.
 *
 * - `SITE_PRICE_BOOKS_URL`, else `<NEXT_PUBLIC_APP_URL>/v1/public/pricing/books`: read the live books there.
 *   A book that cannot be read, or does not check, fails the build: the site never falls back silently.
 * - `SITE_PRICE_BOOKS=seed`, or no app address (a local build): the seeded books, said so in the log.
 */
const out = join(dirname(fileURLToPath(import.meta.url)), '../lib/price-books.json');
const env = process.env;
const blank = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);
const appUrl = blank(env['NEXT_PUBLIC_APP_URL']);
const url = env['SITE_PRICE_BOOKS'] === 'seed' ? undefined : (blank(env['SITE_PRICE_BOOKS_URL']) ?? (appUrl ? new URL('/v1/public/pricing/books', appUrl).toString() : undefined));

async function live(address: string): Promise<StoredPriceBooks> {
  const response = await fetch(address, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`${address} answered ${response.status}`);
  const { books } = publicPriceBooksSchema.parse(await response.json());
  if (!books.some((book) => book.market === 'US')) throw new Error(`${address} has no US book`);
  for (const book of books) {
    const problems = priceBookProblems(book);
    if (problems.length > 0) throw new Error(`${book.market} book: ${problems.map((problem) => `${problem.path} ${problem.message}`).join('; ')}`);
  }
  return { source: address, books };
}

let books: StoredPriceBooks;
if (url) {
  try {
    books = await live(url);
  } catch (error) {
    process.stderr.write(`Could not read the live price books (${(error as Error).message}).\nSet SITE_PRICE_BOOKS=seed to build from the seeded books on purpose.\n`);
    process.exit(1);
  }
  process.stdout.write(`price books: ${books.books.map((book) => `${book.market} v${book.version}`).join(', ')} from ${url}\n`);
} else {
  books = seededPriceBooks();
  process.stdout.write('price books: the seeded books (no app address, or SITE_PRICE_BOOKS=seed)\n');
}
await writeFile(out, `${JSON.stringify(books, null, 2)}\n`);
