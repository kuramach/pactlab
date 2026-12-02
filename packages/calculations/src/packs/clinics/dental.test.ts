import { describe, expect, it } from 'vitest';
import { D } from '../../metrics/decimal';
import type { PackRuleEvidence } from '../rule-types';
import { STRUCTURE_ACROSS_THE_LINE, STRUCTURE_EVIDENCE_GAPS, STRUCTURE_FEE_BASIS } from '../structure';
import {
  DENTAL_ACTIVE_PATIENTS_TREND,
  DENTAL_ASSOCIATE_CONCENTRATION,
  DENTAL_COMPLIANCE_RULE,
  DENTAL_FEE_SCHEDULE_CONCENTRATION,
  DENTAL_RECALL_TREND,
  DENTAL_RULES,
  DENTAL_WRITE_OFF_TREND,
  providerShares,
  trailingWindow,
} from './dental';
import { CLINICS_METRICS_CALCULATOR } from './metrics';
import { CLINICS_RULES } from './rules';

/**
 * Harborview Dental Partners (synthetic): a fictional three-site dental group, FY2022–FY2025 and January to
 * September 2026, with three planted defects the dental variant must catch —
 *   (a) gross production growing every year while collections lag: the write-off rate creeps up 30% → 39%;
 *   (b) one associate, D-02, producing ~45% of the practice with no retention instrument;
 *   (c) the hygiene recall rate falling every imported year, 78% → 66%.
 * Everything else is clean: no PPO plan carries 35% of collections, active patients grow, every dentist is
 * covered and in good standing, and the structure sits on the right side of the line.
 */
const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });
const YEARS = ['2022', '2023', '2024', '2025', '2026'] as const;
const months = (year: string) => Array.from({ length: year === '2026' ? 9 : 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
const MONTHS = YEARS.flatMap(months);
const SITES = ['Harbor St', 'Mill Rd', 'Elm Ave'] as const;
const yearIndex = (month: string) => Number(month.slice(0, 4)) - 2022;
const money = (value: InstanceType<typeof D>) => value.toFixed(2);

/** Practice production per month: 300,000 growing 6% a year. */
const monthlyProduction = (month: string) => new D(300000).times(new D('1.06').pow(yearIndex(month)));
const WRITE_OFF = ['0.30', '0.33', '0.36', '0.39', '0.41'];
const RECALL = ['0.78', '0.74', '0.70', '0.66', '0.64'];
/** Shares of production by provider each year: the owner's falls as D-02's rises. */
const SHARES: Record<string, { role: string; site: string; shares: string[] }> = {
  'D-01': { role: 'owner', site: 'Harbor St', shares: ['0.30', '0.27', '0.24', '0.21', '0.19'] },
  'D-02': { role: 'associate', site: 'Mill Rd', shares: ['0.35', '0.38', '0.41', '0.44', '0.46'] },
  'D-03': { role: 'associate', site: 'Elm Ave', shares: ['0.10', '0.10', '0.10', '0.10', '0.10'] },
  'H-01': { role: 'hygienist', site: 'Harbor St', shares: ['0.09', '0.09', '0.09', '0.09', '0.09'] },
  'H-02': { role: 'hygienist', site: 'Mill Rd', shares: ['0.08', '0.08', '0.08', '0.08', '0.08'] },
  'H-03': { role: 'hygienist', site: 'Elm Ave', shares: ['0.08', '0.08', '0.08', '0.08', '0.08'] },
};
const PAYERS: [string, string, string][] = [
  ['Coastal Dental PPO (synthetic)', 'ppo', '0.30'],
  ['Summit Dental Plan (synthetic)', 'ppo', '0.25'],
  ['Metro Smiles PPO (synthetic)', 'ppo', '0.15'],
  ['Fee for service', 'fee_for_service', '0.20'],
  ['State Medicaid dental (synthetic)', 'medicaid', '0.10'],
];

function production(shares = SHARES): PackRuleEvidence[] {
  return MONTHS.flatMap((month) =>
    Object.entries(shares).map(([ref, provider]) =>
      row(`prod:${month}:${ref}`, 'dental.production_month', {
        month,
        site: provider.site,
        provider_ref: ref,
        provider_role: provider.role,
        gross_production: money(monthlyProduction(month).times(provider.shares[yearIndex(month)] as string)),
        clinical_days: provider.role === 'hygienist' ? '18' : '16',
      }),
    ),
  );
}

function collections(payers = PAYERS): PackRuleEvidence[] {
  return MONTHS.flatMap((month) =>
    payers.map(([payer, payerClass, mix]) => {
      const gross = monthlyProduction(month).times(mix);
      const adjustments = gross.times(WRITE_OFF[yearIndex(month)] as string);
      return row(`coll:${month}:${payer}`, 'dental.collections_month', { month, payer, payer_class: payerClass, gross_production: money(gross), adjustments: money(adjustments), collected: money(gross.minus(adjustments)) });
    }),
  );
}

function patientBase(): PackRuleEvidence[] {
  return MONTHS.flatMap((month) =>
    SITES.map((site) =>
      row(`pat:${month}:${site}`, 'dental.patient_month', {
        month,
        site,
        active_patients: new D(4000).times(new D('1.01').pow(yearIndex(month))).toFixed(0),
        new_patients: '42',
        recall_due: '600',
        recall_kept: new D(600).times(RECALL[yearIndex(month)] as string).toFixed(0),
        hygiene_visits: '500',
        reappointed: '410',
        operatories: '6',
      }),
    ),
  );
}

const associates = (d02: string) => [
  row('assoc:D-01', 'dental.associate', { provider_ref: 'D-01', provider_role: 'owner', site: 'Harbor St', started_on: '2009-03-01', retention_instrument: 'equity; earnout', instrument_ends_on: '2029-12-31' }),
  row('assoc:D-02', 'dental.associate', { provider_ref: 'D-02', provider_role: 'associate', site: 'Mill Rd', started_on: '2019-06-01', retention_instrument: d02, instrument_ends_on: '' }),
  row('assoc:D-03', 'dental.associate', { provider_ref: 'D-03', provider_role: 'associate', site: 'Elm Ave', started_on: '2021-01-15', retention_instrument: 'employment_agreement', instrument_ends_on: '2028-06-30' }),
];

const compliance = (overrides: Record<string, Record<string, string>> = {}) =>
  ['D-01', 'D-02', 'D-03'].map((ref) =>
    row(`comp:${ref}`, 'dental.dentist_compliance', { provider_ref: ref, state: 'Oregon (synthetic)', malpractice_cover: 'yes', malpractice_ends_on: '2027-06-30', board_actions: 'none', board_checked_on: '2026-09-15', ...overrides[ref] }),
  );

const REGIME = row('regime:or', 'structure.regime', {
  state: 'Oregon (synthetic)',
  regulator: 'State dental board (synthetic)',
  lay_ownership: 'prohibited',
  licensed_only: 'patient_records; clinical_decisions; clinical_staff; ownership',
  fee_splitting: 'restricted',
  source: 'Regulatory memo §3.1 (synthetic)',
});
const structure = (overrides: { recordsHeldBy?: string; feeBasis?: string; state?: string } = {}) => [
  row('s:1', 'structure.item', { item_ref: 'S-001', item: 'Practice ownership', kind: 'ownership', held_by: 'licensed', state: 'Oregon (synthetic)' }),
  row('s:2', 'structure.item', { item_ref: 'S-002', item: 'Patient records', kind: 'patient_records', held_by: overrides.recordsHeldBy ?? 'licensed', state: 'Oregon (synthetic)' }),
  row('s:3', 'structure.item', { item_ref: 'S-003', item: 'Dental equipment and fit-out', kind: 'asset', held_by: 'management', state: 'Oregon (synthetic)' }),
  row('s:4', 'structure.item', { item_ref: 'S-004', item: 'Front-desk and billing staff', kind: 'non_clinical_staff', held_by: 'management', state: 'Oregon (synthetic)' }),
  row('s:5', 'structure.item', { item_ref: 'S-005', item: 'Lease, 12 Harbor St', kind: 'lease', held_by: 'management', state: overrides.state ?? 'Oregon (synthetic)' }),
  row('s:6', 'structure.item', { item_ref: 'S-006', item: 'Dental services agreement', kind: 'services_agreement', held_by: 'management', state: 'Oregon (synthetic)', fee_basis: overrides.feeBasis ?? 'cost_plus', notes: 'Services agreement §4.2' }),
];

/** The P&L by year (stated years): collections as revenue, lab fees and supplies a steady share of production. */
function pnl(): PackRuleEvidence[] {
  return YEARS.slice(0, 4).flatMap((year) => {
    const gross = new D(300000).times(new D('1.06').pow(Number(year) - 2022)).times(12);
    const revenue = gross.times(new D(1).minus(WRITE_OFF[Number(year) - 2022] as string));
    const line = (account: string, kind: string, amount: InstanceType<typeof D>) => row(`pnl:${account}:${year}`, 'finance.pnl_line', { account, line_kind: kind, month: year, amount: money(amount) });
    return [line('Patient revenue', 'REVENUE', revenue), line('Dental laboratory fees', 'COGS', gross.times('0.06')), line('Dental supplies', 'COGS', gross.times('0.05')), line('Rent and occupancy', 'OPEX', new D(360000))];
  });
}

const harborview = (options: { d02?: string } = {}) => [...production(), ...collections(), ...patientBase(), ...associates(options.d02 ?? 'none'), ...compliance(), REGIME, ...structure(), ...pnl()];
const ids = (proposals: readonly { evidenceIds: readonly string[] }[]) => proposals.flatMap((proposal) => proposal.evidenceIds);

describe('dental practice variant (T-210): Harborview Dental Partners, the planted defects', () => {
  const evidence = harborview();

  it('(a) gross production grows while collections lag: the write-off rate rising every year, citing every import year', () => {
    const [found, ...rest] = DENTAL_WRITE_OFF_TREND.detect({ evidence, pages: [] });
    expect(rest).toEqual([]);
    expect(found?.direction).toBe(-1);
    expect(found?.title).toBe('Write-off and adjustment rate rising every year, FY2022–FY2025');
    // Every figure named by the year it was imported for.
    expect(found?.description).toContain('FY2022 30.0%, FY2023 33.0%, FY2024 36.0%, FY2025 39.0%');
    expect(found?.description).toMatch(/collections/i);
    // And every one of those years is cited, not the first year's rows alone.
    const cited = new Set((found?.evidenceIds ?? []).map((id) => id.split(':')[1]?.slice(0, 4)));
    expect([...cited].sort()).toEqual(['2022', '2023', '2024', '2025']);
  });

  it('(b) one associate produces ~45% of the practice with no retention instrument', () => {
    const found = DENTAL_ASSOCIATE_CONCENTRATION.detect({ evidence, pages: [] });
    expect(found).toHaveLength(1);
    expect(found[0]?.title).toMatch(/^One associate produces 45\.\d% of the practice, with no retention instrument in force: D-02$/);
    expect(found[0]?.severity).toBe('HIGH');
    expect(found[0]?.description).toContain('with the practice 7.3 years (since 2019-06-01)');
    expect(found[0]?.description).toContain('no retention instrument');
    expect(found[0]?.evidenceIds).toContain('assoc:D-02');
    // A retention instrument in force clears it; one that ends within twelve months does not.
    expect(DENTAL_ASSOCIATE_CONCENTRATION.detect({ evidence: harborview({ d02: 'employment_agreement' }), pages: [] })).toEqual([]);
    const ending = harborview({ d02: 'employment_agreement' }).map((entry) => (entry.id === 'assoc:D-02' ? row(entry.id, entry.evidenceType, { ...entry.canonical, instrument_ends_on: '2027-03-31' }) : entry));
    expect(DENTAL_ASSOCIATE_CONCENTRATION.detect({ evidence: ending, pages: [] })[0]?.description).toContain('ends within twelve months');
  });

  it('(c) the hygiene recall rate declines across the imported years', () => {
    const found = DENTAL_RECALL_TREND.detect({ evidence, pages: [] });
    expect(found).toHaveLength(1);
    expect(found[0]?.title).toBe('Hygiene recall rate falling every year, FY2022–FY2025');
    expect(found[0]?.description).toContain('FY2022 78.0%, FY2023 74.0%, FY2024 70.0%, FY2025 66.0%');
  });

  it('nothing else drafts on the clean evidence', () => {
    expect(DENTAL_FEE_SCHEDULE_CONCENTRATION.detect({ evidence, pages: [] })).toEqual([]);
    expect(DENTAL_ACTIVE_PATIENTS_TREND.detect({ evidence, pages: [] })).toEqual([]);
    expect(DENTAL_COMPLIANCE_RULE.detect({ evidence, pages: [] })).toEqual([]);
    expect(STRUCTURE_ACROSS_THE_LINE.detect({ evidence, pages: [] })).toEqual([]);
    expect(STRUCTURE_FEE_BASIS.detect({ evidence, pages: [] })).toEqual([]);
    expect(STRUCTURE_EVIDENCE_GAPS.detect({ evidence, pages: [] })).toEqual([]);
    // Across every dental rule: exactly the three planted defects, each cited, and stable on a re-run.
    const all = DENTAL_RULES.flatMap((rule) => rule.detect({ evidence, pages: [] }).map((proposal) => ({ rule: rule.id, ...proposal })));
    expect(all.map((proposal) => proposal.rule)).toEqual(['dental-writeoff-trend', 'dental-associate-concentration', 'dental-recall-trend']);
    for (const proposal of all) expect(proposal.evidenceIds.length).toBeGreaterThan(0);
    const again = DENTAL_RULES.flatMap((rule) => rule.detect({ evidence, pages: [] }).map((proposal) => proposal.key));
    expect(again).toEqual(all.map((proposal) => proposal.key));
  });

  it('the dental rules are the clinics pack’s, so the findings module finds them by id', () => {
    for (const rule of DENTAL_RULES) expect(CLINICS_RULES).toContain(rule);
  });
});

describe('dental PPO, patient base and compliance checks (T-210)', () => {
  it('one PPO plan carrying 35% or more of collections is a fee-schedule concentration', () => {
    const concentrated: [string, string, string][] = [['Coastal Dental PPO (synthetic)', 'ppo', '0.55'], ['Fee for service', 'fee_for_service', '0.45']];
    const found = DENTAL_FEE_SCHEDULE_CONCENTRATION.detect({ evidence: collections(concentrated), pages: [] });
    expect(found).toHaveLength(1);
    expect(found[0]?.title).toBe('55.0% of collections depend on one PPO fee schedule: Coastal Dental PPO (synthetic)');
    expect(found[0]?.severity).toBe('HIGH');
  });

  it('active patients falling every year is a trend finding', () => {
    const shrinking = patientBase().map((entry) => row(entry.id, entry.evidenceType, { ...entry.canonical, active_patients: String(4000 - 200 * yearIndex(entry.canonical['month'] ?? '')) }));
    const found = DENTAL_ACTIVE_PATIENTS_TREND.detect({ evidence: shrinking, pages: [] });
    expect(found[0]?.title).toBe('Active patients (seen within 18 months) falling every year, FY2022–FY2025');
  });

  it('a dentist without cover in force, a board action and a dentist with no record are each drafted', () => {
    const evidence = [
      ...production(),
      ...associates('none'),
      ...compliance({ 'D-02': { malpractice_cover: 'yes', malpractice_ends_on: '2026-06-30' }, 'D-03': { board_actions: 'public_action' } }).filter((entry) => entry.canonical['provider_ref'] !== 'D-01'),
    ];
    const found = DENTAL_COMPLIANCE_RULE.detect({ evidence, pages: [] });
    expect(found.map((proposal) => [proposal.title, proposal.direction])).toEqual([
      ['No malpractice or board record for 1 dentist', 0],
      ['D-02 has no malpractice cover in force at 2026-09-30', -1],
      ['D-03: a public state dental board action', -1],
    ]);
  });
});

describe('two-entity structure evidence (T-210)', () => {
  it('an item the regime reserves to the licensed practice, held by the services company, is drafted per state, citing both registers', () => {
    const evidence = [REGIME, ...structure({ recordsHeldBy: 'management' })];
    const found = STRUCTURE_ACROSS_THE_LINE.detect({ evidence, pages: [] });
    expect(found).toHaveLength(1);
    expect(found[0]?.title).toBe('1 item the services company holds in Oregon (synthetic) must sit with the licensed practice');
    expect(found[0]?.description).toContain('Regulatory memo §3.1 (synthetic)');
    expect(found[0]?.evidenceIds).toEqual(['s:2', 'regime:or']);
  });

  it('a fee measured on collections where fee splitting is restricted is drafted; a cost-plus fee is not', () => {
    const found = STRUCTURE_FEE_BASIS.detect({ evidence: [REGIME, ...structure({ feeBasis: 'percent_of_collections' })], pages: [] });
    expect(found.map((proposal) => [proposal.severity, proposal.evidenceIds])).toEqual([['MEDIUM', ['s:6', 'regime:or']]]);
    expect(STRUCTURE_FEE_BASIS.detect({ evidence: [REGIME, ...structure()], pages: [] })).toEqual([]);
  });

  it('a state with no regime on file, and no services agreement, are gaps to close — never a guess at the law', () => {
    const found = STRUCTURE_EVIDENCE_GAPS.detect({ evidence: [REGIME, ...structure({ state: 'Nevada (synthetic)' }).filter((entry) => entry.id !== 's:6')], pages: [] });
    expect(found.map((proposal) => [proposal.title, proposal.direction])).toEqual([
      ['No ownership regime on file for Nevada (synthetic)', 0],
      ['No services agreement between the entities in the structure register', 0],
    ]);
    // A state with no regime is never read as permitting anything.
    expect(STRUCTURE_ACROSS_THE_LINE.detect({ evidence: structure({ recordsHeldBy: 'management' }), pages: [] })).toEqual([]);
  });
});

describe('dental figures and history (T-210)', () => {
  const evidence = harborview();

  it('production by provider is recomputed over the trailing twelve months', () => {
    const window = trailingWindow(evidence, 'dental.production_month');
    expect([window?.from, window?.to, window?.missing]).toEqual(['2025-10', '2026-09', []]);
    const shares = providerShares(window as NonNullable<typeof window>);
    expect(shares.providers[0]?.providerRef).toBe('D-02');
    expect(ids([{ evidenceIds: shares.providers[0]?.rows.map((entry) => entry.id) ?? [] }])).toHaveLength(12);
  });

  it('a dental pact’s figures and history; a clinic without the module is unchanged', () => {
    const plain = CLINICS_METRICS_CALCULATOR.compute({ currency: 'USD', evidence });
    expect(plain.metrics.some((metric) => metric.key.startsWith('dental_'))).toBe(false);
    const report = CLINICS_METRICS_CALCULATOR.compute({ currency: 'USD', evidence, packModules: ['DENTAL'] });
    const value = (key: string) => report.metrics.find((metric) => metric.key === key)?.value;
    // Production-weighted across the window: October to December 2025 at 39%, January to September 2026 at 41%.
    const [late2025, in2026] = [new D('1.06').pow(3).times(3), new D('1.06').pow(4).times(9)];
    expect(value('dental_write_off_rate')).toBe(late2025.times('0.39').plus(in2026.times('0.41')).div(late2025.plus(in2026)).toFixed(4));
    expect(value('dental_ppo_share')).toBe('0.7000');
    expect(value('dental_medicaid_share')).toBe('0.1000');
    expect(value('dental_top_fee_schedule_share')).toBe('0.3000');
    expect(value('dental_recall_rate')).toBe('0.6450');
    expect(value('dental_active_patients')).toBe(String(3 * Number(new D(4000).times(new D('1.01').pow(4)).toFixed(0))));
    expect(value('dental_new_patients_per_month')).toBe('126.0');
    expect(value('dental_clinical_cost_share')).toBe('0.1100');
    expect(value('structure_management_items')).toBe('4');
    expect(value('structure_licensed_items')).toBe('2');
    // The owner/associate split across the years, side by side.
    const rows = report.history?.rows ?? [];
    // Five years expected: FY2021 is not imported, so it is asked for, never filled in.
    expect(report.history?.years).toEqual(['FY2021', 'FY2022', 'FY2023', 'FY2024', 'FY2025']);
    expect(report.history?.coverage.find((entry) => entry.key === 'drivers')?.missing).toEqual(['FY2021']);
    expect(rows.find((entry) => entry.key === 'owner_production_share')?.values).toEqual([null, '0.3000', '0.2700', '0.2400', '0.2100']);
    expect(rows.find((entry) => entry.key === 'associate_production_share')?.values).toEqual([null, '0.4500', '0.4800', '0.5100', '0.5400']);
    expect(rows.find((entry) => entry.key === 'production_per_operatory')?.values[1]).toBe(new D(3600000).div(18).toFixed(2));
    expect(report.metrics.find((metric) => metric.key === 'dental_recall_rate')?.history?.map((year) => year.value)).toEqual([null, '0.7800', '0.7400', '0.7000', '0.6600']);
  });

  it('a missing import names what fills it', () => {
    const report = CLINICS_METRICS_CALCULATOR.compute({ currency: 'USD', evidence: production(), packModules: ['DENTAL'] });
    expect(report.metrics.find((metric) => metric.key === 'dental_recall_rate')?.needs).toEqual(['DENTAL_PATIENT_BASE']);
    expect(report.metrics.find((metric) => metric.key === 'structure_management_items')?.needs).toEqual(['STRUCTURE_REGISTER']);
  });
});
