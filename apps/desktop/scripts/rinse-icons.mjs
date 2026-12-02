/**
 * Rinse identity rasters (T-211): from the SVGs in docs/brand/ (apps/desktop/scripts/rinse-brand.py) to the
 * Tauri icon set (src-tauri/icons: PNGs, .icns, .ico — each on a white tile, as an app icon wants), the
 * favicon set and the SVG copies for the pactlab.ai/rinse page, and the 24/32/48 px legibility sheet.
 * sharp comes in through Next (apps/site), so nothing new is installed:  node apps/desktop/scripts/rinse-icons.mjs
 */
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const brand = join(root, 'docs/brand');
const site = join(root, 'apps/site/public/brand');
const icons = join(root, 'apps/desktop/src-tauri/icons');
const sheetDir = join(root, 'docs/screenshots/T-211');
const sharp = createRequire(createRequire(join(root, 'apps/site/x.js')).resolve('next/package.json'))('sharp');
mkdirSync(icons, { recursive: true });
mkdirSync(sheetDir, { recursive: true });

const appIcon = readFileSync(join(brand, 'rinse-app-icon.svg'));
const glyph = (size) => sharp(appIcon, { density: Math.max(72, (size / 120) * 72 * 4) }).resize(size, size).png().toBuffer();

/** The app icon on a white rounded tile (the OS shows it as given; the glyph alone has no ground). */
async function tile(size) {
  const pad = Math.round(size * 0.06);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * 0.22}" fill="#fff"/></svg>`);
  const base = await sharp(mask).png().toBuffer();
  return sharp(base).composite([{ input: await glyph(size - pad * 2), top: pad, left: pad }]).png().toBuffer();
}

const write = (name, data) => writeFileSync(join(icons, name), data);
write('32x32.png', await tile(32));
write('128x128.png', await tile(128));
write('128x128@2x.png', await tile(256));
write('icon.png', await tile(512));

// .ico: PNG-compressed entries (Windows Vista and later).
const icoSizes = [16, 24, 32, 48, 64, 256];
const icoPngs = await Promise.all(icoSizes.map(tile));
const head = Buffer.alloc(6 + 16 * icoSizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(icoSizes.length, 4);
let offset = head.length;
icoSizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  head.writeUInt8(size === 256 ? 0 : size, at);
  head.writeUInt8(size === 256 ? 0 : size, at + 1);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(icoPngs[i].length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += icoPngs[i].length;
});
write('icon.ico', Buffer.concat([head, ...icoPngs]));

// .icns: PNG entries (ic07 128, ic08 256, ic09 512, ic10 1024).
const icnsEntries = await Promise.all(
  [['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024]].map(async ([type, size]) => {
    const png = await tile(size);
    const entry = Buffer.alloc(8);
    entry.write(type, 0, 'ascii');
    entry.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([entry, png]);
  }),
);
const icnsHead = Buffer.alloc(8);
icnsHead.write('icns', 0, 'ascii');
icnsHead.writeUInt32BE(8 + icnsEntries.reduce((n, e) => n + e.length, 0), 4);
write('icon.icns', Buffer.concat([icnsHead, ...icnsEntries]));

// The /rinse page: the SVGs as served, the favicon sizes, the touch icon.
for (const name of ['rinse-mark', 'rinse-lockup-horizontal', 'rinse-lockup-stacked', 'rinse-app-icon']) copyFileSync(join(brand, `${name}.svg`), join(site, `${name}.svg`));
for (const size of [16, 32, 48]) writeFileSync(join(site, `rinse-favicon-${size}.png`), await glyph(size));
writeFileSync(join(site, 'rinse-apple-touch-icon.png'), await tile(180));

// Legibility sheet: the glyph and the tiled app icon at 24 / 32 / 48 px, each at real size and magnified 5x (nearest-neighbour).
const cells = [];
for (const [i, render] of [glyph, tile].entries()) {
  for (const [j, size] of [24, 32, 48].entries()) {
    const real = await render(size);
    const big = await sharp(real).resize(size * 5, size * 5, { kernel: 'nearest' }).png().toBuffer();
    const x = 20 + j * 330;
    cells.push({ input: big, left: x, top: 20 + i * 270 }, { input: real, left: x + size * 5 + 16, top: 20 + i * 270 });
  }
}
await sharp({ create: { width: 1000, height: 540, channels: 4, background: '#fff' } })
  .composite(cells)
  .png()
  .toFile(join(sheetDir, 'app-icon-24-32-48.png'));
