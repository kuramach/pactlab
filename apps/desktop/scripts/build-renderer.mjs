// T-178b, T-178e: bundle the Rinse window (React) into dist/, which the shell serves (`build.frontendDist`).
// The window's entry, src/ui/main.tsx, mounts the Rinse screens on the engine sidecar; its styles are
// Tailwind with the Pactlab tokens (src/ui/styles.css). Manrope (OFL) is bundled into dist/fonts, so the window never
// falls back to a serif on a machine without it (T-213b item 18).
import { copyFileSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/postcss';
import { build } from 'esbuild';
import postcss from 'postcss';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });

// Manrope, from @fontsource/manrope (SIL Open Font License 1.1): the weights the window uses, Latin and Latin Extended.
const MANROPE_WEIGHTS = [400, 500, 600, 700, 800];
const manrope = join(dirname(createRequire(import.meta.url).resolve('@fontsource/manrope/package.json')), 'files');
mkdirSync(join(dist, 'fonts'), { recursive: true });
const faces = MANROPE_WEIGHTS.flatMap((weight) =>
  ['latin', 'latin-ext'].map((subset) => {
    const file = `manrope-${subset}-${weight}-normal.woff2`;
    copyFileSync(join(manrope, file), join(dist, 'fonts', file));
    const range = subset === 'latin' ? 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' : 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF';
    return `@font-face{font-family:Manrope;font-style:normal;font-display:swap;font-weight:${weight};src:url(./fonts/${file}) format('woff2');unicode-range:${range}}`;
  }),
);
copyFileSync(join(manrope, '..', 'LICENSE'), join(dist, 'fonts', 'Manrope-OFL.txt'));
await build({ entryPoints: [join(root, 'src/ui/main.tsx')], outfile: join(dist, 'main.js'), bundle: true, platform: 'browser', format: 'esm', jsx: 'automatic', minify: true, legalComments: 'external', define: { 'process.env.NODE_ENV': '"production"' } });
const source = join(root, 'src/ui/styles.css');
const css = await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source, to: join(dist, 'styles.css') });
copyFileSync(join(root, 'src-tauri/icons/32x32.png'), join(dist, 'icon.png'));
writeFileSync(join(dist, 'styles.css'), `${faces.join('\n')}\n${css.css}`);
writeFileSync(
  join(dist, 'index.html'),
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Pactlab Rinse</title><link rel="icon" type="image/png" href="./icon.png"><link rel="stylesheet" href="./styles.css"></head><body><div id="root"></div><script type="module" src="./main.js"></script></body></html>\n',
);
process.stdout.write('window built into dist/\n');
