import { describe, expect, it } from 'vitest';
import type { PackRule, PackRuleEvidence } from '../rule-types';
import { absorption, btrRows, expenseRealism, MULTIFAMILY_BTR_RULES, MULTIFAMILY_BTR_THRESHOLDS, stabilisation } from './btr';

const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });
const AS_OF = '2026-09-30';

/** A phase of `count` homes: built and delivered on `delivered` (or platted), `leased` of them leased one a… as listed. */
function phase(name: string, count: number, options: { delivered?: string; leaseStarts?: readonly string[]; status?: string } = {}): PackRuleEvidence[] {
  return Array.from({ length: count }, (_, index) => {
    const start = options.leaseStarts?.[index];
    const id = `${name.replace(/\s/g, '')}-${String(index + 1).padStart(3, '0')}`;
    return row(`h-${id}`, 'multifamily.btr_home', {
      home_id: id,
      phase: name,
      build_status: options.status ?? (options.delivered ? 'complete' : 'platted'),
      delivered_on: options.delivered ?? '',
      lease_status: start ? 'leased' : options.delivered ? 'vacant' : 'not_delivered',
      monthly_rent: start ? '2450.00' : '',
      lease_start: start ?? '',
      lease_end: start ? '2027-09-30' : '',
      as_of: AS_OF,
    });
  });
}
const starts = (count: number, from: string) => Array.from({ length: count }, () => from);
const proForma = (name: string, values: Record<string, string>) => row(`pf-${name}`, 'multifamily.btr_proforma', { phase: name, homes: '40', value_basis: 'stabilised', stabilised_occupancy_pct: '95', phase_value: '12000000', opex_per_home: '2900', turn_cost_per_home: '450', scattered_maintenance_per_home: '750', ...values });
const commitment = (id: string, name: string, values: Record<string, string> = {}) =>
  row(`fc-${id}`, 'multifamily.forward_commitment', { commitment_id: id, kind: 'forward_purchase', builder: 'Ridgeview Homes', forward_buyer: 'Harbor Residential', phase: name, homes: '40', scheduled_delivery: '2026-04-30', takeout_price: '12000000', takeout_occupancy_pct: '95', takeout_absorption_per_month: '6', completion_guarantee: 'Builder parent guarantee of completion', conditions: 'Completion of all homes with certificates of occupancy', conditions_met: 'yes', ...values });
function expenses(perHome: Record<string, number>, homesByMonth: (month: string) => number): PackRuleEvidence[] {
  const rows: PackRuleEvidence[] = [];
  for (let month = 10; month <= 21; month += 1) {
    const end = new Date(Date.UTC(2025, month, 0)).toISOString().slice(0, 10);
    for (const [category, amount] of Object.entries(perHome)) {
      rows.push(row(`ex-${end}-${category}`, 'multifamily.btr_expense', { line_id: `${end}-${category}`, month: end, home_id: '', category, amount: (amount * homesByMonth(end)).toFixed(2) }));
    }
  }
  return rows;
}
const run = (rules: readonly PackRule[], evidence: PackRuleEvidence[]) => rules.flatMap((rule) => rule.detect({ evidence, pages: [] }).map((proposal) => ({ rule: rule.id, ...proposal })));

/** Two delivered phases (one leasing well, one trailing six a month) and one platted, valued stabilised throughout. */
const PLANTED = [
  ...phase('Phase 1', 40, { delivered: '2025-09-30', leaseStarts: [...starts(38, '2025-12-01')] }),
  ...phase('Phase 2', 40, { delivered: '2026-04-30', leaseStarts: [...starts(14, '2026-07-01')] }),
  ...phase('Phase 3', 40),
  proForma('Phase 1', {}),
  proForma('Phase 2', {}),
  proForma('Phase 3', {}),
  commitment('FPA-P1', 'Phase 1', { scheduled_delivery: '2025-09-30' }),
  commitment('FPA-P2', 'Phase 2', { builder: 'Larkspur Builders' }),
  ...expenses({ turn: 35, scattered_maintenance: 60, hoa: 45, repairs: 40 }, (end) => (end >= '2026-04-30' ? 80 : 40)),
];
/** Two phases delivered last year, both leased up, two builders, costs underwritten per home. */
const CLEAN = [
  ...phase('Phase 1', 40, { delivered: '2025-03-31', leaseStarts: [...starts(39, '2025-06-01')] }),
  ...phase('Phase 2', 40, { delivered: '2025-06-30', leaseStarts: [...starts(38, '2025-09-01')] }),
  proForma('Phase 1', {}),
  proForma('Phase 2', {}),
  commitment('FPA-P1', 'Phase 1', { scheduled_delivery: '2025-03-31' }),
  commitment('FPA-P2', 'Phase 2', { builder: 'Larkspur Builders', scheduled_delivery: '2025-06-30' }),
  ...expenses({ turn: 35, scattered_maintenance: 60, hoa: 45, repairs: 40 }, () => 80),
];

describe('multifamily build-to-rent lens (T-241)', () => {
  it('reads the register, pro forma, commitments and expense lines', () => {
    const rows = btrRows(PLANTED);
    expect(rows.asOf).toBe(AS_OF);
    expect(rows.homes).toHaveLength(120);
    expect(rows.proForma.map((phase) => phase.phase)).toEqual(['Phase 1', 'Phase 2', 'Phase 3']);
    expect(stabilisation(rows).map((status) => [status.phase, status.built, status.leased, status.stabilised])).toEqual([
      ['Phase 1', 40, 38, true],
      ['Phase 2', 40, 14, false],
      ['Phase 3', 0, 0, false],
    ]);
  });

  it('absorption per phase by month against the takeout schedule', () => {
    const [p1, p2] = absorption(btrRows(PLANTED));
    expect(p1).toMatchObject({ phase: 'Phase 1', delivered: 40, leased: 38, scheduled: 40, trailing: false });
    expect(p2).toMatchObject({ phase: 'Phase 2', months: 5, delivered: 40, leased: 14, scheduled: 30, trailing: true });
    expect(p2?.periods.map((period) => [period.month, period.leased, period.scheduled])).toEqual([
      ['2026-04', 0, 0],
      ['2026-05', 0, 6],
      ['2026-06', 0, 12],
      ['2026-07', 14, 18],
      ['2026-08', 14, 24],
      ['2026-09', 14, 30],
    ]);
  });

  it('the planted community drafts its two defects once, with figures; the clean one drafts nothing', () => {
    const drafts = run(MULTIFAMILY_BTR_RULES, PLANTED);
    expect(drafts.map((draft) => [draft.rule, draft.direction])).toEqual([
      ['multifamily-btr-unstabilised-value', -1],
      ['multifamily-btr-absorption', -1],
    ]);
    const [value, lease] = drafts;
    // Phases 2 and 3 carry two thirds of the pro forma's value.
    expect(value?.title).toBe('Build-to-rent: stabilised value on unbuilt or unleased phases (66.7% of value)');
    expect(value?.description).toContain('24,000,000 of the pro forma\'s 36,000,000');
    expect(value?.description).toContain('Phase 3 — 0 of 40 homes built (40 platted only), 0 leased');
    expect(lease?.description).toContain('14 of 40 delivered homes leased (35.0%)');
    expect(lease?.description).toContain('2026-09 14 of 30');
    expect(value?.evidenceIds.length).toBeGreaterThan(0);
    // A re-run proposes the same keys.
    expect(run(MULTIFAMILY_BTR_RULES, PLANTED).map((draft) => draft.key)).toEqual(drafts.map((draft) => draft.key));
    expect(run(MULTIFAMILY_BTR_RULES, CLEAN)).toEqual([]);
  });

  it('value below the materiality threshold is not drafted', () => {
    // A small unbuilt phase: 4% of value.
    const evidence = [...CLEAN, ...phase('Phase 3', 4), proForma('Phase 3', { homes: '4', phase_value: '1000000' })];
    expect(Number(MULTIFAMILY_BTR_THRESHOLDS.unstabilisedMateriality)).toBeGreaterThan(1_000_000 / 25_000_000);
    expect(run(MULTIFAMILY_BTR_RULES, evidence)).toEqual([]);
  });

  it('apartment-style per-unit costs: both per-home figures stated', () => {
    const lean = CLEAN.map((item) => (item.evidenceType === 'multifamily.btr_proforma' ? row(item.id, item.evidenceType, { ...item.canonical, opex_per_home: '1800', turn_cost_per_home: '', scattered_maintenance_per_home: '' } as Record<string, string>) : item));
    const realism = expenseRealism(btrRows(lean));
    expect(realism?.actualPerHome.toFixed(0)).toBe('2160');
    expect(realism).toMatchObject({ understated: true, linesMissing: true });
    const [draft] = run(MULTIFAMILY_BTR_RULES, lean);
    expect(draft).toMatchObject({ rule: 'multifamily-btr-expense-realism', direction: -1 });
    expect(draft?.description).toContain('run 2,160 a home a year');
    expect(draft?.description).toContain('underwrites 1,800 a home a year, 16.7% below the history');
    expect(draft?.description).toContain('no per-home turn or scattered-site maintenance line');
  });

  it('builder concentration and the takeout: surfaced, priced as certain, or a gap', () => {
    const oneBuilder = CLEAN.map((item) => (item.evidenceType === 'multifamily.forward_commitment' ? row(item.id, item.evidenceType, { ...item.canonical, builder: 'Ridgeview Homes' } as Record<string, string>) : item));
    expect(run(MULTIFAMILY_BTR_RULES, oneBuilder).map((draft) => [draft.rule, draft.direction, draft.title])).toEqual([['multifamily-btr-builder-concentration', 0, 'Build-to-rent: one builder delivers every phase (Ridgeview Homes)']]);

    const pending = [
      ...CLEAN,
      ...phase('Phase 3', 40, { status: 'under_construction' }),
      proForma('Phase 3', { value_basis: 'forward_sale' }),
      commitment('FPA-P3', 'Phase 3', { builder: 'Larkspur Builders', scheduled_delivery: '2027-03-31', conditions_met: 'no' }),
      commitment('FPA-P4', 'Phase 4', { builder: 'Larkspur Builders', conditions: '', homes: '20' }),
    ];
    const drafts = run(MULTIFAMILY_BTR_RULES, pending).filter((draft) => draft.rule === 'multifamily-btr-forward-takeout');
    expect(drafts.map((draft) => [draft.key, draft.direction])).toEqual([
      ['takeout-as-certain:FPA-P3', -1],
      ['conditions-unevidenced:FPA-P4', 0],
    ]);
    expect(drafts[0]?.description).toContain('0 of 40 homes in Phase 3 built at the register date (2026-09-30); the conditions are recorded as not met');

    const asIs = pending.map((item) => (item.id === 'pf-Phase 3' ? row(item.id, item.evidenceType, { ...item.canonical, value_basis: 'as_is' } as Record<string, string>) : item));
    expect(run(MULTIFAMILY_BTR_RULES, asIs).filter((draft) => draft.rule === 'multifamily-btr-forward-takeout').map((draft) => [draft.key, draft.direction])).toEqual([
      ['conditional-takeout:FPA-P3', 0],
      ['conditions-unevidenced:FPA-P4', 0],
    ]);
  });

  it('nothing to read, nothing drafted', () => {
    expect(run(MULTIFAMILY_BTR_RULES, [])).toEqual([]);
  });
});
