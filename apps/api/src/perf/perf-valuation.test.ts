import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PERF_VALUATION_RUNS } from '@pactlab/db/perf';
import { describe, expect, it } from 'vitest';
import { perfValuationRuns } from './perf-valuation';

const FILE = fileURLToPath(new URL('../../../../packages/db/src/perf/perf-valuation-runs.ts', import.meta.url));

/** The seed's valuation runs (`packages/db`, which cannot depend on the engine), written from the engine. */
function render(): string {
  const runs = perfValuationRuns();
  return [
    '// Generated from apps/api/src/perf/perf-valuation.ts (T-204c): the inputs of each seeded valuation scenario and the',
    "// valuation engine's result, one scenario per line. Do not edit by hand: rewrite it with",
    '//   PERF_WRITE_VALUATION_RUNS=1 pnpm --filter @pactlab/api exec vitest run src/perf/perf-valuation.test.ts',
    '// apps/api/src/perf/perf-valuation.test.ts fails while it differs from the engine.',
    'export const PERF_VALUATION_RUNS: readonly { readonly inputs: unknown; readonly result: unknown }[] = [',
    ...runs.map((run) => `  ${JSON.stringify(run)},`),
    '];',
    '',
  ].join('\n');
}

describe('the benchmark seed\'s valuation runs (T-204c)', () => {
  it('stores the valuation engine\'s result for every seeded scenario', () => {
    if (process.env['PERF_WRITE_VALUATION_RUNS'] === '1') writeFileSync(FILE, render());
    expect(readFileSync(FILE, 'utf8')).toBe(render());
    expect(PERF_VALUATION_RUNS).toEqual(JSON.parse(JSON.stringify(perfValuationRuns())));
  });

  it('alternates the ARR multiple and the DCF, each with a sensitivity grid', () => {
    const methods = perfValuationRuns().map((run) => run.inputs.assumptions.method);
    expect(new Set(methods)).toEqual(new Set(['ARR_MULTIPLE', 'DCF']));
    for (const run of perfValuationRuns()) expect(run.result.sensitivity).not.toBeNull();
  });
});
