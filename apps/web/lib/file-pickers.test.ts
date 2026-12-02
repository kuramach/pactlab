import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === '.next' ? [] : files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

describe('file pickers (T-213b item 10)', () => {
  it('every file picker is the shared FileDrop, never the browser’s bare "Choose File" input', () => {
    const root = join(__dirname, '..');
    const offenders = files(join(root, 'app'))
      .filter((file) => /type=["{']+file["}']+/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(root, file));
    expect(offenders, 'Use FileDrop (@pactlab/ui) for file pickers; see docs/ui-patterns.md').toEqual([]);
  });
});
