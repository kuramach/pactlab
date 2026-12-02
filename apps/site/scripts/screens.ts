import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { SCREEN_IDS, SCREEN_LOCALES, SCREEN_MANIFEST, SCREEN_WIDTHS, screenFile, type ScreenManifest } from '../lib/screens';

/**
 * The site's screen encoder (T-214h). Reads the raw captures the app walk wrote (apps/e2e/site-screens, raw PNGs at
 * twice the frame's density) and writes, for every screen and language, AVIF, WebP and PNG at the frame's two widths
 * into public/screens/<locale>/, plus lib/screens.manifest.json, which the pages and their tests read.
 * Encoding only: no pixel is changed besides the resize.
 *
 *   pnpm --filter @pactlab/site site:screens          # the app walk, then this
 *   pnpm --filter @pactlab/site site:screens:encode   # this alone, from the last walk
 *
 * A screen the walk did not take this time (a `SCREENS_ONLY` run, or a fresh checkout with no raw captures) keeps
 * its encoded files and manifest entry; only the screens in the raw folder are replaced.
 *
 * sharp comes with Next.js (its image optimizer), so it is loaded from there rather than added as a dependency.
 */
const SITE = resolve(import.meta.dirname, '..');
const RAW = resolve(SITE, '../e2e/.data/site-screens');
const OUT = join(SITE, 'public/screens');

type Sharp = (input: Buffer) => {
  resize(width: number): ReturnType<Sharp>;
  avif(options: { quality: number; effort: number }): ReturnType<Sharp>;
  webp(options: { quality: number; effort: number }): ReturnType<Sharp>;
  png(options: { compressionLevel: number; palette: boolean; quality: number }): ReturnType<Sharp>;
  toBuffer(): Promise<Buffer>;
};
const fromNext = createRequire(createRequire(join(SITE, 'package.json')).resolve('next/package.json'));
const sharp = fromNext('sharp') as Sharp;

interface Raw { file: string; width: number; height: number; callouts: [number, number][]; path: string; capturedAt: string }
const raw = JSON.parse(readFileSync(join(RAW, 'manifest.json'), 'utf8')) as Record<string, Partial<Record<string, Raw>>>;

const manifest: ScreenManifest = {};
const missing: string[] = [];
let kept = 0;
for (const id of SCREEN_IDS) {
  for (const locale of SCREEN_LOCALES) {
    const shot = raw[id]?.[locale];
    if (!shot) {
      const before = SCREEN_MANIFEST[id]?.[locale];
      if (before && existsSync(join(SITE, 'public', screenFile(id, locale, SCREEN_WIDTHS[0], 'webp')))) {
        (manifest[id] ??= {})[locale] = before;
        kept += 1;
      } else missing.push(`${id} (${locale})`);
      continue;
    }
    const source = readFileSync(join(RAW, shot.file));
    mkdirSync(join(OUT, locale), { recursive: true });
    const bytes: Record<string, number> = {};
    for (const width of SCREEN_WIDTHS) {
      const base = join(OUT, locale, `${id}-${width}`);
      const encoded = {
        avif: await sharp(source).resize(width).avif({ quality: 52, effort: 6 }).toBuffer(),
        webp: await sharp(source).resize(width).webp({ quality: 78, effort: 6 }).toBuffer(),
        // The PNG is only the fallback for a browser with neither AVIF nor WebP: one width is enough.
        ...(width === SCREEN_WIDTHS[0] ? { png: await sharp(source).resize(width).png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer() } : {}),
      };
      for (const format of ['avif', 'webp', 'png']) rmSync(`${base}.${format}`, { force: true });
      for (const [format, buffer] of Object.entries(encoded)) {
        writeFileSync(`${base}.${format}`, buffer);
        bytes[`${format}-${width}`] = buffer.length;
      }
    }
    (manifest[id] ??= {})[locale] = { width: shot.width, height: shot.height, callouts: shot.callouts, path: shot.path, capturedAt: shot.capturedAt, bytes };
  }
}
writeFileSync(join(SITE, 'lib/screens.manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`screens: ${Object.keys(manifest).length} of ${SCREEN_IDS.length} in ${SCREEN_LOCALES.length} languages (${kept} kept from before)\n`);
if (missing.length > 0) process.stdout.write(`not captured (the site may not use these): ${missing.join(', ')}\n`);
