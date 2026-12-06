import { describe, expect, it } from 'vitest';
import type { PackRuleEvidence, PackRulePage } from '../rule-types';
import { ENERGY_ARO_SHORTFALL, ENERGY_DECLINE_MISMATCH, ENERGY_RULES } from './rules';
import {
  absRows,
  ENERGY_ABS_ADVANCE_RATE,
  ENERGY_ABS_CONCENTRATION,
  ENERGY_ABS_COVERAGE,
  ENERGY_ABS_HEDGE_COVER,
  ENERGY_ABS_PDP_ELIGIBILITY,
  ENERGY_ABS_RULES,
  securitizationModel,
  withLensFeedIns,
} from './securitization';

/**
 * The securitization lens (T-217): each check over a synthetic mature-field package. A clean structure (a PDP-only
 * pool, leverage and coverage inside the thresholds, stated limits that hold and hedges that cover) drafts only the
 * informational advance-rate note; the planted one drafts each defect once.
 */
const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });

const INTERESTS = [
  { id: 'OG-001', field: 'Ridgeback', basin: 'Anadarko', operator: 'Hardpan', nri: '0.20' },
  { id: 'OG-002', field: 'Ridgeback', basin: 'Anadarko', operator: 'Ochre', nri: '0.20' },
  { id: 'OG-003', field: 'Bluestem', basin: 'Anadarko', operator: 'Plainsview', nri: '0.20' },
  { id: 'OG-004', field: 'Mesquite', basin: 'Permian', operator: 'Hardpan', nri: '0.20' },
];

/** 24 months of oil to 2026-09-30, the prior year 10% higher: 1,000 bbl a month in the trailing year, 100 a barrel gross. */
function base(): PackRuleEvidence[] {
  const evidence: PackRuleEvidence[] = [];
  for (const interest of INTERESTS) {
    evidence.push(row(`ev-${interest.id}`, 'energy.interest', { interest_id: interest.id, name: `${interest.id} well`, lease_id: `LS-${interest.id}`, interest_type: 'working', interest_share: '1', division_order_nri: interest.nri, operator: interest.operator, field: interest.field, basin: interest.basin }));
    for (let month = 0; month < 24; month += 1) {
      const date = new Date(Date.UTC(2024, 9 + month + 1, 0)).toISOString().slice(0, 10);
      const volume = month < 12 ? '1100' : '1000';
      evidence.push(row(`pr-${interest.id}-${month}`, 'energy.production', { record_id: `pr-${interest.id}-${month}`, asset_id: interest.id, period_end: date, product: 'oil', volume, gross_revenue: String(Number(volume) * 100) }));
    }
  }
  return evidence;
}

const REPORT: PackRulePage = { documentId: 'doc-report', pageNumber: 2, text: 'Reserves and values\n\nNet PDP reserves: 1,240 MBOE.\nPDP discounted at 10%: USD 24,600,000.\nPUD discounted at 10%: USD 7,300,000.' };

const CLEAN = {
  structure_id: 'ABS-CLEAN',
  note_amount: '15000000',
  currency: 'USD',
  annual_debt_service: '1500000',
  eligibility: 'Eligible collateral: proved developed producing reserves only.',
  pool_pdp_volume: '1240',
  pool_pdp_value: '24600000',
  max_field_pct: '60',
  max_operator_pct: '60',
  max_basin_pct: '80',
  hedge_required_pct: '70',
  hedge_required_months: '24',
  fees: '300000',
  retained_interest: '700000',
};
const HEDGES = [row('h-1', 'energy.hedge', { hedge_id: 'HG-01', structure_id: 'ABS-CLEAN', product: 'oil', instrument: 'swap', monthly_volume: '3000', starts_on: '2026-10-01', ends_on: '2028-12-31', floor_price: '68' })];

const run = (rules: readonly { detect: (c: { evidence: readonly PackRuleEvidence[]; pages: readonly PackRulePage[] }) => readonly { key: string; title: string; direction: number; description: string }[] }[], evidence: PackRuleEvidence[], pages: PackRulePage[] = [REPORT]) => rules.flatMap((rule) => rule.detect({ evidence, pages }));

describe('securitization lens (T-217)', () => {
  it('reads the structure and its hedges; ids, pools and limits as stated', () => {
    const { structures, hedges } = absRows([...base(), row('s', 'energy.abs_structure', { ...CLEAN, pooled_interests: 'OG-002; OG-001' }), ...HEDGES]);
    expect(structures[0]).toMatchObject({ id: 'ABS-CLEAN', pooledIds: ['OG-001', 'OG-002'] });
    expect(structures[0]?.limits.field?.toString()).toBe('0.6');
    expect(hedges.map((hedge) => hedge.id)).toEqual(['HG-01']);
  });

  it('a clean structure drafts only the informational advance-rate note', () => {
    const evidence = [...base(), row('s', 'energy.abs_structure', CLEAN), ...HEDGES];
    const model = securitizationModel(evidence, [REPORT]).analyses[0];
    // 4 interests × 12,000 bbl × 100 × 0.20 = 960,000 ÷ 1,500,000 is thin: give the clean pool its own debt service.
    expect(model?.coverage?.cashFlow.toFixed(0)).toBe('960000');
    const cleaner = [...base(), row('s', 'energy.abs_structure', { ...CLEAN, annual_debt_service: '600000' }), ...HEDGES];
    const drafts = run(ENERGY_ABS_RULES, cleaner);
    expect(drafts.map((draft) => [draft.key, draft.direction])).toEqual([['ABS-CLEAN:within', 0]]);
    expect(drafts[0]?.title).toBe('Advance rate within the pack threshold: 61.0% of PDP value (ABS-CLEAN)');
    const analysis = securitizationModel(cleaner, [REPORT]).analyses[0];
    expect(analysis?.coverage?.dscr?.toFixed(2)).toBe('1.60');
    expect(analysis?.hedging.cover?.toFixed(2)).toBe('0.75');
    expect(analysis?.hedging.tenorMonths).toBe(27);
    expect(analysis?.proceeds.net.toFixed(0)).toBe('14000000');
  });

  it('PUD in the pool, leverage above the threshold and no hedges: each planted defect once', () => {
    const planted = { ...CLEAN, structure_id: 'ABS-A', note_amount: '20000000', annual_debt_service: '600000', pool_pud_volume: '880', pool_pud_value: '7300000', hedge_required_pct: '', hedge_required_months: '' };
    const drafts = run(ENERGY_ABS_RULES, [...base(), row('s', 'energy.abs_structure', planted)]);
    expect(drafts.map((draft) => [draft.key, draft.direction])).toEqual([
      ['ABS-A:PUD', -1],
      ['ABS-A:above', -1],
      ['ABS-A:no-hedges', 0],
    ]);
    expect(drafts[0]?.title).toBe('Ineligible collateral in the securitization pool: PUD (ABS-A)');
    expect(drafts[1]?.description).toMatch(/is 81\.3%: notes of USD 20,000,000 ÷ the reserve report's PDP value of USD 24,600,000/);
    expect(drafts[2]?.description).toMatch(/70\.0% of production for 36 months \(the pack’s default; the term sheet states none\)/);
    // Re-running is deterministic: the same keys, so the same fingerprints.
    expect(run(ENERGY_ABS_RULES, [...base(), row('s', 'energy.abs_structure', planted)]).map((draft) => draft.key)).toEqual(drafts.map((draft) => draft.key));
  });

  it('coverage below the threshold states both figures and the ratio; no debt service is a gap', () => {
    const thin = run([ENERGY_ABS_COVERAGE], [...base(), row('s', 'energy.abs_structure', CLEAN)]);
    expect(thin).toHaveLength(1);
    expect(thin[0]?.description).toMatch(/earned USD 960,000 at their net revenue interest, against annual debt service of USD 1,500,000: coverage of 0\.64×, below the 1\.25×/);
    const gap = run([ENERGY_ABS_COVERAGE], [...base(), row('s', 'energy.abs_structure', { ...CLEAN, annual_debt_service: '' })]);
    expect(gap.map((draft) => [draft.key, draft.direction])).toEqual([['ABS-CLEAN:no-debt-service', 0]]);
  });

  it('concentration: a breach of a stated limit, and the term sheet’s silence as a gap', () => {
    const tight = run([ENERGY_ABS_CONCENTRATION], [...base(), row('s', 'energy.abs_structure', { ...CLEAN, max_field_pct: '40' })]);
    expect(tight.map((draft) => draft.key)).toEqual(['ABS-CLEAN:field:Ridgeback']);
    expect(tight[0]?.description).toMatch(/Ridgeback carries 50\.0% .* above the single-field limit of 40\.0% the term sheet states/);
    const silent = run([ENERGY_ABS_CONCENTRATION], [...base(), row('s', 'energy.abs_structure', { ...CLEAN, max_operator_pct: '', max_basin_pct: '' })]);
    expect(silent.map((draft) => [draft.key, draft.direction])).toEqual([['ABS-CLEAN:gap:operator+basin:', 0]]);
  });

  it('hedges short of the requirement are a drag; tenor counts whole months', () => {
    const short = [row('h-1', 'energy.hedge', { hedge_id: 'HG-01', product: 'gas', monthly_volume: '6000', starts_on: '2026-10-01', ends_on: '2027-09-30' })];
    const drafts = run([ENERGY_ABS_HEDGE_COVER], [...base(), row('s', 'energy.abs_structure', CLEAN), ...short]);
    expect(drafts.map((draft) => [draft.key, draft.direction])).toEqual([['ABS-CLEAN:covertenor', -1]]);
    expect(drafts[0]?.description).toMatch(/the next twelve months are 25\.0% hedged \(12,000 of 48,000 BOE.*the hedges run 12 months/);
  });

  it('no PDP value in the evidence: the advance rate is a gap, never estimated', () => {
    const elsewhere: PackRulePage = { documentId: 'doc-other', pageNumber: 1, text: 'A title opinion with no reserves in it.' };
    expect(run([ENERGY_ABS_ADVANCE_RATE], [...base(), row('s', 'energy.abs_structure', CLEAN)], [elsewhere]).map((draft) => [draft.key, draft.direction])).toEqual([['ABS-CLEAN:no-pdp-value', 0]]);
    // Before any document is read the gap waits: the report may yet arrive (no stale draft).
    expect(run([ENERGY_ABS_ADVANCE_RATE], [...base(), row('s', 'energy.abs_structure', CLEAN)], [])).toEqual([]);
    // A confirmed PDP value entry governs over the report's sentence.
    const confirmed = run([ENERGY_ABS_ADVANCE_RATE], [...base(), row('pv', 'energy.reserve_value', { category: 'PDP', value: '30000000' }), row('s', 'energy.abs_structure', CLEAN)]);
    expect(confirmed[0]?.title).toMatch(/50\.0% of PDP value/);
  });

  it('nothing to read, nothing drafted: no structure means the lens is silent', () => {
    expect(run(ENERGY_ABS_RULES, base())).toEqual([]);
    expect(run([ENERGY_ABS_PDP_ELIGIBILITY], [...base(), row('s', 'energy.abs_structure', CLEAN)])).toEqual([]);
  });

  it('feed-ins name the securitization consequence on pooled interests, with the same keys; off, the core rule is untouched', () => {
    const evidence = [...base(), row('s', 'energy.abs_structure', CLEAN)];
    const pages: PackRulePage[] = [{ documentId: 'doc-report', pageNumber: 1, text: 'The forecast assumes an annual decline of 2% for the producing wells.' }];
    const core = ENERGY_DECLINE_MISMATCH.detect({ evidence, pages });
    const [wrapped] = withLensFeedIns([ENERGY_DECLINE_MISMATCH], ['energy.abs']);
    const fed = wrapped?.detect({ evidence, pages }) ?? [];
    expect(core).toHaveLength(1);
    expect(fed.map((proposal) => proposal.key)).toEqual(core.map((proposal) => proposal.key));
    expect(fed[0]?.description).toBe(`${core[0]?.description} Securitization: these interests back the ABS-CLEAN securitization; a decline steeper than the report assumes lowers the PDP cash flows the notes were sized on — pressure on debt-service coverage and on the notes' rating.`);
    expect(withLensFeedIns(ENERGY_RULES, [])).toEqual([...ENERGY_RULES]);
    expect(withLensFeedIns([ENERGY_ARO_SHORTFALL], ['energy.other'])[0]).toBe(ENERGY_ARO_SHORTFALL);
    // A plant's ARO is outside the pool: no consequence is added.
    const aro = [...evidence, row('pl', 'energy.plant', { plant_id: 'PL-001', name: 'Plant', fuel: 'coal', capacity_mw: '600' }), row('lb', 'energy.liability', { liability_id: 'LB-1', asset_id: 'PL-001', kind: 'aro', booked_amount: '100' }), row('est', 'energy.liability_estimate', { kind: 'aro', asset_ref: 'PL-001', value: '1000', currency: 'USD' })];
    const [aroFed] = withLensFeedIns([ENERGY_ARO_SHORTFALL], ['energy.abs']);
    expect(aroFed?.detect({ evidence: aro, pages: [] }).map((proposal) => proposal.description)).toEqual(ENERGY_ARO_SHORTFALL.detect({ evidence: aro, pages: [] }).map((proposal) => proposal.description));
  });
});
