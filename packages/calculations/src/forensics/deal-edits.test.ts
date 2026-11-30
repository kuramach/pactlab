import { describe, expect, it } from 'vitest';
import { DEAL_EDIT_THRESHOLDS, dealEditChecks, type CrmDealHistoryEntry, type CrmDealRecord } from './deal-edits';
import { DEAL_EDITS_VERSION } from './types';

const deal = (n: number, fields: Partial<CrmDealRecord> = {}): CrmDealRecord => ({ evidenceId: `d${n}`, recordId: String(n), won: true, stage: 'won-stage', closeDate: '2025-03-10', amount: '1000', createdAt: '2025-02-01T10:00:00Z', ...fields });
let seq = 0;
const h = (recordId: number, property: CrmDealHistoryEntry['property'], value: string, changedAt: string): CrmDealHistoryEntry => ({ evidenceId: `h${(seq += 1)}`, recordId: String(recordId), property, value, changedAt });
/** A deal won on its close date, with its amount and close date set then. */
const honest = (n: number) => [h(n, 'dealstage', 'won-stage', '2025-03-10T12:00:00Z'), h(n, 'amount', '1000', '2025-03-10T12:00:00Z'), h(n, 'closedate', '2025-03-10', '2025-03-10T12:00:00Z')];
const run = (deals: CrmDealRecord[], history: CrmDealHistoryEntry[] | null) => dealEditChecks({ system: 'HubSpot', deals, history });
const byKey = (results: ReturnType<typeof run>) => new Map(results.map((r) => [r.key, r]));

describe('deal edits over a CRM history', () => {
  const ids = [1, 2, 3, 4, 5];

  it('passes honest pipelines, with its version and thresholds stated', () => {
    const results = run(ids.map((n) => deal(n)), ids.flatMap(honest));
    expect(results.map((r) => [r.key, r.outcome])).toEqual([
      ['deal-edits:backdated-close', 'PASS'],
      ['deal-edits:amount-raised', 'PASS'],
      ['deal-edits:bulk-entry', 'PASS'],
    ]);
    for (const r of results) expect(r).toMatchObject({ check: 'EDIT_ACTIVITY', version: DEAL_EDITS_VERSION, direction: 0, period: null });
    expect(results[0]?.thresholds).toEqual({ BACKDATE_GRACE_DAYS: '30', BACKDATE_MIN_DEALS: '3' });
  });

  it('flags close dates moved earlier long after the new date, not a few days late', () => {
    const history = ids.flatMap((n) => [
      ...honest(n),
      // Moved back a year, in September 2026; deal 4 only by a week, deal 5 later rather than earlier.
      h(n, 'closedate', n === 4 ? '2025-03-03' : n === 5 ? '2025-04-10' : '2024-03-10', n === 4 ? '2025-03-11T09:00:00Z' : '2026-09-16T10:00:00Z'),
    ]);
    const result = byKey(run(ids.map((n) => deal(n)), history)).get('deal-edits:backdated-close');
    expect(result).toMatchObject({ outcome: 'FLAG', direction: 0, figures: { backdatedDeals: '3', wonDeals: '5' } });
    expect(result?.evidenceIds).toEqual(expect.arrayContaining(['d1', 'd2', 'd3']));
    expect(result?.evidenceIds).not.toContain('d4');
  });

  it('flags amounts raised after the win beyond the share and the grace days', () => {
    const history = ids.flatMap((n) => [
      ...honest(n),
      // 1-3: raised 40% two months on; 4: raised the day after the win; 5: raised 2%.
      h(n, 'amount', n === 5 ? '1020' : '1400', n === 4 ? '2025-03-11T12:00:00Z' : '2025-05-10T12:00:00Z'),
    ]);
    const result = byKey(run(ids.map((n) => deal(n, { amount: n === 5 ? '1020' : '1400' })), history)).get('deal-edits:amount-raised');
    expect(result).toMatchObject({ outcome: 'FLAG', figures: { raisedDeals: '3', amountRaised: '1200', winTimeUnknown: '0' } });
  });

  it('leaves a deal with no recorded move into its won stage out, and says so', () => {
    const history = [h(1, 'amount', '100', '2025-01-01T00:00:00Z'), h(1, 'amount', '900', '2025-06-01T00:00:00Z')];
    const result = byKey(run([deal(1)], history)).get('deal-edits:amount-raised');
    expect(result).toMatchObject({ outcome: 'PASS', figures: { winTimeUnknown: '1' } });
    expect(result?.detail).toContain('1 won deal without a recorded move into the won stage left out');
  });

  it('flags won deals entered in one window long after they closed', () => {
    const late = Array.from({ length: DEAL_EDIT_THRESHOLDS.BULK_MIN_DEALS }, (_, i) => deal(10 + i, { closeDate: '2024-06-10', amount: '24000.00', createdAt: `2026-09-${String(16 + i).padStart(2, '0')}T10:00:00Z` }));
    const result = byKey(run([...ids.map((n) => deal(n)), ...late], ids.flatMap(honest))).get('deal-edits:bulk-entry');
    expect(result).toMatchObject({ outcome: 'FLAG', figures: { bulkDeals: '5', lateDeals: '5', bulkAmount: '120000', windowFrom: '2026-09-16', windowTo: '2026-09-20' } });
    // Four are under the count it flags at.
    expect(byKey(run(late.slice(0, 4), [])).get('deal-edits:bulk-entry')?.outcome).toBe('PASS');
  });

  it('ignores deals that are not won', () => {
    const history = ids.flatMap((n) => [...honest(n), h(n, 'closedate', '2023-01-01', '2026-09-16T10:00:00Z')]);
    const results = run([...ids.map((n) => deal(n, { won: false })), deal(9)], [...history, ...honest(9)]);
    expect(results.map((r) => r.outcome)).toEqual(['PASS', 'PASS', 'PASS']);
    expect(run(ids.map((n) => deal(n, { won: false })), history).map((r) => [r.outcome, r.title])).toEqual(Array.from({ length: 3 }, () => ['NOT_AVAILABLE', 'No won deals in HubSpot to check']));
  });

  it('is NOT_AVAILABLE, never a pass, where no history or creation time is read', () => {
    const results = byKey(run([deal(1, { createdAt: null })], null));
    expect(results.get('deal-edits:backdated-close')?.outcome).toBe('NOT_AVAILABLE');
    expect(results.get('deal-edits:amount-raised')?.outcome).toBe('NOT_AVAILABLE');
    expect(results.get('deal-edits:bulk-entry')?.outcome).toBe('NOT_AVAILABLE');
  });
});
