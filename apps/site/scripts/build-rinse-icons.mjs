/* global document -- used inside page.evaluate, which runs in the browser */
/**
 * Exports the Rinse identity (T-211) from the SVGs in docs/brand/ (built by docs/brand/build-rinse-logo.py):
 * the Tauri icon set for the desktop app, the favicons and hero lockups for the /rinse page, and the
 * 24/32/48 px legibility sheet. Rendered in Chromium (already installed for the site's e2e), so there is no
 * image dependency.
 *
 *   pnpm --filter @pactlab/site exec node scripts/build-rinse-icons.mjs
 */
import { chromium } from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const brand = join(root, 'docs/brand');
const icons = join(root, 'apps/desktop/src-tauri/icons');
const publicBrand = join(root, 'apps/site/public/brand');
const sheetDir = join(root, 'docs/screenshots/T-211');
for (const dir of [icons, sheetDir]) mkdirSync(dir, { recursive: true });

const dataUri = (file) => `data:image/svg+xml;base64,${readFileSync(join(brand, file)).toString('base64')}`;
const browser = await chromium.launch();
const page = await browser.newPage();

/** Renders an SVG into a transparent square (or the given box) PNG buffer. */
async function png(file, width, height = width) {
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<body style="margin:0;background:transparent"><img src="${dataUri(file)}" style="display:block;width:${width}px;height:${height}px;object-fit:contain"></body>`,
  );
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  return page.screenshot({ omitBackground: true, type: 'png' });
}

// Tauri icon set (tile icon): the files tauri.conf.json bundle.icon lists, plus the Windows and macOS containers.
const tile = {};
// One page, so one size at a time.
for (const size of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) tile[size] = await png('rinse-app-icon.svg', size);
writeFileSync(join(icons, '32x32.png'), tile[32]);
writeFileSync(join(icons, '128x128.png'), tile[128]);
writeFileSync(join(icons, '128x128@2x.png'), tile[256]);
writeFileSync(join(icons, 'icon.png'), tile[512]);

/** Windows .ico with PNG frames. */
function ico(sizes) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = 6 + 16 * sizes.length;
  const entries = sizes.map((size) => {
    const entry = Buffer.alloc(16);
    entry[0] = size === 256 ? 0 : size;
    entry[1] = size === 256 ? 0 : size;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(tile[size].length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += tile[size].length;
    return entry;
  });
  return Buffer.concat([head, ...entries, ...sizes.map((size) => tile[size])]);
}
writeFileSync(join(icons, 'icon.ico'), ico([16, 24, 32, 48, 64, 128, 256]));

/** macOS .icns with PNG frames (ic07 128, ic08 256, ic09 512, ic10 1024). */
function icns(frames) {
  const chunks = frames.map(([type, size]) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(8 + tile[size].length, 4);
    return Buffer.concat([head, tile[size]]);
  });
  const total = 8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(total, 4);
  return Buffer.concat([head, ...chunks]);
}
writeFileSync(join(icons, 'icon.icns'), icns([['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024]]));

// The /rinse page: favicons from the compact mark on transparent, and the lockups the hero and the site use.
for (const size of [16, 32, 48]) writeFileSync(join(publicBrand, `rinse-favicon-${size}.png`), await png('rinse-mark-compact.svg', size));
writeFileSync(join(publicBrand, 'rinse-apple-touch-icon.png'), await png("rinse-app-icon.svg", 180));
for (const file of ['rinse-mark-compact.svg', 'rinse-logo-horizontal.svg', 'rinse-logo-horizontal-dark.svg']) copyFileSync(join(brand, file), join(publicBrand, file));

// Legibility sheet: the tile icon and the bare compact mark at 24/32/48 px, shown at true size and enlarged 4x.
const cells = [];
for (const [file, label] of [['rinse-app-icon.svg', 'App icon'], ['rinse-mark-compact.svg', 'Compact mark']]) {
  for (const bg of file === 'rinse-app-icon.svg' ? ['#ffffff', '#081127'] : ['#ffffff']) {
    const row = [24, 32, 48]
      .map((size) => `<img src="${dataUri(file)}" style="width:${size}px;height:${size}px;margin:8px;image-rendering:auto">`)
      .join('');
    const big = [24, 32, 48]
      .map((size) => `<img src="${dataUri(file)}" style="width:${size * 4}px;height:${size * 4}px;margin:8px">`)
      .join('');
    cells.push(`<div style="background:${bg};color:${bg === '#fff' || bg === '#ffffff' ? '#081127' : '#fff'};font:13px Manrope,sans-serif;padding:12px;margin:6px"><div>${label} · 24 / 32 / 48 px</div><div style="display:flex;align-items:center">${row}</div><div style="display:flex;align-items:flex-end">${big}</div></div>`);
  }
}
await page.setViewportSize({ width: 1300, height: 700 });
await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:1fr 1fr">${cells.join('')}</body>`);
await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
await page.screenshot({ path: join(sheetDir, 'app-icon-24-32-48.png'), fullPage: true });

await browser.close();
