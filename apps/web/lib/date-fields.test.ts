import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Typed dates go through `DateField` (`@pactlab/ui`, T-213e2, review item C-5): the native picker, with the chosen day
 * read back in the reader's language. A bare `type="date"` or `datetime-local` input shows only the browser's own
 * pattern, and a label that spells out `YYYY-MM-DD` asks the reader to type a pattern that is not theirs.
 */
const ROOT = join(__dirname, '..');
const SOURCES = ['app', 'lib'];
const BARE = /<input\b[^>]*\btype=["'{]+(?:date|datetime-local)["'}]/;
const PATTERN = /\b(?:YYYY-MM-DD|JJJJ-MM-TT|AAAA-MM-JJ)\b/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('typed dates', () => {
  const all = SOURCES.flatMap((dir) => files(join(ROOT, dir)));

  it('no screen types a date in a bare native field', () => {
    const offenders = all.filter((path) => path.endsWith('.tsx') && BARE.test(readFileSync(path, 'utf8'))).map((path) => relative(ROOT, path));
    expect(offenders).toEqual([]);
  });

  it('no catalog asks the reader to type a date pattern', () => {
    const catalogs = files(join(ROOT, 'messages'));
    const offenders = catalogs.filter((path) => PATTERN.test(readFileSync(path, 'utf8'))).map((path) => relative(ROOT, path));
    expect(offenders).toEqual([]);
  });
});
