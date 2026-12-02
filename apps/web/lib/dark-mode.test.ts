import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { darkOption } from '../app/(app)/_lib/charts';

/**
 * Dark mode (T-213h, review item 28; docs/ui-patterns.md): screens draw through the tokens, so they change with the
 * theme. Navy is a fill (the sidebar, the pact header) and the colour of text on an indigo fill; text, borders and
 * lines elsewhere are `foreground`, which is navy in light and pale in dark. A white surface is `bg-card`; only a
 * document's own page (the PDF view, the signing frame) stays white.
 */
const ROOT = join(__dirname, '..', '..', '..');
const SCANNED = ['apps/web/app', 'apps/web/lib', 'packages/ui/src', 'apps/desktop/src/ui'];
const WHITE_PAGES = new Set(['apps/web/app/(app)/deals/[dealId]/documents/pdf-page-view.tsx', 'apps/web/app/(app)/deals/[dealId]/sign/[envelopeId]/page.tsx']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === '.next' ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Every class string (between quotes or backticks) in a file, with its path. */
function classStrings(): { file: string; text: string }[] {
  return SCANNED.flatMap((dir) => files(join(ROOT, dir))).flatMap((path) => {
    const file = relative(ROOT, path);
    return [...readFileSync(path, 'utf8').matchAll(/(['"`])((?:(?!\1)[^\n])*)\1/g)].map((match) => ({ file, text: match[2] ?? '' }));
  });
}

describe('dark mode: screens draw through the tokens', () => {
  const strings = classStrings();

  it('navy is ink only on an indigo fill or the navy header', () => {
    const misused = strings.filter(({ text }) => /\b(text|border|stroke|fill|ring|accent)-navy\b(?!-)/.test(text) && !/\bbg-indigo\b|border-2 border-navy/.test(text));
    expect(misused.map(({ file, text }) => `${file}: ${text}`)).toEqual([]);
  });

  it('a white surface is a card, except a document’s own page', () => {
    const white = strings.filter(({ file, text }) => /\bbg-white(?![\w/-])/.test(text) && !WHITE_PAGES.has(file));
    expect(white.map(({ file, text }) => `${file}: ${text}`)).toEqual([]);
  });
});

describe('charts in dark mode', () => {
  it('swap ink, hairlines and white borders for their dark tokens, alpha suffixes included', () => {
    const option = {
      textStyle: { color: '#4b5568' },
      series: [{ itemStyle: { color: '#081127', borderColor: '#fff' }, areaStyle: { color: '#08112755' }, formatter: (v: number) => String(v) }],
      color: ['#6978ff', '#14b8a6'],
    };
    const dark = darkOption(option);
    expect(dark.textStyle.color).toBe('#a5adc7');
    expect(dark.series[0]?.itemStyle).toEqual({ color: '#c7cce0', borderColor: '#0e1733' });
    expect(dark.series[0]?.areaStyle.color).toBe('#c7cce055');
    expect(dark.series[0]?.formatter).toBe(option.series[0]?.formatter);
    expect(dark.color).toEqual(['#6978ff', '#14b8a6']);
    expect(option.textStyle.color).toBe('#4b5568');
  });
});
