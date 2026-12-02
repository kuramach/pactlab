import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';

/**
 * The camera for the UX review (T-213). Each screen is captured in four states, light and dark at
 * desktop and phone width, as JPEGs under docs/ux/2026-12-review/<role>/. A dark capture that is
 * byte-identical to its light one is not written (the app had no dark styles in December 2026); the
 * manifest records it, so a later run shows the moment dark mode starts to differ.
 */
// `UX_OUT=docs/screenshots/T-213a/after` writes a slice's "after" pictures elsewhere, so the review's own pictures stay its "before".
export const OUT = process.env['UX_OUT'] ? resolve(import.meta.dirname, '../../..', process.env['UX_OUT']) : resolve(import.meta.dirname, '../../../docs/ux/2026-12-review');

export const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
} as const;

/** Tall pages are cut here: enough to judge a screen, small enough to keep the folder reviewable. */
const MAX_HEIGHT = { desktop: 3200, phone: 4200 } as const;

export interface ShotRecord {
  role: string;
  screen: string;
  title: string;
  url: string;
  files: string[];
  darkSameAsLight: { desktop: boolean; phone: boolean };
  error?: string;
}

const records: ShotRecord[] = [];

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'home';

/** Wait for what a person would see: the document, its fonts and two frames. */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  // A string, so this package needs no DOM types: the browser runs it as written.
  await page.evaluate('document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))');
}

async function capture(page: Page, viewport: keyof typeof VIEWPORTS): Promise<Buffer> {
  const height = await page.evaluate<number>('document.documentElement.scrollHeight');
  const { width } = VIEWPORTS[viewport];
  return page.screenshot({
    type: 'jpeg',
    quality: 70,
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
    clip: { x: 0, y: 0, width, height: Math.min(height, MAX_HEIGHT[viewport]) },
  });
}

/**
 * Photograph the page the browser is on in all four states. The page is reloaded at each width so
 * server-rendered layouts are the ones that width really gets; `reload: false` keeps in-page state
 * (a form's second step) and only resizes.
 */
export async function shoot(page: Page, role: string, title: string, options: { reload?: boolean } = {}): Promise<void> {
  const reload = options.reload ?? true;
  const screen = slug(title);
  const dir = join(OUT, slug(role));
  mkdirSync(dir, { recursive: true });
  const record: ShotRecord = { role, screen, title, url: new URL(page.url()).pathname + new URL(page.url()).search, files: [], darkSameAsLight: { desktop: false, phone: false } };
  try {
    for (const viewport of Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[]) {
      await page.setViewportSize(VIEWPORTS[viewport]);
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
      if (reload) await page.reload();
      await settle(page);
      const light = await capture(page, viewport);
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await settle(page);
      const dark = await capture(page, viewport);
      const lightFile = `${screen}.${viewport}.light.jpg`;
      writeFileSync(join(dir, lightFile), light);
      record.files.push(`${slug(role)}/${lightFile}`);
      if (light.equals(dark)) {
        record.darkSameAsLight[viewport] = true;
      } else {
        const darkFile = `${screen}.${viewport}.dark.jpg`;
        writeFileSync(join(dir, darkFile), dark);
        record.files.push(`${slug(role)}/${darkFile}`);
      }
    }
  } catch (error) {
    record.error = error instanceof Error ? error.message.split('\n')[0] : String(error);
  } finally {
    await page.setViewportSize(VIEWPORTS.desktop);
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  }
  records.push(record);
}

/** Go to a path and photograph it; a screen that fails to load is recorded, not fatal. */
export async function visit(page: Page, role: string, title: string, path: string): Promise<void> {
  try {
    await page.goto(path);
    await settle(page);
  } catch (error) {
    records.push({ role, screen: slug(title), title, url: path, files: [], darkSameAsLight: { desktop: false, phone: false }, error: error instanceof Error ? error.message.split('\n')[0] : String(error) });
    return;
  }
  await shoot(page, role, title);
}

/** The run's index: every screen, its URL and files, written last. A partial run (UX_ONLY) replaces only its own screens. */
export function writeManifest(): void {
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'index.json');
  const taken = new Set(records.map((record) => `${record.role}/${record.screen}`));
  const earlier: ShotRecord[] = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { screens: ShotRecord[] }).screens : [];
  const screens = [...earlier.filter((record) => !taken.has(`${record.role}/${record.screen}`)), ...records];
  writeFileSync(file, `${JSON.stringify({ capturedWith: 'apps/e2e/ux-review (T-213)', viewports: VIEWPORTS, screens }, null, 2)}\n`);
}
