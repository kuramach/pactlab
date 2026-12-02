import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { quotePact } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { PLANS, PRICING } from './content';
import stored from './price-books.json';
import { PLAN_PRICES, PRICE_BOOKS, seededPriceBooks, SSO_ADD_ON, US_BOOK, usd } from './price-books';
import { offerCatalogJsonLd } from './seo';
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

  it('takes the subscription prices from the plans ADR 0025 sets and the billing migration seeds', () => {
    const adr = readFileSync(join(REPO, 'docs/adr/0025-pricing-and-packaging.md'), 'utf8');
    const row = (plan: string) => adr.split('\n').find((line) => line.startsWith(`| **${plan}**`)) ?? '';
    expect(row('Team')).toContain(`${usd(PLAN_PRICES.teamYearly)} a year (shown as ${usd(PLAN_PRICES.teamMonthlyBilledYearly)} a month), or ${usd(PLAN_PRICES.teamMonthly)} monthly`);
    expect(row('Team')).toContain(`extra pacts ${usd(PLAN_PRICES.extraPact)} each`);
    expect(row('Venture Raise')).toContain(`${usd(PLAN_PRICES.ventureMonthly)} a month, ${usd(PLAN_PRICES.ventureYearly)} a year, or ${usd(PLAN_PRICES.ventureRound)} per round`);
    const migration = readFileSync(join(REPO, 'packages/db/prisma/migrations/20261130000000_billing/migration.sql'), 'utf8');
    for (const [key, amount] of [['TEAM_ANNUAL', PLAN_PRICES.teamYearly], ['TEAM_MONTHLY', PLAN_PRICES.teamMonthly], ['VENTURE_MONTHLY', PLAN_PRICES.ventureMonthly], ['VENTURE_ANNUAL', PLAN_PRICES.ventureYearly], ['VENTURE_ROUND', PLAN_PRICES.ventureRound]] as const) {
      expect(migration, key).toMatch(new RegExp(`\\('${key}', '[A-Z_]+', (?:'\\w+'|NULL), ${amount}\\.00, 'USD'`));
    }
  });

  it('shows the SSO add-on only at the figures the 2026-11-28 decision record sets', () => {
    const research = readFileSync(join(REPO, 'docs/pricing-research.md'), 'utf8');
    const decision = research.slice(research.indexOf('## Enterprise SSO pricing (decided 2026-11-28)'), research.indexOf('## Local market price books'));
    expect(decision).toContain(`One-time setup: ${usd(SSO_ADD_ON.setup)} per org`);
    expect(decision).toContain(`Annual: ${usd(SSO_ADD_ON.perConnectionYearly)} per IdP connection`);
  });
});
