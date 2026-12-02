import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The shared table, notice, chips, empty state and type scale (T-213f, review items 20–23; docs/ui-patterns.md).
 * Every screen is built on them (T-213f2 moved the last ones): no screen draws a table or amber box of its own.
 */
const ROOT = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === '.next' ? [] : files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

const OWN_TABLE = /<table\b/;
const OWN_NOTICE = /border-amber-\d+ bg-amber-50|bg-amber-50[^"'`]*border-amber-\d+/;
const OWN_CHIP = /aria-current=\{[^}]*'page'[^}]*\}[^>]*className=\{?[`"'][^`"']*rounded-full border/;
const BELOW_SCALE = /text-\[\d+(?:\.\d+)?(?:px|rem)\]/;

const sources = files(join(ROOT, 'app')).map((file) => ({ path: relative(ROOT, file), text: readFileSync(file, 'utf8') }));

describe('shared table, notice, chips and type scale', () => {
  it('no screen draws its own table', () => {
    expect(sources.filter((source) => OWN_TABLE.test(source.text)).map((source) => source.path), 'Build it from DataTable (@pactlab/ui)').toEqual([]);
  });

  it('no screen draws its own amber box', () => {
    expect(sources.filter((source) => OWN_NOTICE.test(source.text)).map((source) => source.path), 'Use Notice (@pactlab/ui)').toEqual([]);
  });

  it('section chips are only ever the shared SectionChips', () => {
    expect(sources.filter((source) => OWN_CHIP.test(source.text)).map((source) => source.path)).toEqual([]);
  });

  it('nothing on screen is set below the type scale', () => {
    expect(sources.filter((source) => BELOW_SCALE.test(source.text)).map((source) => source.path), 'Use text-label, the smallest step').toEqual([]);
  });

  it('empty states draw the flask: no icon tile is passed to EmptyState', () => {
    expect(sources.filter((source) => /<EmptyState\b[^>]*\bicon=/.test(source.text)).map((source) => source.path)).toEqual([]);
  });

  it('the pact, its sections, findings and documents show a skeleton while they load', () => {
    for (const path of ['app/(app)/deals/loading.tsx', 'app/(app)/deals/[dealId]/loading.tsx', 'app/(app)/deals/[dealId]/findings/loading.tsx', 'app/(app)/deals/[dealId]/documents/loading.tsx']) {
      expect(existsSync(join(ROOT, path)), path).toBe(true);
      expect(readFileSync(join(ROOT, path), 'utf8')).toContain('<PageSkeleton');
    }
  });
});
