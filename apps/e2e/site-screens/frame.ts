import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { signIn, LEAD } from '../support/login';
import { WEB_ORIGIN } from '../support/env';

/**
 * The site's camera (T-214h). A screen is one real app page, cropped to one thing: a fixed 800 × 500 CSS-pixel
 * frame (16:10) taken at twice the pixel density, anchored on the element the screen is about, with two or three
 * callout points measured on the page itself. The state is set up once in English; each language then reloads the
 * same page with the app's language cookie, and finds the same elements by their place in the page (the DOM is the
 * same in every language), so the crop and the callouts follow the words wherever they wrap.
 *
 * Raw PNGs and a manifest go to apps/e2e/.data/site-screens/; the site's encoder (apps/site/scripts/screens.ts)
 * turns them into AVIF, WebP and PNG at two widths. Nothing here is retouched.
 */
export const RAW_DIR = resolve(import.meta.dirname, '../.data/site-screens');
export const SCREEN_LOCALES = ['en', 'de', 'fr', 'ja'] as const;
export type ScreenLocale = (typeof SCREEN_LOCALES)[number];
/** The frame in CSS pixels; the image is twice this. */
export const FRAME = { width: 800, height: 500 } as const;
const VIEWPORT = { width: 1280, height: 900 } as const;
const PADDING = 20;

export interface RawShot {
  file: string;
  width: number;
  height: number;
  /** Each callout's point, as a share of the frame's width and height. */
  callouts: [number, number][];
  /** Where in the app it was taken, ids replaced, for the record. */
  path: string;
  capturedAt: string;
}

type Manifest = Record<string, Partial<Record<ScreenLocale, RawShot>>>;
const MANIFEST = join(RAW_DIR, 'manifest.json');

function readManifest(): Manifest {
  return existsSync(MANIFEST) ? (JSON.parse(readFileSync(MANIFEST, 'utf8')) as Manifest) : {};
}

/** A browser at the site's frame density, signed in as `page`'s person, reading the app in `locale`. */
async function contextFor(browser: Browser, page: Page, locale: ScreenLocale): Promise<BrowserContext> {
  const state = await page.context().storageState();
  const host = new URL(WEB_ORIGIN).hostname;
  const cookies = [...state.cookies.filter((cookie) => cookie.name !== 'pactlab_locale'), { name: 'pactlab_locale', value: locale, domain: host, path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' as const }];
  return browser.newContext({ storageState: { ...state, cookies }, viewport: VIEWPORT, deviceScaleFactor: 2, timezoneId: 'UTC', locale: 'en-US', colorScheme: 'light', reducedMotion: 'reduce' });
}

/** The corner buttons (help, what's new, bug report) float over every app page; the site shows the page, not them. */
const HIDE_FLOATING = `(() => {
  for (const node of document.querySelectorAll('body *')) {
    const style = getComputedStyle(node);
    if (style.position !== 'fixed') continue;
    const box = node.getBoundingClientRect();
    if (box.bottom > window.innerHeight - 140 && box.width < 420) node.style.visibility = 'hidden';
  }
})()`;

/** A selector that finds this element again by its place in the page: the same in every language. Built from source, so this package needs no DOM types. */
const CSS_PATH = new Function(
  'element',
  `const parts = [];
  let node = element;
  while (node && node.tagName !== 'BODY' && node.parentElement) {
    const same = [...node.parentElement.children].filter((child) => child.tagName === node.tagName);
    parts.unshift(node.tagName.toLowerCase() + ':nth-of-type(' + (same.indexOf(node) + 1) + ')');
    node = node.parentElement;
  }
  return 'body > ' + parts.join(' > ');`,
) as (element: unknown) => string;

async function pathOf(locator: Locator): Promise<string> {
  return locator.first().evaluate(CSS_PATH, undefined, { timeout: 20_000 });
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  await page.evaluate('document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))');
}

/** A screen taken outside the app (the Rinse window, which has one language): the same picture for every language. */
export function writeRawShot(id: string, png: Buffer, callouts: [number, number][], path: string): void {
  const manifest = readManifest();
  const entry = (manifest[id] ??= {});
  for (const locale of SCREEN_LOCALES) {
    mkdirSync(join(RAW_DIR, locale), { recursive: true });
    writeFileSync(join(RAW_DIR, locale, `${id}.png`), png);
    entry[locale] = { file: `${locale}/${id}.png`, width: FRAME.width * 2, height: FRAME.height * 2, callouts, path, capturedAt: new Date().toISOString() };
  }
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  process.stderr.write(`[site-screens] ${id}: one language, copied to ${SCREEN_LOCALES.length}\n`);
}

export interface ScreenSpec {
  id: string;
  /** The app page, opened by every language. */
  path: string;
  /** What the screen is about: the frame's top-left sits just above and left of it. */
  focus: (page: Page) => Locator;
  /** Two or three points the site's caption explains, in order. */
  callouts: ((page: Page) => Locator)[];
  /** Shift the frame from the focus, in CSS pixels (e.g. to show the heading above it). */
  offset?: { x?: number; y?: number };
}

/**
 * Photograph one screen in every language. The elements are found once on `page` (English, with the state the
 * walk just made), then by their place in the page in each language's browser.
 */
export async function frame(browser: Browser, page: Page, spec: ScreenSpec): Promise<void> {
  mkdirSync(join(RAW_DIR, 'en'), { recursive: true });
  await page.setViewportSize(VIEWPORT);
  await page.goto(spec.path);
  await settle(page);
  const focusPath = await pathOf(spec.focus(page));
  const calloutPaths = await Promise.all(spec.callouts.map((callout) => pathOf(callout(page))));
  const manifest = readManifest();
  const entry = (manifest[spec.id] ??= {});
  for (const locale of SCREEN_LOCALES) {
    const context = await contextFor(browser, page, locale);
    try {
      const shot = await context.newPage();
      await shot.goto(spec.path);
      await settle(shot);
      await shot.evaluate(HIDE_FLOATING);
      const lang = await shot.evaluate<string>('document.documentElement.lang');
      if (!lang.startsWith(locale)) throw new Error(`${spec.id}: the app answered in ${lang}, not ${locale}`);
      const focus = await shot.locator(focusPath).boundingBox({ timeout: 20_000 });
      if (!focus) throw new Error(`${spec.id} (${locale}): the focus is not on the page`);
      const scrollY = await shot.evaluate<number>('window.scrollY');
      const boxes = [];
      for (const path of calloutPaths) {
        const box = await shot.locator(path).boundingBox({ timeout: 20_000 });
        if (!box) throw new Error(`${spec.id} (${locale}): a callout is not on the page`);
        boxes.push({ ...box, y: box.y + scrollY });
      }
      const pageHeight = await shot.evaluate<number>('document.documentElement.scrollHeight');
      // The frame starts at the focus, moved up or left only as far as it takes to hold every callout.
      let x = Math.round(focus.x - PADDING + (spec.offset?.x ?? 0));
      let y = Math.round(focus.y + scrollY - PADDING + (spec.offset?.y ?? 0));
      for (const box of boxes) {
        if (box.y + Math.min(box.height, 60) + PADDING > y + FRAME.height) y = Math.round(box.y + Math.min(box.height, 60) + PADDING - FRAME.height);
        if (box.y - PADDING < y) y = Math.round(box.y - PADDING);
        if (box.x + Math.min(box.width, 160) + PADDING > x + FRAME.width) x = Math.round(box.x + Math.min(box.width, 160) + PADDING - FRAME.width);
        if (box.x - PADDING < x) x = Math.round(box.x - PADDING);
      }
      x = Math.max(0, Math.min(VIEWPORT.width - FRAME.width, x));
      y = Math.max(0, Math.min(pageHeight - FRAME.height, y));
      const callouts: [number, number][] = [];
      for (const box of boxes) {
        const cx = (box.x + Math.min(box.width, 160) / 2 - x) / FRAME.width;
        const cy = (box.y + Math.min(box.height, 60) / 2 - y) / FRAME.height;
        if (cx < 0 || cx > 1 || cy < 0 || cy > 1) throw new Error(`${spec.id} (${locale}): the callouts do not fit one frame`);
        callouts.push([Math.round(cx * 1000) / 1000, Math.round(cy * 1000) / 1000]);
      }
      const png = await shot.screenshot({ type: 'png', fullPage: true, animations: 'disabled', caret: 'hide', clip: { x, y, ...FRAME } });
      mkdirSync(join(RAW_DIR, locale), { recursive: true });
      const file = `${locale}/${spec.id}.png`;
      writeFileSync(join(RAW_DIR, file), png);
      entry[locale] = {
        file,
        width: FRAME.width * 2,
        height: FRAME.height * 2,
        callouts,
        path: spec.path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, ':id'),
        capturedAt: new Date().toISOString(),
      };
    } finally {
      await context.close();
    }
  }
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  process.stderr.write(`[site-screens] ${spec.id}: ${SCREEN_LOCALES.length} languages\n`);
}

/** One sign-in per few hours: sign-in codes are rate-limited, and a re-run should not spend them. */
export async function signInOnce(page: Page): Promise<void> {
  const saved = join(RAW_DIR, 'auth.json');
  if (existsSync(saved) && Date.now() - statSync(saved).mtimeMs < 4 * 3_600_000) {
    await page.context().addCookies((JSON.parse(readFileSync(saved, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] }).cookies);
    await page.goto('/');
    if (!page.url().includes('/login')) return;
  }
  await signIn(page, LEAD);
  mkdirSync(RAW_DIR, { recursive: true });
  await page.context().storageState({ path: saved });
}

