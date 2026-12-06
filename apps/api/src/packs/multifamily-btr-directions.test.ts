import { MULTIFAMILY_BTR_RULES, type PackRuleEvidence } from '@pactlab/calculations';
import { defaultDirectionFor, MULTIFAMILY_BTR_HOME_EVIDENCE_TYPE, MULTIFAMILY_BTR_PRO_FORMA_EVIDENCE_TYPE, MULTIFAMILY_FORWARD_COMMITMENT_EVIDENCE_TYPE } from '@pactlab/connectors';
import { describe, expect, it } from 'vitest';

/**
 * The build-to-rent lens (T-241): every outcome of its rules proposes the direction VALUATION_DIRECTION_MAP gives its
 * signal, over a community that drafts each outcome at least once.
 */
const signalOf = (rule: string, key: string): readonly [string, string] => {
  if (rule === 'multifamily-btr-unstabilised-value') return [MULTIFAMILY_BTR_PRO_FORMA_EVIDENCE_TYPE, 'stabilised-value-unbuilt'];
  if (rule === 'multifamily-btr-absorption') return [MULTIFAMILY_BTR_HOME_EVIDENCE_TYPE, 'absorption-trailing'];
  if (rule === 'multifamily-btr-expense-realism') return [MULTIFAMILY_BTR_PRO_FORMA_EVIDENCE_TYPE, 'expense-understated'];
  if (rule === 'multifamily-btr-builder-concentration') return [MULTIFAMILY_FORWARD_COMMITMENT_EVIDENCE_TYPE, 'single-builder'];
  if (key.startsWith('takeout-as-certain:')) return [MULTIFAMILY_FORWARD_COMMITMENT_EVIDENCE_TYPE, 'conditional-takeout-as-certain'];
  if (key.startsWith('conditions-unevidenced:')) return [MULTIFAMILY_FORWARD_COMMITMENT_EVIDENCE_TYPE, 'conditions-unevidenced'];
  return [MULTIFAMILY_FORWARD_COMMITMENT_EVIDENCE_TYPE, 'conditional-takeout'];
};

const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });
const home = (phase: string, index: number, values: Record<string, string>) =>
  row(`h-${phase}-${index}`, 'multifamily.btr_home', { home_id: `${phase}-${index}`, phase, build_status: 'complete', delivered_on: '2026-04-30', lease_status: 'vacant', as_of: '2026-09-30', ...values });

describe('multifamily build-to-rent lens directions (T-241)', () => {
  it('every outcome proposes its signal’s direction', () => {
    const evidence: PackRuleEvidence[] = [];
    for (let index = 0; index < 10; index += 1) evidence.push(home('A', index, index < 2 ? { lease_status: 'leased', lease_start: '2026-06-01' } : {}));
    for (let index = 0; index < 10; index += 1) evidence.push(home('B', index, { build_status: 'under_construction', delivered_on: '', lease_status: 'not_delivered' }));
    for (let index = 0; index < 10; index += 1) evidence.push(home('C', index, { build_status: 'platted', delivered_on: '', lease_status: 'not_delivered' }));
    for (const phase of ['A', 'B', 'C']) {
      evidence.push(row(`pf-${phase}`, 'multifamily.btr_proforma', { phase, homes: '10', value_basis: phase === 'B' ? 'forward_sale' : phase === 'C' ? 'as_is' : 'stabilised', phase_value: '3000000', opex_per_home: '1500' }));
    }
    for (const [id, phase, values] of [
      ['FC-A', 'A', { takeout_absorption_per_month: '4', conditions: 'Completion', conditions_met: 'yes' }],
      ['FC-B', 'B', { conditions: 'Completion of every home', conditions_met: 'no' }],
      ['FC-C', 'C', { conditions: 'Completion of every home', conditions_met: 'partial' }],
      ['FC-D', 'D', { conditions: '' }],
    ] as const) {
      evidence.push(row(`fc-${id}`, 'multifamily.forward_commitment', { commitment_id: id, builder: 'One Builder', phase, homes: '10', scheduled_delivery: '2026-04-30', ...values }));
    }
    for (let month = 4; month <= 9; month += 1) {
      const end = new Date(Date.UTC(2026, month, 0)).toISOString().slice(0, 10);
      evidence.push(row(`ex-${month}`, 'multifamily.btr_expense', { line_id: `ex-${month}`, month: end, category: 'scattered_maintenance', amount: '2000' }));
    }
    const proposals = MULTIFAMILY_BTR_RULES.flatMap((rule) => rule.detect({ evidence, pages: [] }).map((proposal) => ({ rule: rule.id, ...proposal })));
    const signals = new Set(proposals.map((proposal) => signalOf(proposal.rule, proposal.key)[1]));
    expect([...signals].sort()).toEqual(['absorption-trailing', 'conditional-takeout', 'conditional-takeout-as-certain', 'conditions-unevidenced', 'expense-understated', 'single-builder', 'stabilised-value-unbuilt']);
    for (const proposal of proposals) {
      const [type, signal] = signalOf(proposal.rule, proposal.key);
      expect(defaultDirectionFor(type, signal), `${proposal.rule} ${proposal.key}`).toBe(proposal.direction);
    }
  });
});
