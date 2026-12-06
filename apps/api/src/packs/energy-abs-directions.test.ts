import { ENERGY_ABS_RULES, type PackRuleEvidence, type PackRulePage } from '@pactlab/calculations';
import { defaultDirectionFor, ENERGY_ABS_STRUCTURE_EVIDENCE_TYPE, ENERGY_HEDGE_EVIDENCE_TYPE } from '@pactlab/connectors';
import { describe, expect, it } from 'vitest';

/**
 * The securitization lens (T-217): every outcome of its rules proposes the direction VALUATION_DIRECTION_MAP gives
 * its signal, over structures that draft each outcome at least once (planted, clean, thin, silent and short).
 */
const signalOf = (rule: string, key: string): readonly [string, string] => {
  if (rule === 'energy-abs-pdp-eligibility') return [ENERGY_ABS_STRUCTURE_EVIDENCE_TYPE, 'ineligible-collateral'];
  if (rule === 'energy-abs-advance-rate') return [ENERGY_ABS_STRUCTURE_EVIDENCE_TYPE, key.endsWith(':above') ? 'advance-rate-above' : key.endsWith(':within') ? 'advance-rate-within' : 'structure-gap'];
  if (rule === 'energy-abs-coverage') return [ENERGY_ABS_STRUCTURE_EVIDENCE_TYPE, key.endsWith(':no-debt-service') ? 'structure-gap' : 'coverage-below'];
  if (rule === 'energy-abs-concentration') return [ENERGY_ABS_STRUCTURE_EVIDENCE_TYPE, key.includes(':gap:') ? 'structure-gap' : 'concentration-breach'];
  return [ENERGY_HEDGE_EVIDENCE_TYPE, key.endsWith(':no-hedges') ? 'hedge-evidence-missing' : 'hedge-cover-short'];
};

const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });

describe('energy securitization lens directions (T-217)', () => {
  it('every outcome proposes its signal’s direction', () => {
    const evidence: PackRuleEvidence[] = [];
    for (const [index, id] of ['OG-001', 'OG-002', 'OG-003'].entries()) {
      evidence.push(row(`ev-${id}`, 'energy.interest', { interest_id: id, name: id, lease_id: `LS-${id}`, interest_type: 'working', interest_share: '1', division_order_nri: '0.2', operator: 'One', field: index ? 'East' : 'West', basin: 'Basin' }));
      for (let month = 0; month < 24; month += 1) {
        const date = new Date(Date.UTC(2024, 10 + month, 0)).toISOString().slice(0, 10);
        evidence.push(row(`pr-${id}-${month}`, 'energy.production', { record_id: `pr-${id}-${month}`, asset_id: id, period_end: date, product: 'oil', volume: '1000', gross_revenue: '100000' }));
      }
    }
    const structures = ([
      { structure_id: 'A', note_amount: '20000000', pool_pud_volume: '880', annual_debt_service: '100000' },
      { structure_id: 'B', note_amount: '10000000', annual_debt_service: '5000000', max_field_pct: '40', max_operator_pct: '50', max_basin_pct: '90' },
      { structure_id: 'C', note_amount: '10000000', max_field_pct: '90' },
    ] as Record<string, string>[]).map((terms) => row(`s-${terms['structure_id']}`, 'energy.abs_structure', terms));
    const hedges = [row('h-1', 'energy.hedge', { hedge_id: 'H-1', structure_id: 'B', product: 'oil', monthly_volume: '100', starts_on: '2026-10-01', ends_on: '2027-03-31' })];
    const pages: PackRulePage[] = [{ documentId: 'report', pageNumber: 1, text: 'PDP discounted at 10%: USD 24,600,000.' }];
    const proposals = ENERGY_ABS_RULES.flatMap((rule) => rule.detect({ evidence: [...evidence, ...structures, ...hedges], pages }).map((proposal) => ({ rule: rule.id, ...proposal })));
    const signals = new Set(proposals.map((proposal) => signalOf(proposal.rule, proposal.key)[1]));
    expect([...signals].sort()).toEqual(['advance-rate-above', 'advance-rate-within', 'concentration-breach', 'coverage-below', 'hedge-cover-short', 'hedge-evidence-missing', 'ineligible-collateral', 'structure-gap']);
    for (const proposal of proposals) {
      const [type, signal] = signalOf(proposal.rule, proposal.key);
      expect(defaultDirectionFor(type, signal), `${proposal.rule} ${proposal.key}`).toBe(proposal.direction);
    }
  });
});
