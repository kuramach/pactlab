import { describe, expect, it } from 'vitest';
import type { PackRuleEvidence } from '../rule-types';
import { pricingModelAnalysis, SAAS_PRICING_EXPOSURE, SAAS_PRICING_RECONCILIATION, SAAS_PRICING_RULES, SAAS_SEAT_EROSION } from './pricing-model';

const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];
const line = (id: string, customer: string, month: string, amount: string, interval = 'month'): PackRuleEvidence => ({
  id: `bl-${id}`,
  evidenceType: 'billing.invoice_line',
  sourceRecordId: id,
  canonical: { line_id: id, customer_id: `cus-${customer}`, customer_name: customer, amount, currency: 'USD', interval, interval_count: '1', period_start: `${month}-01` },
});
const tag = (lineId: string, model: string, amount = ''): PackRuleEvidence => ({
  id: `tag-${lineId}-${model}`,
  evidenceType: 'software.pricing_tag',
  sourceRecordId: `${lineId}:${model}`,
  canonical: { line_id: lineId, pricing_model: model, amount, source: `Invoice for ${lineId}` },
});
const seats = (customer: string, period: string, contracted: number, active: number): PackRuleEvidence => ({
  id: `seats-${customer}-${period}`,
  evidenceType: 'software.seat_count',
  sourceRecordId: `${customer}:${period}`,
  canonical: { customer_id: `cus-${customer}`, period, seats_contracted: String(contracted), seats_active: String(active) },
});

// Synthetic: Alder is per-seat and raises its price in April while its seats fall 100 → 80; Birch is usage-priced with
// steady seats; Cedar is per-seat, flat; Dune prepays a year and is untagged. Elm's March line is tagged twice.
const ALDER = (month: string) => (month >= '2026-04' ? '5000.00' : '4000.00');
const billing = [
  ...MONTHS.map((month) => line(`a-${month}`, 'Alder (synthetic)', month, ALDER(month))),
  ...MONTHS.map((month) => line(`b-${month}`, 'Birch (synthetic)', month, '2000.00')),
  ...MONTHS.map((month) => line(`c-${month}`, 'Cedar (synthetic)', month, '1000.00')),
  ...MONTHS.map((month) => line(`e-${month}`, 'Elm (synthetic)', month, '500.00')),
  line('d-2026-01', 'Dune (synthetic)', '2026-01', '1200.00', 'year'),
];
const tags = [
  ...MONTHS.map((month) => tag(`a-${month}`, 'per_seat')),
  ...MONTHS.map((month) => tag(`b-${month}`, 'usage')),
  ...MONTHS.map((month) => tag(`c-${month}`, 'per_seat')),
  ...MONTHS.map((month) => tag(`e-${month}`, 'per_seat')),
  // The planted mismatch: Elm's March line carries a platform fee its invoice never billed.
  tag('e-2026-03', 'platform_flat', '300.00'),
];
const seatRows = [
  ...MONTHS.map((month, index) => seats('Alder (synthetic)', month, 100 - index * 4, 90 - index * 4)),
  ...MONTHS.map((month) => seats('Birch (synthetic)', month, 40, 38)),
  ...MONTHS.map((month) => seats('Cedar (synthetic)', month, 20, 19)),
];
const evidence = [...billing, ...tags, ...seatRows];
const run = (rule: { detect: (context: { evidence: readonly PackRuleEvidence[]; pages: [] }) => readonly unknown[] }, rows = evidence) => rule.detect({ evidence: rows, pages: [] });

describe('software pricing-model lens (T-219)', () => {
  it('splits each month’s billed ARR by model, untagged lines apart, and finds the one month that does not reconcile', () => {
    const analysis = pricingModelAnalysis(evidence);
    const june = analysis?.periods.find((period) => period.month === '2026-06');
    // June: Alder 5,000 + Cedar 1,000 + Elm 500 per seat; Birch 2,000 usage; Dune 100 a month untagged.
    expect(june).toMatchObject({ billedArr: '103200.00', untaggedArr: '1200.00', composedArr: '103200.00', reconciles: true });
    expect(june?.byModel).toMatchObject({ per_seat: '78000.00', usage: '24000.00', outcome: '0.00', platform_flat: '0.00' });
    expect(analysis?.periods.filter((period) => !period.reconciles).map((period) => period.month)).toEqual(['2026-03']);
    expect(analysis?.mismatchedLines.map((entry) => [entry.lineId, entry.lineAmount, entry.taggedAmount])).toEqual([['e-2026-03', '500.00', '800.00']]);
    expect(analysis?.untaggedLines).toBe(1);
    expect(analysis?.latestShares.per_seat).toBe('0.7558');
  });

  it('drafts the reconciliation once, citing the mismatched line and its tags', () => {
    const [finding] = run(SAAS_PRICING_RECONCILIATION) as { key: string; direction: number; description: string; evidenceIds: string[] }[];
    expect(finding).toMatchObject({ key: 'reconciliation:2026-03..2026-03', direction: -1 });
    expect(finding?.description).toContain('March 2026: the tags compose USD 94,800 of ARR against USD 91,200 billed (USD 3,600 over)');
    expect(finding?.description).toContain('line e-2026-03 (Elm (synthetic)) is tagged USD 800 against its USD 500');
    expect(finding?.evidenceIds.sort()).toEqual(['bl-e-2026-03', 'tag-e-2026-03-per_seat', 'tag-e-2026-03-platform_flat']);
  });

  it('states per-seat exposure with its share (informational), and the untagged share as untagged', () => {
    const [finding] = run(SAAS_PRICING_EXPOSURE) as { direction: number; description: string }[];
    expect(finding?.direction).toBe(0);
    expect(finding?.description).toContain('Per-seat pricing carries 75.6% of ARR at June 2026');
    expect(finding?.description).toContain('1.2% is untagged');
  });

  it('seat erosion: Alder’s seats fall 20% while its ARR rises on price; the usage customer and the flat one pass', () => {
    const findings = run(SAAS_SEAT_EROSION) as { key: string; title: string; direction: number; description: string; evidenceIds: string[] }[];
    expect(findings.map((finding) => finding.title)).toEqual(['ARR held up by price on a shrinking seat base: Alder (synthetic)']);
    const [finding] = findings;
    expect(finding?.direction).toBe(-1);
    expect(finding?.description).toContain('went from 100 contracted seats in January 2026 to 80 in June 2026 (-20.0%) (active seats 90 → 70)');
    expect(finding?.description).toContain('ARR went from USD 48,000 to USD 60,000 (+25.0%)');
    expect(finding?.description).toContain('price per seat rose from USD 40.00 to USD 62.50 a month');
    expect(finding?.evidenceIds).toEqual(expect.arrayContaining(['seats-Alder (synthetic)-2026-01', 'seats-Alder (synthetic)-2026-06', 'bl-a-2026-01', 'bl-a-2026-06']));
    const birch = pricingModelAnalysis(evidence)?.seatTrends.find((trend) => trend.customer === 'Birch (synthetic)');
    expect(birch?.status).toBe('NOT_PER_SEAT');
  });

  it('ARR falling with the seats is not this finding; seats shrinking under the threshold is not either', () => {
    const falling = evidence.map((row) => (row.evidenceType === 'billing.invoice_line' && row.canonical['customer_name'] === 'Alder (synthetic)' && (row.canonical['period_start'] ?? '') >= '2026-04' ? { ...row, canonical: { ...row.canonical, amount: '3000.00' } } : row));
    expect(run(SAAS_SEAT_EROSION, falling)).toEqual([]);
    const gentle = evidence.map((row) => (row.evidenceType === 'software.seat_count' && row.canonical['customer_id'] === 'cus-Alder (synthetic)' && row.canonical['period'] === '2026-06' ? { ...row, canonical: { ...row.canonical, seats_contracted: '90' } } : row));
    expect(run(SAAS_SEAT_EROSION, gentle)).toEqual([]);
  });

  it('with no tags it is silent: no decomposition and no finding', () => {
    const untagged = [...billing, ...seatRows];
    expect(pricingModelAnalysis(untagged)).toBeNull();
    for (const rule of SAAS_PRICING_RULES) expect(run(rule, untagged), rule.id).toEqual([]);
  });

  it('a re-run proposes the same keys', () => {
    const keys = () => SAAS_PRICING_RULES.flatMap((rule) => (run(rule) as { key: string }[]).map((finding) => finding.key));
    expect(keys()).toEqual(keys());
  });
});
