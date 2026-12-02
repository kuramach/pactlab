import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Dark mode on the marketing site (T-213h2, review item 28; docs/ui-patterns.md, **Dark mode**): the site follows the
 * device's setting, so pages draw through the tokens that change with it. Navy is a fill (the dark bands, buttons) and
 * the colour of text on an indigo fill; text, borders and lines elsewhere are `foreground`. A white surface is
 * `bg-card`. Components carry no colours of their own beyond white on a fill that stays dark.
 */
const SITE = join(__dirname, '..');
const SCANNED = ['app', 'components', 'views', 'lib'];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === '.next' ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const sources = SCANNED.flatMap((dir) => files(join(SITE, dir))).map((path) => ({ file: relative(SITE, path), text: readFileSync(path, 'utf8') }));

/** Every string (between quotes or backticks, on one line) in the site's code, with its file. */
const strings = sources.flatMap(({ file, text }) => [...text.matchAll(/(['"`])((?:(?!\1)[^\n])*)\1/g)].map((match) => ({ file, text: match[2] ?? '' })));

describe('dark mode: the site draws through the tokens', () => {
  it('navy is ink only on an indigo fill', () => {
    const misused = strings.filter(({ text }) => /\b(text|border|divide|stroke|fill|ring|accent|outline|decoration)-navy\b(?!-)/.test(text) && !/\bbg-indigo\b/.test(text));
    expect(misused.map(({ file, text }) => `${file}: ${text}`)).toEqual([]);
  });

  it('a white surface is a card', () => {
    const white = strings.filter(({ text }) => /\bbg-white(?![\w/-])|\bbg-white\/9\d\b/.test(text) && !/<img|rounded-full bg-white\/95 p-4/.test(text));
    expect(white.map(({ file, text }) => `${file}: ${text}`)).toEqual([]);
  });

  it('components carry no colours of their own beyond white', () => {
    const hex = sources.flatMap(({ file, text }) => [...text.matchAll(/['"`](#[0-9a-fA-F]{3,8})['"`]/g)].map((match) => `${file}: ${match[1]}`)).filter((found) => !/#fff(fff)?$/i.test(found));
    expect(hex).toEqual([]);
  });

  it('the light wordmark replaces the dark one when the device is dark', () => {
    const lockup = sources.find(({ file }) => file === join('components', 'lockup.tsx'))?.text ?? '';
    expect(lockup).toMatch(/media="\(prefers-color-scheme: dark\)" srcSet="\/brand\/pactlab-logo-light\.svg"/);
  });
});

describe('the dark tokens', () => {
  const css = readFileSync(join(SITE, 'app', 'globals.css'), 'utf8');
  const dark = /@media \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/.exec(css)?.[1] ?? '';

  it('follow the device and swap text, surfaces and the light sections', () => {
    for (const token of ['--color-foreground', '--color-card', '--color-mist', '--color-cloud', '--color-slate-text', '--color-indigo-ink']) expect(dark).toContain(`${token}:`);
    expect(dark).toContain('color-scheme: dark');
  });

  it('keep the fills that carry fixed text colours', () => {
    expect(dark).not.toMatch(/--color-(navy|indigo|indigo-deep|indigo-soft):/);
  });
});
