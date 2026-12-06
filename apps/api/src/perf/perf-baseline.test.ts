import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PerfBaseline } from '@pactlab/db/perf';

const baseline = JSON.parse(readFileSync(new URL('./perf-baseline.json', import.meta.url), 'utf8')) as PerfBaseline;

describe('the large-data benchmark baseline (T-204c)', () => {
  it('names a follow-up for every known breach', () => {
    for (const [id, entry] of Object.entries(baseline.breaches)) expect(entry.followUp, id).toMatch(/^T-\d+[a-z]?$/);
  });

  it('marks only whole-set reads as calculation inputs, each with its reason', () => {
    for (const [id, entry] of Object.entries(baseline.breaches)) {
      if (entry.calculationInput === undefined) continue;
      expect(id, 'only a statement returning more rows than a page can be a calculation input').toMatch(/^ROWS_RETURNED:/);
      expect(entry.calculationInput.length, `${id}: say why the calculation needs every row`).toBeGreaterThan(30);
    }
  });
});
