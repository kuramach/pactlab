import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, type ReactElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SiteFooter } from '../../components/site-footer';
import { SiteHeader } from '../../components/site-header';
import { headerProps } from '../../views/chrome';
import { SITE_ROUTES } from '../seo';
import { site } from './catalog';
import { ENGLISH_ONLY, englishOnlyReader, FROM_PARAM, isEnglishOnlyPath, isLocalizedPath, splitLocale, TRANSLATED_LOCALES, type TranslatedLocale } from './locales';

/** The path the header believes it is on (it reads usePathname); a page that calls notFound() fails the test. */
let pathname = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  notFound: () => {
    throw new Error(`notFound() on ${pathname}`);
  },
}));

const LOCALE_APP = fileURLToPath(new URL('../../app/[locale]/', import.meta.url));

/** The `app/[locale]` page that serves an English path, and the params it takes: `/product/revenue` → `product/[slug]`. */
function translatedPage(path: string): { file: string; slug?: string } | null {
  let dir = LOCALE_APP;
  let slug: string | undefined;
  for (const segment of path.split('/').filter(Boolean)) {
    if (existsSync(join(dir, segment))) dir = join(dir, segment);
    else if (existsSync(join(dir, '[slug]'))) {
      dir = join(dir, '[slug]');
      slug = segment;
    } else return null;
  }
  const file = join(dir, 'page.tsx');
  return existsSync(file) ? { file, ...(slug ? { slug } : {}) } : null;
}

/** A translated page as a reader sees it: the header, the page and the footer. */
async function render(locale: TranslatedLocale, path: string): Promise<string> {
  const page = translatedPage(path);
  if (!page) throw new Error(`No app/[locale] page serves ${path}`);
  pathname = path === '/' ? `/${locale}` : `/${locale}${path}`;
  const module = (await import(page.file)) as { default: (props: { params: Promise<Record<string, string>> }) => Promise<ReactElement> | ReactElement };
  const body = await module.default({ params: Promise.resolve({ locale, ...(page.slug ? { slug: page.slug } : {}) }) });
  // A streaming render, so async components on a page finish before the HTML is read.
  const stream = await renderToReadableStream(createElement('div', null, createElement(SiteHeader, headerProps(locale)), body, createElement(SiteFooter, { locale })));
  await stream.allReady;
  return new Response(stream).text();
}

const ASSET = /\.[a-z0-9]{2,5}$/i;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

/**
 * Every internal link on a translated page (T-214l): it stays in the page's language, or it goes to a page on the
 * English-only list, carries that list's marker in its text and tells the page where the reader came from. A link to
 * another English page fails here, and so does a stale marker on a link that no longer leaves the language.
 */
function linkProblems(locale: TranslatedLocale, html: string): string[] {
  const marker = site(locale).ui.shell.englishOnly.toLowerCase();
  const problems: string[] = [];
  for (const [, attributes = '', inner = ''] of html.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)) {
    const href = attributes.match(/\bhref="([^"]*)"/)?.[1]?.replace(/&amp;/g, '&');
    // External links, in-page anchors, files, and links that say they lead to another language (the switcher, sources).
    if (!href || !href.startsWith('/') || href.startsWith('//') || /\bhrefLang=|\bhreflang=/i.test(attributes)) continue;
    const [beforeHash = href] = href.split('#');
    const [path = beforeHash, query = ''] = beforeHash.split('?');
    if (ASSET.test(path)) continue;
    const label = text(inner).toLowerCase();
    const split = splitLocale(path);
    if (split.locale === locale) {
      if (!isLocalizedPath(split.path)) problems.push(`${href}: no ${locale} page`);
      if (label.includes(marker)) problems.push(`${href}: marked "${marker}" but stays in ${locale}`);
    } else if (split.locale !== 'en') problems.push(`${href}: another translation`);
    else if (!isEnglishOnlyPath(path)) problems.push(`${href}: an English page that is not on the English-only list`);
    else {
      if (!label.includes(marker)) problems.push(`${href} ("${text(inner)}"): English only, but not marked "${marker}"`);
      if (new URLSearchParams(query).get(FROM_PARAM) !== locale) problems.push(`${href}: does not say it came from ${locale}`);
    }
  }
  return problems;
}

const TRANSLATED_ROUTES = SITE_ROUTES.filter(isLocalizedPath);

describe('translated pages link to translated pages (T-214l)', () => {
  it('decide every page: translated, or English only on purpose', () => {
    expect(SITE_ROUTES.filter((path) => !isLocalizedPath(path))).toEqual(SITE_ROUTES.filter((path) => ENGLISH_ONLY.includes(path)));
    expect([...ENGLISH_ONLY].sort()).toEqual(['/api', '/privacy', '/terms', '/training']);
    for (const path of ['/pricing', '/product/revenue', '/try', '/try/multifamily', '/for/founders', '/case-studies/kroger-albertsons']) expect(isLocalizedPath(path), path).toBe(true);
    for (const path of TRANSLATED_ROUTES) expect(translatedPage(path), path).not.toBeNull();
  });

  for (const locale of TRANSLATED_LOCALES) {
    it(`${locale}: every link stays in ${locale}, except the English-only pages, which are marked`, async () => {
      const problems: string[] = [];
      for (const path of TRANSLATED_ROUTES) problems.push(...linkProblems(locale, await render(locale, path)).map((problem) => `${path}: ${problem}`));
      expect([...new Set(problems)]).toEqual([]);
    });
  }

  it('the home, the top bar, the footer and pricing reach every English-only page they link to with the marker', async () => {
    for (const locale of TRANSLATED_LOCALES) {
      const html = (await render(locale, '/')) + (await render(locale, '/pricing'));
      expect(html, locale).toContain(`/privacy?${FROM_PARAM}=${locale}`);
      expect(html, locale).toContain(`/terms?${FROM_PARAM}=${locale}`);
      expect(html, locale).toContain(`href="/${locale}/pricing"`);
      expect(html, locale).toContain(`href="/${locale}/try"`);
    }
  });

  it('catches a link that leaves the language without saying so', () => {
    expect(linkProblems('de', '<a href="/pricing">Preise</a>')).toHaveLength(1);
    expect(linkProblems('de', '<a href="/terms">Nutzungsbedingungen</a>')).toHaveLength(2);
    expect(linkProblems('de', '<a href="/terms?from=de">Nutzungsbedingungen (Englisch)</a>')).toEqual([]);
    expect(linkProblems('de', '<a href="/de/try">Beispiel-Deal (Englisch)</a>')).toHaveLength(1);
    expect(linkProblems('ja', '<a href="/ja/product/revenue">売上</a><a href="#source-1">[1]</a><a href="https://example.test/">x</a>')).toEqual([]);
  });

  it('greets a reader of an English-only page in the language they came from, else the one they chose', () => {
    expect(englishOnlyReader('?from=ja', '')).toBe('ja');
    expect(englishOnlyReader('', 'a=1; pactlab_locale=fr')).toBe('fr');
    expect(englishOnlyReader('?from=de', 'pactlab_locale=fr')).toBe('de');
    expect(englishOnlyReader('?from=xx', 'pactlab_locale=en')).toBeNull();
    for (const locale of TRANSLATED_LOCALES) expect(site(locale).ui.shell.englishOnlyNote).not.toBe(site('en').ui.shell.englishOnlyNote);
  });
});
