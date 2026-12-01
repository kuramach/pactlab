import { describe, expect, it } from 'vitest';
import { comparePerfBaseline, nextPerfBaseline, type Breach, type PerfBaseline } from './perf-report';

const rows = (fingerprint: string, returned: number): Breach => ({
  id: `ROWS_RETURNED:${fingerprint}`,
  kind: 'ROWS_RETURNED',
  detail: `returned ${returned} rows to the application (budget 101)`,
  callSite: 'apps/api/src/metrics/metrics.inputs.ts:45',
});

describe('the large-data baseline (T-204c)', () => {
  it('keeps a calculation input and its reason when the baseline is rewritten', () => {
    const previous: PerfBaseline = {
      breaches: {
        'ROWS_RETURNED:aa': { followUp: 'T-204c', detail: 'old', calculationInput: 'the metrics engine reads every invoice line, capped at 20,000' },
      },
    };
    const next = nextPerfBaseline([rows('aa', 20_001), rows('bb', 500)], previous, 'T-204e');
    expect(next.breaches['ROWS_RETURNED:aa']).toEqual({
      followUp: 'T-204c',
      detail: 'returned 20001 rows to the application (budget 101) (apps/api/src/metrics/metrics.inputs.ts)',
      calculationInput: 'the metrics engine reads every invoice line, capped at 20,000',
    });
    expect(next.breaches['ROWS_RETURNED:bb']).toEqual({ followUp: 'T-204e', detail: 'returned 500 rows to the application (budget 101) (apps/api/src/metrics/metrics.inputs.ts)' });
  });

  it('never carries a calculation input onto another kind of breach', () => {
    const slow: Breach = { id: 'STATEMENT_P95:aa', kind: 'STATEMENT_P95', detail: 'p95 600 ms' };
    const next = nextPerfBaseline([slow], { breaches: { 'STATEMENT_P95:aa': { followUp: 'T-204c', detail: 'x', calculationInput: 'no' } } }, 'T-204e');
    expect(next.breaches['STATEMENT_P95:aa']).toEqual({ followUp: 'T-204c', detail: 'p95 600 ms' });
  });

  it('counts a calculation input as known, so it neither fails the run nor reads as fixed', () => {
    const baseline: PerfBaseline = { breaches: { 'ROWS_RETURNED:aa': { followUp: 'T-204c', detail: 'x', calculationInput: 'why' } } };
    expect(comparePerfBaseline([rows('aa', 20_001)], baseline)).toEqual({ added: [], removed: [] });
  });
});
