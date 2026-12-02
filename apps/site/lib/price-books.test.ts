import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatAmount, quotePact } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { PLANS, PRICING } from './content';
import { site } from './i18n/catalog';
import { LOCALES } from './i18n/locales';
import stored from './price-books.json';
import { bookPlan, PRICE_BOOKS, seededPriceBooks, SSO_ADD_ON, US_BOOK, usd, VENTURE_PRICES } from './price-books';
import { MARKET_PRICING } from './pricing-page';
import { llmsText, offerCatalogJsonLd } from './seo';
import { siteSupportArticles } from './support-corpus';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(SITE, '../..');

/** Copy that is not a price: real deals' figures, told from the record (case studies, in every language). */
const NOT_PRICES = new Set(['lib/cases.ts', 'messages/de/cases.ts', 'messages/fr/cases.ts', 'messages/ja/cases.ts']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name.startsWith('.') ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** An amount of money written out: $5,000 · 5.000 $ · USD 5,000 · €4.500 · ¥750,000 · ₹2,00,000. */
const TYPED_PRICE = /[$€£¥₹]\s?\d|\d[\d.,\u00a0\u202f ]*\s?[$€£¥₹](?!\{)|\b(?:USD|EUR|GBP|JPY|INR|CAD|AUD)\s?\d/;

describe('the site quotes the price book (T-214 item 5)', () => {
  it('commits the seeded books, exactly as the migrations seeded them', () => {
    expect(stored).toEqual(seededPriceBooks());
    expect(PRICE_BOOKS.books.map((book) => book.market)).toEqual(['US', 'GB', 'DE', 'FR', 'JP', 'IN', 'CA', 'AU']);
  });

  it('types no price anywhere in its copy: every figure is read from a record', () => {
    const typed: string[] = [];
    for (const dir of ['app', 'components', 'lib', 'messages', 'views']) {
      for (const file of sourceFiles(join(SITE, dir))) {
        const path = relative(SITE, file);
        if (NOT_PRICES.has(path)) continue;
        readFileSync(file, 'utf8')
          .split('\n')
          .forEach((line, index) => {
            // Strings only: template placeholders and code (`${…}`) are not copy.
            for (const literal of line.match(/'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"/g) ?? []) {
              if (TYPED_PRICE.test(literal.replace(/\$\{[^}]*\}/g, ''))) typed.push(`${path}:${index + 1} ${literal}`);
            }
          });
      }
    }
    expect(typed).toEqual([]);
  });

  it('shows one deal at the US book’s fixed fee, with a worked example the engine computes', () => {
    const pact = PLANS.find((plan) => plan.id === 'pact');
    expect(pact?.price).toBe(usd(US_BOOK.fixedFee));
    expect(pact?.amount).toBe(US_BOOK.fixedFee);
    const total = quotePact(US_BOOK, { enterpriseValue: '100000000' }).total;
    expect(pact?.includes[0]).toBe(`A $100M deal: ${usd(total)} in all`);
    expect(PRICING.body).toContain(usd(US_BOOK.fixedFee));
  });

  it('gives search engines and AI assistants the book’s prices, never the retired $2,500 per pact', () => {
    const offers = offerCatalogJsonLd().itemListElement;
    for (const book of PRICE_BOOKS.books) {
      const offer = offers.find((entry) => entry.name === `One deal (${book.market})`);
      expect(offer, book.market).toMatchObject({ price: book.fixedFee, priceCurrency: book.currency, eligibleRegion: book.market });
    }
    const said = [JSON.stringify(offerCatalogJsonLd()), ...siteSupportArticles().map((article) => article.text)].join('\n');
    expect(said).not.toMatch(/2,500 per pact|\$2,500 per pact|"price":"2500"/);
  });

  it('takes Team and Firm from every market book, as the T-215 addendum to ADR 0025 records them (T-215)', () => {
    const adr = readFileSync(join(REPO, 'docs/adr/0025-pricing-and-packaging.md'), 'utf8');
    const addendum = adr.slice(adr.indexOf('## Addendum: Team and Firm as a volume discount'));
    const team = bookPlan(US_BOOK, 'TEAM');
    const firm = bookPlan(US_BOOK, 'FIRM');
    expect(addendum).toContain(`10 pacts a year, prepaid (US ${usd(team.prepaidAmount)})`);
    expect(addendum).toContain(`30 pacts a year, prepaid (US ${usd(firm.prepaidAmount)})`);
    expect([team.fixedDiscountPct, team.variableDiscountPct, team.includedPacts, firm.fixedDiscountPct, firm.includedPacts]).toEqual(['20', '20', 10, '30', 30]);
    expect(addendum).toContain('ten $100M deals cost $325,000 single and $260,000 on Team');
    // Every book has both plans; nothing on the site types a Team or Firm price.
    for (const book of PRICE_BOOKS.books) expect(book.plans?.map((plan) => plan.plan), book.market).toEqual(['TEAM', 'FIRM']);
    for (const retired of ['18,000', '42,000', '1,800']) expect(JSON.stringify([PLANS, offerCatalogJsonLd(), siteSupportArticles()])).not.toContain(retired);
  });

  it('takes Venture Raise from the plan ADR 0025 sets and the billing migration seeds', () => {
    const adr = readFileSync(join(REPO, 'docs/adr/0025-pricing-and-packaging.md'), 'utf8');
    const row = (plan: string) => adr.split('\n').find((line) => line.startsWith(`| **${plan}**`)) ?? '';
    expect(row('Venture Raise')).toContain(`${usd(VENTURE_PRICES.monthly)} a month, ${usd(VENTURE_PRICES.yearly)} a year, or ${usd(VENTURE_PRICES.round)} per round`);
    const migration = readFileSync(join(REPO, 'packages/db/prisma/migrations/20261130000000_billing/migration.sql'), 'utf8');
    for (const [key, amount] of [['VENTURE_MONTHLY', VENTURE_PRICES.monthly], ['VENTURE_ANNUAL', VENTURE_PRICES.yearly], ['VENTURE_ROUND', VENTURE_PRICES.round]] as const) {
      expect(migration, key).toMatch(new RegExp(`\\('${key}', '[A-Z_]+', (?:'\\w+'|NULL), ${amount}\\.00, 'USD'`));
    }
  });

  it('lists One deal and Team in the structured data once per market, at each book’s figures in its currency, and nothing else (T-215, T-215b)', () => {
    const offers = offerCatalogJsonLd().itemListElement;
    for (const book of PRICE_BOOKS.books) {
      expect(offers.find((offer) => offer.name === `One deal (${book.market})`), book.market).toMatchObject({ price: book.fixedFee, priceCurrency: book.currency });
      expect(offers.find((offer) => offer.name === `Team (${book.market})`), book.market).toMatchObject({ price: bookPlan(book, 'TEAM').prepaidAmount, priceCurrency: book.currency, eligibleRegion: book.market });
    }
    expect(offers.map((offer) => offer.name.replace(/ \(\w+\)$/, '')).filter((name, index, all) => all.indexOf(name) === index)).toEqual(['One deal', 'Team']);
    const help = siteSupportArticles().find((article) => article.id === 'pricing:team')?.text ?? '';
    expect(help).toContain('20% off');
    expect(help).toContain(usd(bookPlan(US_BOOK, 'TEAM').prepaidAmount));
  });

  it('publishes no Firm figure: not on a page, in the structured data, llms.txt or the help chat’s corpus, only “from” its discount (T-215b)', () => {
    const published = [
      JSON.stringify([PLANS, PRICING, MARKET_PRICING, offerCatalogJsonLd(), siteSupportArticles(), LOCALES.map((locale) => site(locale))]),
      llmsText(),
      readFileSync(join(REPO, 'packages/ai/src/support/site-corpus.generated.ts'), 'utf8'),
      ...['app', 'components', 'lib', 'messages', 'views'].flatMap((dir) => sourceFiles(join(SITE, dir)).map((file) => readFileSync(file, 'utf8'))),
    ].join('\n');
    for (const book of PRICE_BOOKS.books) {
      const firm = bookPlan(book, 'FIRM');
      const prepaid = formatAmount(firm.prepaidAmount, book.currency, { display: 'symbol', fraction: 'trim' });
      // The prepayment however it is written (¥15,750,000 · 15.750.000 € · "15750000") and the commitment's size.
      const figures = [prepaid, prepaid.replace(/^[^\d]+|[^\d]+$/g, ''), `"${firm.prepaidAmount}"`, `${firm.includedPacts} deals`, `${firm.includedPacts}-deal`];
      for (const figure of figures) expect(published.includes(figure), `${book.market}: ${figure}`).toBe(false);
    }
    expect(PLANS.find((plan) => plan.id === 'firm')?.price).toBe(`From ${bookPlan(US_BOOK, 'FIRM').fixedDiscountPct}% off`);
  });

  it('keeps the books out of the browser: no client component imports them, so no script carries a Firm figure (T-215b)', () => {
    // A value import (not `import type`) from a 'use client' file, followed through the site's own modules.
    const imports = (file: string) =>
      [...readFileSync(file, 'utf8').matchAll(/^import (?!type )[^;]*? from '(\.[^']+)';/gm)].flatMap(([, spec]) =>
        [`${spec}.ts`, `${spec}.tsx`, `${spec}/index.ts`, spec!].map((candidate) => resolve(dirname(file), candidate)).filter((path) => /\.(tsx?|json)$/.test(path) && statSync(path, { throwIfNoEntry: false })?.isFile()).slice(0, 1),
      );
    const reached = new Set<string>();
    const visit = (file: string) => {
      if (reached.has(file)) return;
      reached.add(file);
      imports(file).forEach(visit);
    };
    sourceFiles(SITE).filter((file) => /^['"]use client['"]/.test(readFileSync(file, 'utf8'))).forEach(visit);
    const books = ['lib/price-books.ts', 'lib/price-books.json', 'lib/content.ts', 'lib/pricing-page.ts'];
    expect([...reached].map((file) => relative(SITE, file)).filter((path) => books.includes(path))).toEqual([]);
  });

  it('shows the SSO add-on only at the figures the 2026-11-28 decision record sets', () => {
    const research = readFileSync(join(REPO, 'docs/pricing-research.md'), 'utf8');
    const decision = research.slice(research.indexOf('## Enterprise SSO pricing (decided 2026-11-28)'), research.indexOf('## Local market price books'));
    expect(decision).toContain(`One-time setup: ${usd(SSO_ADD_ON.setup)} per org`);
    expect(decision).toContain(`Annual: ${usd(SSO_ADD_ON.perConnectionYearly)} per IdP connection`);
  });
});
