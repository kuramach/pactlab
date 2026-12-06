import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { IndustriesPage, IndustryPage } from '../views/industries';
import { TryPackPage } from '../views/try';
import { site } from './i18n/catalog';
import { industryScreen, screenFile } from './screens';
import { LOCALES } from './i18n/locales';
import { PUBLISHED_INDUSTRIES } from './industry-stories';
import { TRY_PACKS } from './try';

const industryHtml = (locale: (typeof LOCALES)[number], slug: string) => renderToStaticMarkup(createElement(IndustryPage, { locale, slug }));

/** The words a visitor reads without opening anything: scripts and the collapsed answers left out. */
function visibleWords(html: string): number {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/(<\/summary>)[\s\S]*?(<\/details>)/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/g, ' ');
  return text.split(/\s+/).filter((word) => /\w/.test(word)).length;
}

describe('industry pages (T-214d, item 8)', () => {
  it('have five sections under the hero, in every language', () => {
    for (const locale of LOCALES) {
      for (const industry of PUBLISHED_INDUSTRIES) {
        const html = industryHtml(locale, industry.slug);
        expect(html.match(/<h1[\s>]/g), `${locale} ${industry.slug}`).toHaveLength(1);
        expect(html.match(/<h2[\s>]/g), `${locale} ${industry.slug}`).toHaveLength(industry.slug === 'multifamily' ? 6 : 5);
      }
    }
  });

  it('are about 450 words in English, not 762–1,089', () => {
    for (const industry of PUBLISHED_INDUSTRIES) {
      const count = visibleWords(industryHtml('en', industry.slug));
      expect(count, industry.slug).toBeGreaterThan(200);
      expect(count, industry.slug).toBeLessThanOrEqual(520);
    }
  });

  it('keep the FAQ structured data and link to the sample deal', () => {
    const html = industryHtml('en', 'multifamily');
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('href="/try/multifamily"');
  });

  it('each show their own product screen in the reader’s language, never an illustration in the hero (T-214d2)', () => {
    for (const industry of PUBLISHED_INDUSTRIES) {
      const html = industryHtml('en', industry.slug);
      expect(html, industry.slug).not.toContain('/illustrations/');
      const screen = industryScreen(industry.slug);
      expect(screen, `${industry.slug} has no screen: add its step to apps/e2e/site-screens and run site:screens`).not.toBeNull();
      for (const locale of LOCALES) {
        const src = screenFile(screen!, locale, 800, 'avif');
        expect(readFileSync(new URL(`../public${src}`, import.meta.url)).length).toBeLessThan(120_000);
        expect(readFileSync(new URL(`../public${screenFile(screen!, locale, 800, 'webp')}`, import.meta.url)).length, `${locale} ${industry.slug}`).toBeLessThan(60_000);
        expect(industryHtml(locale, industry.slug), `${locale} ${industry.slug}`).toContain(src);
      }
    }
  });
});

describe('the industries index (T-214d, item 12)', () => {
  it('lists every industry with a small icon, under 0.5 MB of images in all', () => {
    const html = renderToStaticMarkup(createElement(IndustriesPage, { locale: 'en' }));
    const sources = [...html.matchAll(/<img[^>]*src="([^"]+)"/g)].map((match) => match[1]!);
    expect(sources).toHaveLength(PUBLISHED_INDUSTRIES.length);
    const bytes = sources.reduce((sum, src) => sum + readFileSync(new URL(`../public${src}`, import.meta.url)).length, 0);
    expect(bytes).toBeLessThan(500_000);
    expect(sources.every((src) => src.endsWith('.svg'))).toBe(true);
  });
});

describe('try pages (T-214d, item 15)', () => {
  it('open the sample deal from one button above the downloads', () => {
    for (const locale of LOCALES) {
      const html = renderToStaticMarkup(createElement(TryPackPage, { locale, slug: 'multifamily' }));
      const words = site(locale).ui.tryPage;
      expect(html.indexOf(words.open), locale).toBeGreaterThan(-1);
      expect(html.indexOf(words.open), locale).toBeLessThan(html.indexOf(`>${words.filesTitle}<`));
    }
    expect(TRY_PACKS.every((pack) => pack.folderUrl.startsWith('https://github.com/'))).toBe(true);
  });
});
