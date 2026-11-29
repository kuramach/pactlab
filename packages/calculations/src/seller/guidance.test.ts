import { describe, expect, it } from 'vitest';
import { runValuation } from '../valuation/engine';
import type { ValuationInputs } from '../valuation/types';
import { moveBridge, priceGuidance, sellFastMoves, type GuidanceRunInput, type PriceGuidance } from './guidance';

const inputs = (capRate: string, adjustments: ValuationInputs['adjustments'] = []): ValuationInputs => ({
  currency: 'USD',
  transactionType: 'PRIVATE_ACQUIRER',
  assumptions: { method: 'NOI_CAP_RATE', noi: '1100000', capRate },
  bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' },
  stockConsiderationShare: '0',
  adjustments,
  lbo: null,
  accretionDilution: null,
  sensitivity: null,
});
const run = (runId: string, name: string, value: ValuationInputs): GuidanceRunInput => ({ scenarioId: `s-${runId}`, scenarioName: name, scenarioCase: null, runId, ranAt: '2026-11-28T00:00:00.000Z', inputs: value, result: runValuation(value) });
const DRAG = '0190f000-0000-7000-8000-000000000001';
const evidence = [{ key: 'metric:t12_noi', label: 'T-12 NOI', value: '1100000.00', sources: [{ kind: 'METRIC' as const, label: 'T-12 NOI: 12 rows', documentId: null, pageNumber: null, evidenceItemIds: ['e1'] }] }];
const findingSources = [{ kind: 'DOCUMENT_PAGE' as const, label: 'inspection.pdf, page 2', documentId: 'd1', pageNumber: 2, evidenceItemIds: [] }];

function guidance(): PriceGuidance {
  const outcome = priceGuidance({
    currency: 'USD',
    runs: [run('r1', 'Base', inputs('0.055')), run('r2', 'Downside', inputs('0.06', [{ findingId: DRAG, findingVersion: 1, type: 'PRICE_REDUCTION', currency: 'USD', low: '100000', high: '200000', point: 'MID', basis: 'Deferred maintenance' }]))],
    evidence,
    pushback: [
      { findingId: DRAG, title: 'Deferred maintenance above the capital plan', domain: 'PROPERTY', pricedRisk: { type: 'PRICE_REDUCTION', currency: 'USD', low: '100000', high: '200000' }, sources: findingSources },
      { findingId: 'f2', title: 'Delinquency concentrated in one building', domain: 'FINANCIAL', pricedRisk: { type: 'ESCROW', currency: 'USD', low: '50000', high: '90000' }, sources: findingSources },
      { findingId: 'f3', title: 'Unpriced worry', domain: 'LEGAL', pricedRisk: null, sources: [] },
    ],
    strengths: [{ kind: 'FINDING', id: 'f9', title: 'Loss-to-lease upside', domain: 'FINANCIAL', sources: findingSources }],
  });
  if ('unavailable' in outcome) throw new Error('expected guidance');
  return outcome;
}

describe('seller price guidance (seller-guidance-1)', () => {
  it('asks from the highest equity value before pushback, floors at the lowest price after it', () => {
    const g = guidance();
    expect(g.top).toMatchObject({ value: '20000000.00', support: 'CLAIM' });
    // Downside: 1,100,000 / 0.06 = 18,333,333.33, less the mid of 100k–200k.
    expect(g.floor.value).toBe('18183333.33');
    expect(g.midpoint.value).toBe('19091666.66') // 19,091,666.665, half-even;
    expect(g.topRunId).toBe('r1');
    expect(g.derivedFrom.map((entry) => entry.runId)).toEqual(['r1', 'r2']);
  });
  it('traces every input: the NOI to the imported T-12, the cap rate as a claim, the finding to its pages', () => {
    const g = guidance();
    const noi = g.inputs.find((figure) => figure.key === 'r1:noi');
    expect(noi).toMatchObject({ support: 'EVIDENCE', sources: evidence[0]?.sources });
    expect(g.inputs.find((figure) => figure.key === 'r1:capRate')).toMatchObject({ support: 'CLAIM', sources: [] });
    expect(g.inputs.find((figure) => figure.key === `r2:finding:${DRAG}`)).toMatchObject({ support: 'EVIDENCE', value: '150000.00' });
    for (const figure of [g.top, g.floor, g.midpoint, ...g.inputs]) expect(figure.support === 'EVIDENCE' ? figure.sources.length > 0 || figure.restsOn.length > 0 : figure.support === 'CLAIM').toBe(true);
    expect(g.top.restsOn).toEqual(['r1:noi', 'r1:capRate']);
    expect(g.top.note).toMatch(/Capitalization rate \(Base\) \(claim\)/);
  });
  it('labels an entered base figure a claim when nothing imported matches it', () => {
    const outcome = priceGuidance({ currency: 'USD', runs: [run('r1', 'Base', { ...inputs('0.05'), assumptions: { method: 'NOI_CAP_RATE', noi: '1500000', capRate: '0.05' } })], evidence, pushback: [], strengths: [] });
    if ('unavailable' in outcome) throw new Error('expected guidance');
    expect(outcome.inputs.find((figure) => figure.key === 'r1:noi')).toMatchObject({ support: 'CLAIM', sources: [] });
  });
  it('answers each pushback point with evidence, its bounded price, or names the gap', () => {
    const [maintenance, delinquency, worry] = guidance().pushback;
    expect(maintenance?.response).toMatchObject({ kind: 'BOUNDED' });
    expect(maintenance?.exposure).toMatchObject({ value: '200000.00', support: 'EVIDENCE' });
    expect(delinquency?.response).toMatchObject({ kind: 'COUNTER_EVIDENCE', sources: findingSources });
    expect(worry?.response).toMatchObject({ kind: 'GAP', sources: [] });
    expect(worry?.exposure).toBeNull();
  });
  it('is unavailable without a run in the pact currency', () => {
    expect(priceGuidance({ currency: 'USD', runs: [], evidence, pushback: [], strengths: [] })).toMatchObject({ unavailable: 'NO_VALUATION_RUN' });
    expect(priceGuidance({ currency: 'EUR', runs: [run('r1', 'Base', inputs('0.05'))], evidence, pushback: [], strengths: [] })).toMatchObject({ unavailable: 'NO_RUN_IN_CURRENCY' });
  });
});

describe('sell-fast moves (seller-moves-1)', () => {
  it('states each concession and what it buys, priced through the bridge', () => {
    const g = guidance();
    const moves = sellFastMoves(g);
    expect(moves.map((move) => move.key)).toEqual(['WIDEN_POOL', 'SHORT_EXCLUSIVITY', 'CLEAN_TERMS']);
    const [widen, exclusivity, clean] = moves;
    expect(widen).toMatchObject({ concession: { value: '908333.34' }, price: { value: '19091666.66' } });
    expect(exclusivity?.concession.value).toBe('400000.00');
    expect(exclusivity?.terms).toEqual([
      { lever: 'ASKING_PRICE', value: '19600000.00', currency: 'USD', note: 'Concede for a short exclusivity.' },
      { lever: 'EXCLUSIVITY_DAYS', value: '30', currency: null, note: 'Exclusivity limited to 30 days.' },
    ]);
    // Only the escrow-priced point can be priced in instead of held back.
    expect(clean?.concession.value).toBe('50000.00');
    expect(clean?.terms[1]).toMatchObject({ lever: 'NO_HOLDBACK' });
    for (const move of moves) expect(move.buys.length).toBeGreaterThan(10);
  });
  it('records the concession as a bridge line on the top run, the findings taken out', () => {
    const bridge = moveBridge(guidance(), 'SHORT_EXCLUSIVITY', '400000.00');
    expect(bridge.equityValue.amount).toBe('20000000.00');
    expect(bridge.equityPurchasePrice.amount).toBe('19600000.00');
    expect(bridge.lines.filter((line) => line.kind === 'FINDING_ADJUSTMENT')).toHaveLength(1);
  });
  it('offers nothing when there is nothing to concede', () => {
    const outcome = priceGuidance({ currency: 'USD', runs: [run('r1', 'Base', inputs('0.055'))], evidence, pushback: [], strengths: [] });
    if ('unavailable' in outcome) throw new Error('expected guidance');
    expect(sellFastMoves(outcome).map((move) => move.key)).toEqual(['SHORT_EXCLUSIVITY']);
  });
});
