import { SAAS_PRICING_RULES, type PackRuleEvidence } from '@pactlab/calculations';
import { defaultDirectionFor, SAAS_PRICING_TAG_EVIDENCE_TYPE, SAAS_SEAT_COUNT_EVIDENCE_TYPE } from '@pactlab/connectors';
import { describe, expect, it } from 'vitest';

/**
 * The pricing-model lens (T-219): every outcome of its rules proposes the direction VALUATION_DIRECTION_MAP gives its
 * signal, over billing that drafts each outcome at least once (a mistagged month, per-seat exposure, seat erosion).
 */
const signalOf = (rule: string): readonly [string, string] => {
  if (rule === 'saas-pricing-reconciliation') return [SAAS_PRICING_TAG_EVIDENCE_TYPE, 'composition-unreconciled'];
  if (rule === 'saas-pricing-exposure') return [SAAS_PRICING_TAG_EVIDENCE_TYPE, 'per-seat-exposure'];
  return [SAAS_SEAT_COUNT_EVIDENCE_TYPE, 'seat-erosion'];
};

const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });

describe('software pricing-model lens directions (T-219)', () => {
  it('every outcome proposes its signal’s direction', () => {
    const evidence: PackRuleEvidence[] = [];
    for (const [index, month] of ['2026-01', '2026-02', '2026-03', '2026-04'].entries()) {
      evidence.push(row(`l-${month}`, 'billing.invoice_line', { line_id: `l-${month}`, customer_id: 'c-1', customer_name: 'One (synthetic)', amount: index < 2 ? '1000.00' : '1200.00', currency: 'USD', interval: 'month', period_start: `${month}-01` }));
      evidence.push(row(`t-${month}`, 'software.pricing_tag', { line_id: `l-${month}`, pricing_model: 'per_seat', source: 'Invoice' }));
      evidence.push(row(`s-${month}`, 'software.seat_count', { customer_id: 'c-1', period: month, seats_contracted: String(100 - index * 10) }));
    }
    evidence.push(row('t-extra', 'software.pricing_tag', { line_id: 'l-2026-02', pricing_model: 'platform_flat', amount: '200.00', source: 'Invoice' }));
    const proposals = SAAS_PRICING_RULES.flatMap((rule) => rule.detect({ evidence, pages: [] }).map((proposal) => ({ rule: rule.id, ...proposal })));
    expect([...new Set(proposals.map((proposal) => proposal.rule))].sort()).toEqual(['saas-pricing-exposure', 'saas-pricing-reconciliation', 'saas-seat-erosion']);
    for (const proposal of proposals) {
      const [type, signal] = signalOf(proposal.rule);
      expect(defaultDirectionFor(type, signal), `${proposal.rule} ${proposal.key}`).toBe(proposal.direction);
    }
  });
});
