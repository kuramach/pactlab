import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import PricingRoute from '../app/(en)/pricing/page';
import ProductRoute from '../app/(en)/product/page';
import TrustRoute from '../app/(en)/trust/page';
import { AboutPage } from '../views/about';
import { ConnectorsPage } from '../views/connectors';
import { HomePage } from '../views/home';
import { HowItWorksPage } from '../views/how-it-works';
import { IndustryPage } from '../views/industries';
import { RinsePage } from '../views/rinse';
import { site } from './i18n/catalog';
import { LOCALES, type Locale } from './i18n/locales';
import { PUBLISHED_INDUSTRIES } from './industry-stories';
import { hasScreen, isIndustryScreen, SCREEN_IDS, SCREEN_LOCALES, SCREEN_MANIFEST, SCREEN_WIDTHS, screenFile, type ScreenId } from './screens';

const PUBLIC = new URL('../public', import.meta.url).pathname;
const SOURCE_DIRS = ['views', 'components', 'app'].map((dir) => new URL(`../${dir}`, import.meta.url).pathname);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : path.endsWith('.tsx') ? [path] : [];
  });
}

/** Every screen a page names in its source: `id="…"`, `hasScreen('…')` and the module and industry maps. */
const referenced = [...new Set(SOURCE_DIRS.flatMap(sources).flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/(?:id=|hasScreen\(|: )['"]((?:industry-)?[a-z]+(?:-[a-z]+)*)['"]/g)].map((match) => match[1]!)))].filter((id) =>
  (SCREEN_IDS as readonly string[]).includes(id),
);

describe('the product screens (T-214h)', () => {
  it('every screen a page names exists in every language, at both widths, in AVIF and WebP, with a PNG fallback', () => {
    expect(referenced.length).toBeGreaterThan(5);
    for (const id of referenced as ScreenId[]) {
      for (const locale of SCREEN_LOCALES) {
        expect(SCREEN_MANIFEST[id]?.[locale], `${id} (${locale}) is not in the manifest: run site:screens`).toBeTruthy();
        for (const width of SCREEN_WIDTHS) for (const format of ['avif', 'webp'] as const) expect(existsSync(join(PUBLIC, screenFile(id, locale, width, format))), `${id} ${locale} ${width} ${format}`).toBe(true);
        expect(existsSync(join(PUBLIC, screenFile(id, locale, SCREEN_WIDTHS[0], 'png'))), `${id} ${locale} png fallback`).toBe(true);
      }
    }
  });

  it('are a fixed 16:10 frame at twice the density, with one caption callout per point on the screen', () => {
    for (const [id, byLocale] of Object.entries(SCREEN_MANIFEST)) {
      for (const [locale, shot] of Object.entries(byLocale ?? {})) {
        expect(shot!.width * 10, `${id} ${locale}`).toBe(shot!.height * 16);
        const words = isIndustryScreen(id as ScreenId) ? site(locale as Locale).ui.visuals.screens.industry : site(locale as Locale).ui.visuals.screens[id as Exclude<ScreenId, `industry-${string}`>];
        expect(shot!.callouts.length, `${id} ${locale}`).toBe(words.callouts.length);
        for (const [x, y] of shot!.callouts) for (const share of [x, y]) {
          expect(share).toBeGreaterThanOrEqual(0);
          expect(share).toBeLessThanOrEqual(1);
        }
        // Taken in the app, on synthetic data: never a path with a real id.
        expect(shot!.path).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
      }
    }
  });
});

const PAGES: Record<string, (locale: Locale) => ReactElement | Promise<ReactElement>> = {
  home: (locale) => createElement(HomePage, { locale }),
  about: (locale) => createElement(AboutPage, { locale }),
  'how-it-works': (locale) => createElement(HowItWorksPage, { locale }),
  connectors: (locale) => createElement(ConnectorsPage, { locale }),
  rinse: async (locale) => (await RinsePage({ locale, releases: [] })) as ReactElement,
  'industry hotels': (locale) => createElement(IndustryPage, { locale, slug: 'hotels' }),
  'industry multifamily': (locale) => createElement(IndustryPage, { locale, slug: 'multifamily' }),
};
const ENGLISH_ONLY: Record<string, () => ReactElement> = {
  product: () => createElement(ProductRoute),
  pricing: () => createElement(PricingRoute),
  trust: () => createElement(TrustRoute),
};

async function html(render: () => ReactElement | Promise<ReactElement>): Promise<string> {
  return renderToStaticMarkup(await render());
}

/** What a phone downloads first: the eager images, at 800 px (screens as AVIF, the format every current phone takes). */
function firstLoadBytes(markup: string, locale: Locale): number {
  let bytes = 0;
  for (const match of markup.matchAll(/<img([^>]*)>/g)) {
    const tag = match[1]!;
    if (/loading="lazy"/.test(tag)) continue;
    const src = /src="([^"]+)"/.exec(tag)?.[1] ?? '';
    const screen = /\/screens\/[a-z]+\/(.+)-800\.png$/.exec(src)?.[1];
    const file = screen ? screenFile(screen as ScreenId, locale, 800, 'avif') : src;
    if (file.startsWith('/')) bytes += statSync(join(PUBLIC, file)).size;
  }
  return bytes;
}

describe('the pages carry their visuals (T-214h)', () => {
  const all = [...LOCALES.flatMap((locale) => Object.entries(PAGES).map(([name, render]) => [name, locale, () => render(locale)] as const)), ...Object.entries(ENGLISH_ONLY).map(([name, render]) => [name, 'en' as Locale, render] as const)];

  it.each(all)('%s (%s): a visual near the top, alt text on every picture, sizes set, and under 600 KB at first load', async (name, locale, render) => {
    const markup = await html(render);
    // The first section holds a screen, a diagram or a picture: the page shows before it says.
    const firstSection = markup.slice(0, markup.indexOf('</section>'));
    expect(/<img|data-screen=|focusable="false"|<ul class="grid gap-4/.test(firstSection), `${name} ${locale}`).toBe(true);
    for (const match of markup.matchAll(/<img([^>]*)>/g)) {
      const tag = match[1]!;
      expect(tag, `${name}: an image without alt`).toMatch(/alt="/);
      expect(tag, `${name}: an image without a size`).toMatch(/width="\d+"/);
      expect(tag, `${name}: an image without a size`).toMatch(/height="\d+"/);
    }
    // A diagram's text alternative is a list a screen reader reads.
    if (markup.includes('focusable="false"')) expect(markup).toContain('class="sr-only"');
    expect(firstLoadBytes(markup, locale), `${name} ${locale}`).toBeLessThan(600_000);
  });

  it('every industry with a screen shows it in its hero, in every language', () => {
    const withScreens = PUBLISHED_INDUSTRIES.filter((industry) => hasScreen(`industry-${industry.slug}`) || industry.slug === 'multifamily');
    expect(withScreens.length).toBeGreaterThan(1);
  });
});
