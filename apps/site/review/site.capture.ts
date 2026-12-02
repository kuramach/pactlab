import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, type Page } from '@playwright/test';

/**
 * The site review walk (T-214). Every page `next build` writes to out/ is visited in every language,
 * at desktop (1440 px) and phone (390 px) width; each width is photographed and measured. The
 * site follows the device's setting (T-213h2): `SITE_REVIEW_SCHEME=dark` takes the dark run, else light. Re-run
 * before and after each stage-2 slice and compare the folders. It changes nothing on the site.
 */
const SCHEME = process.env['SITE_REVIEW_SCHEME'] === 'dark' ? 'dark' : 'light';
test.use({ colorScheme: SCHEME });
const OUT_DIR = resolve(import.meta.dirname, '../out');
/** `SITE_REVIEW_SHOTS=<folder>` writes elsewhere, so a slice's after-pictures sit beside the review's before-pictures. */
const SHOTS = resolve(process.env['SITE_REVIEW_SHOTS'] ?? resolve(import.meta.dirname, '../../../docs/site/2026-12-review'));

const VIEWPORTS = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;
type Viewport = keyof typeof VIEWPORTS;
/** English pages are cut long enough to read a whole marketing page; translations are checked for breaks. */
const MAX_HEIGHT: Record<'en' | 'translated', Record<Viewport, number>> = {
  en: { desktop: 6000, phone: 9000 },
  translated: { desktop: 1400, phone: 2600 },
};
const LOCALES = ['en', 'de', 'fr', 'ja'] as const;
type Locale = (typeof LOCALES)[number];

const listed = (name: string) => (process.env[name] ?? '').split(',').map((item) => item.trim()).filter(Boolean);
const ONLY_LOCALES = listed('SITE_REVIEW_LOCALES');
const ONLY_PAGES = listed('SITE_REVIEW_PAGES');
/** `SITE_REVIEW_CHROME=only` photographs just the top bar, footer and phone menu; `off` skips them. */
const CHROME = process.env['SITE_REVIEW_CHROME'] ?? 'on';

/** Every page the static export holds, as its URL path. */
function pagesInBuild(dir = OUT_DIR, prefix = '/'): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === 'index.html') found.push(prefix);
    else if (statSync(path).isDirectory() && !name.startsWith('_')) found.push(...pagesInBuild(path, `${prefix}${name}/`));
  }
  return found.sort();
}

const localeOf = (path: string): Locale => (LOCALES.find((locale) => locale !== 'en' && path.startsWith(`/${locale}/`)) ?? 'en');
const slug = (path: string) => path.replace(/^\/(de|fr|ja)\//, '/').replace(/^\/|\/$/g, '').replace(/\//g, '--') || 'home';

interface Link { text: string; href: string }
interface Measures {
  title: string;
  description: string | null;
  canonical: string | null;
  robots: string | null;
  lang: string;
  hreflang: string[];
  structuredData: string[];
  h1: string[];
  sections: string[];
  words: number;
  /** Buttons and button-styled links in the main content, with whether they show without scrolling. */
  ctas: (Link & { aboveFold: boolean })[];
  links: Link[];
  images: { count: number; bytes: number; withoutAlt: number };
  /** Largest contentful paint, milliseconds, on the local server (no network cost). */
  lcp: number | null;
  height: number;
  horizontalOverflow: boolean;
  /** Links and buttons smaller than WCAG 2.2's 24 × 24 CSS px target minimum. */
  smallTargets: number;
}

/** Read the page as a reviewer would: what it says, where it sends you, and how it is built. */
function measure(page: Page): Promise<Measures> {
  return page.evaluate(async () => {
    const text = (node: Element | null) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const main = document.querySelector('main') ?? document.body;
    const words = (main.innerText.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length
      // Japanese has no spaces: count characters, two to a word, so pages compare across languages.
      + Math.round((main.innerText.match(/[぀-ヿ一-鿿]/g) ?? []).length / 2);
    const looksLikeButton = (node: HTMLElement) => {
      if (node.tagName === 'BUTTON') return true;
      const style = getComputedStyle(node);
      const filled = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
      return (filled || parseFloat(style.borderTopWidth) > 0) && parseFloat(style.paddingLeft) >= 8;
    };
    const ctas = [...main.querySelectorAll<HTMLElement>('a, button')]
      .filter((node) => node.offsetParent !== null && looksLikeButton(node))
      .map((node) => ({ text: text(node), href: node.getAttribute('href') ?? '(button)', aboveFold: node.getBoundingClientRect().top + window.scrollY < window.innerHeight }));
    const links = [...main.querySelectorAll('a[href]')].map((node) => ({ text: text(node), href: node.getAttribute('href') ?? '' }));
    const images = [...document.images];
    const bytes = performance.getEntriesByType('resource')
      .filter((entry) => /\.(png|jpe?g|webp|gif|svg|avif)(\?|$)/.test(entry.name))
      .reduce((sum, entry) => sum + ((entry as PerformanceResourceTiming).encodedBodySize || 0), 0);
    const lcp = await new Promise<number | null>((done) => {
      let last: number | null = null;
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) last = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      setTimeout(() => done(last === null ? null : Math.round(last)), 300);
    });
    const smallTargets = [...document.querySelectorAll<HTMLElement>('a[href], button')].filter((node) => {
      if (node.offsetParent === null) return false;
      const box = node.getBoundingClientRect();
      // Links inside a sentence are exempt under WCAG 2.5.8.
      if (getComputedStyle(node).display === 'inline' && node.closest('p, li')) return false;
      return box.width > 0 && (box.width < 24 || box.height < 24);
    }).length;
    return {
      title: document.title,
      description: document.querySelector('meta[name="description"]')?.getAttribute('content') ?? null,
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
      robots: document.querySelector('meta[name="robots"]')?.getAttribute('content') ?? null,
      lang: document.documentElement.lang,
      hreflang: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((node) => node.getAttribute('hreflang') ?? ''),
      structuredData: [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((node) => {
        try {
          const data = JSON.parse(node.textContent ?? 'null') as { '@type'?: string; '@graph'?: { '@type'?: string }[] } | null;
          return (data?.['@graph'] ?? [data]).map((item) => String(item?.['@type'] ?? '?'));
        } catch {
          return ['(unreadable)'];
        }
      }),
      h1: [...document.querySelectorAll('h1')].map(text),
      sections: [...main.querySelectorAll('h2')].map(text),
      words,
      ctas,
      links,
      images: { count: images.length, bytes, withoutAlt: images.filter((image) => !image.hasAttribute('alt')).length },
      lcp,
      height: document.documentElement.scrollHeight,
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      smallTargets,
    };
  });
}

/** The document, its fonts, its images and two frames. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  await page.evaluate('document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))');
}

interface PageRecord {
  path: string;
  locale: Locale;
  files: string[];
  desktop?: Measures;
  phone?: Measures;
  error?: string;
}

async function photograph(page: Page, path: string, locale: Locale, name: string, record: PageRecord): Promise<void> {
  const dir = join(SHOTS, locale);
  mkdirSync(dir, { recursive: true });
  for (const viewport of Object.keys(VIEWPORTS) as Viewport[]) {
    await page.setViewportSize(VIEWPORTS[viewport]);
    await page.goto(path);
    await settle(page);
    record[viewport] = await measure(page);
    const height = Math.min(record[viewport].height, MAX_HEIGHT[locale === 'en' ? 'en' : 'translated'][viewport]);
    const file = `${name}.${viewport}.jpg`;
    await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 50, fullPage: true, animations: 'disabled', caret: 'hide', clip: { x: 0, y: 0, width: VIEWPORTS[viewport].width, height } });
    record.files.push(`${locale}/${file}`);
  }
}

test('the site, every page, every language', async ({ page, context }) => {
  // The language switcher's cookie would otherwise follow the walk from one locale to the next.
  await context.clearCookies();
  await page.emulateMedia({ colorScheme: SCHEME, reducedMotion: 'reduce' });
  const pages = pagesInBuild()
    .filter((path) => path !== '/404/')
    .filter((path) => ONLY_LOCALES.length === 0 || ONLY_LOCALES.includes(localeOf(path)))
    .filter((path) => ONLY_PAGES.length === 0 || ONLY_PAGES.includes(path))
    .filter(() => CHROME !== 'only');
  const records: PageRecord[] = [];
  for (const path of pages) {
    const locale = localeOf(path);
    const record: PageRecord = { path, locale, files: [] };
    try {
      await photograph(page, path, locale, slug(path), record);
    } catch (error) {
      record.error = error instanceof Error ? error.message.split('\n')[0] : String(error);
      process.stderr.write(`[site-review] ${path}: ${record.error}\n`);
    }
    records.push(record);
  }

  // Page not found, and the top bar and footer on their own (open menu on the phone).
  const chrome: PageRecord[] = [];
  if (CHROME !== 'off') {
    if (CHROME !== 'only') {
      const missing: PageRecord = { path: '/no-such-page/', locale: 'en', files: [] };
      await photograph(page, '/no-such-page/', 'en', '404', missing).catch((error: unknown) => { missing.error = String(error); process.stderr.write(`[site-review] 404: ${missing.error}\n`); });
      records.push(missing);
    }
    for (const locale of LOCALES.filter((item) => ONLY_LOCALES.length === 0 || ONLY_LOCALES.includes(item))) {
      const home = locale === 'en' ? '/' : `/${locale}/`;
      const record: PageRecord = { path: home, locale, files: [] };
      mkdirSync(join(SHOTS, 'chrome'), { recursive: true });
      for (const viewport of Object.keys(VIEWPORTS) as Viewport[]) {
        await page.setViewportSize(VIEWPORTS[viewport]);
        await page.goto(home);
        await settle(page);
        for (const part of ['header', 'footer'] as const) {
          const element = page.locator(part).first();
          if ((await element.count()) === 0) continue;
          const file = `chrome/${locale}.${part}.${viewport}.jpg`;
          await element.screenshot({ path: join(SHOTS, file), type: 'jpeg', quality: 70, animations: 'disabled' });
          record.files.push(file);
        }
        if (viewport === 'phone') {
          // The compact menu is a <details> disclosure; its <summary> carries the label.
          const menu = page.locator('header nav summary[aria-label]').last();
          if (await menu.isVisible().catch(() => false)) {
            await page.evaluate('window.scrollTo(0, 0)');
            await menu.click();
            await settle(page);
            const file = `chrome/${locale}.menu-open.phone.jpg`;
            await page.screenshot({ path: join(SHOTS, file), type: 'jpeg', quality: 70, animations: 'disabled' });
            record.files.push(file);
          }
        }
      }
      chrome.push(record);
    }
  }

  mkdirSync(SHOTS, { recursive: true });
  // A partial run is written to its own file so it never overwrites the full index.
  const index = ONLY_LOCALES.length === 0 && ONLY_PAGES.length === 0 && CHROME === 'on' ? 'index.json' : 'index.partial.json';
  writeFileSync(join(SHOTS, index), `${JSON.stringify({ capturedWith: 'apps/site/review (T-214)', viewports: VIEWPORTS, pages: records, chrome }, null, 2)}\n`);
});
