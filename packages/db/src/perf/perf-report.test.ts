import { describe, expect, it } from 'vitest';
import { comparePerfBaseline, nextPerfBaseline, type Breach, type PerfBaseline } from './perf-report';

const breach = (id: string, detail = 'returned 5000 rows to the application (budget 101)'): Breach => ({
  id,
  kind: 'ROWS_RETURNED',
  detail,
  callSite: 'apps/api/src/phases/phases.service.ts:172',
});

describe('the large-data baseline (T-204, T-204c)', () => {
  it('keeps an entry\'s follow-up and its calculation-input reason when the baseline is rewritten', () => {
    const previous: PerfBaseline = {
      breaches: { 'ROWS_RETURNED:a': { followUp: 'T-204c', detail: 'old', calculationInput: 'the claims register is computed from every claim' } },
    };
    const next = nextPerfBaseline([breach('ROWS_RETURNED:a'), breach('ROWS_RETURNED:b')], previous, 'T-999');
    expect(next.breaches['ROWS_RETURNED:a']).toEqual({
      followUp: 'T-204c',
      detail: 'returned 5000 rows to the application (budget 101) (apps/api/src/phases/phases.service.ts)',
      calculationInput: 'the claims register is computed from every claim',
    });
    expect(next.breaches['ROWS_RETURNED:b']).toEqual({ followUp: 'T-999', detail: expect.any(String) });
  });

  it('fails on a breach the baseline does not hold and on an entry no longer breached', () => {
    const baseline: PerfBaseline = { breaches: { 'ROWS_RETURNED:a': { followUp: 'T-204c', detail: '' }, 'ROWS_RETURNED:gone': { followUp: 'T-204c', detail: '' } } };
    const { added, removed } = comparePerfBaseline([breach('ROWS_RETURNED:a'), breach('ROWS_RETURNED:new')], baseline);
    expect(added.map((entry) => entry.id)).toEqual(['ROWS_RETURNED:new']);
    expect(removed).toEqual(['ROWS_RETURNED:gone']);
  });
});
