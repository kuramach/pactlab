import { describe, expect, it } from 'vitest';
import type { ScenarioView } from '../../../valuation/_lib/view';
import { landings } from './landings';

const money = (amount: string) => ({ amount, currency: 'USD' });
const scenario = (id: string, name: string, lines: { findingId: string | null; amount: string }[] | null) =>
  ({
    scenario: { id, name },
    latestRun: lines ? { result: { bridge: { lines: lines.map((line) => ({ kind: 'RISK_ADJUSTMENT', label: 'x', adjustmentType: null, ...line, amount: money(line.amount) })) } } } : null,
  }) as unknown as ScenarioView;

describe('where a finding lands (T-213g, item 26)', () => {
  it('names each scenario whose latest bridge carries the finding, with its own lines only', () => {
    const found = landings([scenario('s1', 'Base', [{ findingId: 'f1', amount: '-1200000' }, { findingId: 'f2', amount: '-5' }]), scenario('s2', 'Downside', [{ findingId: 'f2', amount: '-9' }]), scenario('s3', 'Not run', null)], 'f1');
    expect(found).toEqual([{ scenarioId: 's1', scenarioName: 'Base', lines: [expect.objectContaining({ findingId: 'f1', amount: money('-1200000') })] }]);
  });

  it('is empty when no run carries it', () => {
    expect(landings([scenario('s1', 'Base', [])], 'f1')).toEqual([]);
  });
});
