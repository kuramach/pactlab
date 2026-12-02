import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import baseline from './shared-patterns-baseline.json';

/**
 * The shared table, notice, chips, empty state and type scale (T-213f, review items 20–23; docs/ui-patterns.md).
 * The operator console is built on them entirely. Other screens move over slice by slice (T-213f2): a file in the
 * baseline may still draw its own table or amber box, the list may only shrink, and no new file may join it.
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
  it('the operator console draws no table, amber box or chip of its own', () => {
    const own = sources.filter((source) => source.path.startsWith('app/admin/') && (OWN_TABLE.test(source.text) || OWN_NOTICE.test(source.text) || OWN_CHIP.test(source.text)));
    expect(own.map((source) => source.path), 'Use DataTable, Notice and SectionChips (@pactlab/ui)').toEqual([]);
  });

  it('no new screen draws its own table; the list of screens still to move only shrinks', () => {
    const own = sources.filter((source) => OWN_TABLE.test(source.text)).map((source) => source.path).sort();
    expect(own.filter((path) => !baseline.tables.includes(path)), 'Build it from DataTable (@pactlab/ui)').toEqual([]);
    expect(baseline.tables.filter((path) => !own.includes(path)), 'Moved to DataTable: take it off shared-patterns-baseline.json').toEqual([]);
  });

  it('no new screen draws its own amber box; the list only shrinks', () => {
    const own = sources.filter((source) => OWN_NOTICE.test(source.text)).map((source) => source.path).sort();
    expect(own.filter((path) => !baseline.notices.includes(path)), 'Use Notice (@pactlab/ui)').toEqual([]);
    expect(baseline.notices.filter((path) => !own.includes(path)), 'Moved to Notice: take it off shared-patterns-baseline.json').toEqual([]);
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
