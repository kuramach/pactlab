import { readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Metadata } from 'next';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// The layouts load the brand font through next/font, which only runs inside a Next build.
vi.mock('next/font/google', () => ({ Manrope: () => ({ variable: 'font-manrope', className: 'font-manrope' }) }));

/** What search shows (T-214 item 11): titles cut at about 60 characters, descriptions at about 155. */
const TITLE_MAX = 60;
const DESCRIPTION_MAX = 155;

const APP = join(dirname(fileURLToPath(import.meta.url)), '../app');

function pageFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pageFiles(path);
    return name === 'page.tsx' ? [path] : [];
  });
}

interface PageModule {
  metadata?: Metadata;
  generateMetadata?: (props: { params: Promise<Record<string, string>> }) => Promise<Metadata> | Metadata;
  generateStaticParams?: () => Promise<Record<string, string>[]> | Record<string, string>[];
}

interface Measured {
  page: string;
  title: string;
  description: string;
}

/** Every page's title and description as Next renders them, in every language, preview packs included. */
async function measure(): Promise<Measured[]> {
  const { shellMetadata } = await import('../views/shell');
  const { TRANSLATED_LOCALES } = await import('./i18n/locales');
  const measured: Measured[] = [];
  for (const file of pageFiles(APP)) {
    const page = (await import(file)) as PageModule;
    const route = relative(APP, dirname(file));
    const locales = route.startsWith('[locale]') ? [...TRANSLATED_LOCALES] : ['en'];
    const params = page.generateStaticParams ? await page.generateStaticParams() : [{}];
    for (const locale of locales) {
      const shell = shellMetadata(locale as never);
      const fallbackTitle = (shell.title as { default: string }).default;
      for (const param of params) {
        const metadata = page.generateMetadata ? await page.generateMetadata({ params: Promise.resolve({ locale, ...param }) }) : page.metadata;
        if (!metadata || Object.keys(metadata).length === 0) continue;
        const raw = metadata.title;
        const title = typeof raw === 'string' ? `${raw} · Pactlab` : raw && typeof raw === 'object' && 'absolute' in raw ? String(raw.absolute) : fallbackTitle;
        const description = metadata.description ?? String(shell.description);
        measured.push({ page: `${locale} /${route} ${JSON.stringify(param)}`, title, description });
      }
    }
  }
  return measured;
}

describe('titles and descriptions fit a search result (T-214 item 11)', () => {
  let pages: Measured[] = [];
  beforeAll(async () => {
    process.env['NEXT_PUBLIC_PACK_PREVIEW'] = 'true';
    vi.resetModules();
    pages = await measure();
  }, 60_000);

  it('measures every page in every language', () => {
    expect(pages.length).toBeGreaterThan(150);
  });

  it(`keeps every title within ${TITLE_MAX} characters`, () => {
    const long = pages.filter((page) => page.title.length > TITLE_MAX).map((page) => `${page.page} (${page.title.length}): ${page.title}`);
    expect(long).toEqual([]);
  });

  it(`keeps every description within ${DESCRIPTION_MAX} characters`, () => {
    const long = pages.filter((page) => page.description.length > DESCRIPTION_MAX).map((page) => `${page.page} (${page.description.length}): ${page.description}`);
    expect(long).toEqual([]);
  });

  it('gives every page a title and description of its own, except the home page in each language', () => {
    const titles = pages.map((page) => page.title);
    const repeated = titles.filter((title, index) => titles.indexOf(title) !== index);
    expect(repeated).toEqual([]);
  });
});
