import { describe, expect, it } from 'vitest';
import { expectedInputs, intakeChecklist } from '../intake/checklist';
import { rinseGaps } from '../rinse/readiness';
import {
  applyLenses,
  companyTypesWithLenses,
  enabledLensIds,
  lensesFor,
  lensesOffered,
  lensHelp,
  lensOfRule,
  lensSelectionStamp,
  PACK_LENSES,
  resolveLensSelection,
  type LensRegistry,
  type PackLensDefinition,
} from './lenses';
import { PACKS } from './registry';

/** A test-only lens over test-only rules: no pre-existing pack rule is retrofitted as a lens. */
const TEST_LENS: PackLensDefinition = {
  id: 'energy.test',
  version: 3,
  companyType: 'ENERGY_GENERATION',
  title: 'Test lens',
  appliesWhen: 'When testing.',
  introduction: 'Checks the test structure.',
  example: 'Your deal is a test.',
  evidenceAsked: 'The test term sheet.',
  whenOn: 'The test rule runs.',
  defaultOn: false,
  available: true,
  findingRules: ['energy-test-lens-rule'],
  evidenceTypes: ['energy.test_structure'],
  importTargets: ['FINANCIAL_PNL'],
  documentCategories: ['POWER_PURCHASE_AGREEMENT', 'OFFERING_PPM'],
};
/** The test lens alone, so the selection tests read one lens whatever the real registry offers. */
const REGISTRY: LensRegistry = { [TEST_LENS.id]: TEST_LENS };
const choice = (enabled: boolean, origin: 'CREATION' | 'OVERRIDE' = 'OVERRIDE') => ({ lensId: TEST_LENS.id, enabled, origin, reason: origin === 'OVERRIDE' ? 'The exit changed' : null, setBy: 'u', setAt: '2026-12-01T00:00:00.000Z' });

describe('pack lenses (T-218)', () => {
  it('registers energy.abs once, with its help, offered now its rules have shipped (T-217)', () => {
    const abs = PACK_LENSES['energy.abs'];
    expect(abs?.companyType).toBe('ENERGY_GENERATION');
    expect(abs?.example).toMatch(/securitization/);
    expect(lensesFor('ENERGY_GENERATION').map((lens) => lens.id)).toContain('energy.abs');
    // A lens is offered only when something runs under it.
    expect(abs?.available).toBe(abs?.findingRules.length !== 0);
    expect(abs).toMatchObject({ available: true, defaultOn: false, importTargets: ['ENERGY_ABS_STRUCTURE', 'ENERGY_HEDGES'], documentCategories: ['ABS_TERM_SHEET', 'HEDGE_CONFIRMATION'] });
    expect(abs?.findingRules).toEqual(['energy-abs-pdp-eligibility', 'energy-abs-advance-rate', 'energy-abs-coverage', 'energy-abs-concentration', 'energy-abs-hedge-cover']);
    expect(lensesOffered('ENERGY_GENERATION')).toEqual(lensesFor('ENERGY_GENERATION').filter((lens) => lens.available));
    expect(lensesOffered('SOFTWARE_SAAS')).toEqual([]);
    expect(lensesOffered(null)).toEqual([]);
    expect(companyTypesWithLenses(REGISTRY)).toEqual(['ENERGY_GENERATION']);
  });

  it('every lens is fully described and belongs to a pack; its rules are not the pack’s core rules', () => {
    for (const lens of Object.values(PACK_LENSES)) {
      expect(lens.id.startsWith(`${PACKS[lens.companyType].slug.split('-')[0]}.`)).toBe(true);
      for (const field of [lens.title, lens.appliesWhen, lens.introduction, lens.example, lens.evidenceAsked, lens.whenOn]) expect(field.trim().length).toBeGreaterThan(5);
      for (const rule of lens.findingRules) expect(PACKS[lens.companyType].findingRules).not.toContain(rule);
      if (lens.available) expect(lens.findingRules.length).toBeGreaterThan(0);
    }
  });

  it('resolves pact choice over the organization default over the platform default', () => {
    const base = { companyType: 'ENERGY_GENERATION' as const, registry: REGISTRY };
    expect(resolveLensSelection({ ...base, orgDefaults: [], choices: [] })).toEqual([expect.objectContaining({ lensId: TEST_LENS.id, enabled: false, source: 'PLATFORM_DEFAULT', defaultEnabled: false })]);
    const org = [{ companyType: 'ENERGY_GENERATION', lensId: TEST_LENS.id, enabled: true }];
    expect(resolveLensSelection({ ...base, orgDefaults: org, choices: [] })[0]).toMatchObject({ enabled: true, source: 'ORG_DEFAULT' });
    expect(resolveLensSelection({ ...base, orgDefaults: org, choices: [choice(false)] })[0]).toMatchObject({ enabled: false, source: 'PACT_OVERRIDE', defaultEnabled: true });
    expect(resolveLensSelection({ ...base, orgDefaults: [], choices: [choice(true, 'CREATION')] })[0]).toMatchObject({ enabled: true, source: 'PACT_CREATION' });
    // Another company type's default never applies.
    expect(resolveLensSelection({ ...base, orgDefaults: [{ companyType: 'HOTELS', lensId: TEST_LENS.id, enabled: true }], choices: [] })[0]).toMatchObject({ enabled: false });
    expect(resolveLensSelection({ companyType: 'HOTELS', orgDefaults: org, choices: [choice(true)], registry: REGISTRY })).toEqual([]);
  });

  it('stamps the exact selection a run ran under', () => {
    const selection = resolveLensSelection({ companyType: 'ENERGY_GENERATION', orgDefaults: [], choices: [choice(true)], registry: REGISTRY });
    expect(lensSelectionStamp(selection)).toEqual({ lenses: [{ id: TEST_LENS.id, version: 3, enabled: true, source: 'PACT_OVERRIDE' }] });
    expect(enabledLensIds(selection)).toEqual([TEST_LENS.id]);
  });

  it('off is silent: no rules, no imports, no checklist or Rinse demand; on adds them after the core', () => {
    const pack = PACKS.ENERGY_GENERATION;
    const off = applyLenses(pack, 'ENERGY_GENERATION', [], REGISTRY);
    expect(off).toBe(pack);
    const on = applyLenses(pack, 'ENERGY_GENERATION', [TEST_LENS.id], REGISTRY);
    expect(on.findingRules).toEqual([...pack.findingRules, 'energy-test-lens-rule']);
    expect(on.importTargets).toEqual([...pack.importTargets, 'FINANCIAL_PNL']);
    expect(on.documentCategories).toEqual([...(pack.documentCategories ?? []), 'OFFERING_PPM']);
    // Intake's checklist and the Rinse gap list read the same pack: off, neither asks for the lens's evidence.
    const ids = (p: typeof pack) => expectedInputs(p).map((input) => `${input.id}:${input.need}`);
    expect(ids(off)).not.toContain('OFFERING_PPM:REQUIRED');
    expect(ids(off)).not.toContain('FINANCIAL_PNL:REQUIRED');
    expect(ids(on)).toEqual(expect.arrayContaining(['OFFERING_PPM:REQUIRED', 'FINANCIAL_PNL:REQUIRED']));
    expect(intakeChecklist(off, [], []).filter((item) => item.state === 'MISSING' && item.need === 'REQUIRED').map((item) => item.id)).not.toContain('OFFERING_PPM');
    expect(rinseGaps(off, [], []).map((gap) => gap.input)).not.toContain('FINANCIAL_PNL');
    expect(rinseGaps(on, [], []).map((gap) => gap.input)).toContain('FINANCIAL_PNL');
  });

  it('energy.abs off is silent; on, it asks for the term sheet and the hedge confirmations (T-217)', () => {
    const pack = PACKS.ENERGY_GENERATION;
    expect(applyLenses(pack, 'ENERGY_GENERATION', [])).toBe(pack);
    const on = applyLenses(pack, 'ENERGY_GENERATION', ['energy.abs']);
    expect(on.importTargets).toEqual([...pack.importTargets, 'ENERGY_ABS_STRUCTURE', 'ENERGY_HEDGES']);
    const missing = (p: typeof pack) => intakeChecklist(p, [], []).filter((item) => item.state === 'MISSING').map((item) => item.id);
    for (const id of ['ABS_TERM_SHEET', 'HEDGE_CONFIRMATION', 'ENERGY_ABS_STRUCTURE', 'ENERGY_HEDGES']) expect(missing(pack)).not.toContain(id);
    expect(missing(on)).toEqual(expect.arrayContaining(['ABS_TERM_SHEET', 'HEDGE_CONFIRMATION']));
    expect(rinseGaps(pack, [], []).map((gap) => gap.input)).not.toContain('ABS_TERM_SHEET');
    expect(lensOfRule('energy-abs-hedge-cover')?.id).toBe('energy.abs');
  });

  it('multifamily.build-to-rent: off is silent on an apartment pact; on, it asks for the register, commitments and agreements (T-241)', () => {
    const btr = PACK_LENSES['multifamily.build-to-rent'];
    expect(btr).toMatchObject({ companyType: 'MULTIFAMILY', available: true, defaultOn: false });
    expect(btr?.appliesWhen).toMatch(/build-to-rent community/);
    expect(lensesOffered('MULTIFAMILY').map((lens) => lens.id)).toEqual(['multifamily.build-to-rent']);
    // A variant inside MULTIFAMILY, never another company type's.
    expect(lensesOffered('MULTIFAMILY_SYNDICATION')).toEqual([]);
    const pack = PACKS.MULTIFAMILY;
    expect(applyLenses(pack, 'MULTIFAMILY', [])).toBe(pack);
    const on = applyLenses(pack, 'MULTIFAMILY', ['multifamily.build-to-rent']);
    expect(on.importTargets).toEqual([...pack.importTargets, 'MULTIFAMILY_BTR_HOMES', 'MULTIFAMILY_BTR_EXPENSES', 'MULTIFAMILY_FORWARD_COMMITMENTS', 'MULTIFAMILY_BTR_PRO_FORMA']);
    expect(on.findingRules.slice(pack.findingRules.length)).toEqual(btr?.findingRules);
    const missing = (p: typeof pack) => intakeChecklist(p, [], []).filter((item) => item.state === 'MISSING').map((item) => item.id);
    for (const id of ['FORWARD_PURCHASE_AGREEMENT', 'BUILDER_AGREEMENT', 'MULTIFAMILY_BTR_HOMES', 'MULTIFAMILY_FORWARD_COMMITMENTS']) expect(missing(pack)).not.toContain(id);
    expect(missing(on)).toEqual(expect.arrayContaining(['FORWARD_PURCHASE_AGREEMENT', 'BUILDER_AGREEMENT', 'MULTIFAMILY_BTR_HOMES', 'MULTIFAMILY_FORWARD_COMMITMENTS']));
    expect(rinseGaps(pack, [], []).map((gap) => gap.input)).not.toContain('FORWARD_PURCHASE_AGREEMENT');
    expect(lensOfRule('multifamily-btr-absorption')?.id).toBe('multifamily.build-to-rent');
  });

  it('a lens never applies to another company type, nor while unavailable', () => {
    expect(applyLenses(PACKS.HOTELS, 'HOTELS', [TEST_LENS.id], REGISTRY)).toBe(PACKS.HOTELS);
    const unavailable = { ...REGISTRY, [TEST_LENS.id]: { ...TEST_LENS, available: false } };
    expect(applyLenses(PACKS.ENERGY_GENERATION, 'ENERGY_GENERATION', [TEST_LENS.id], unavailable)).toBe(PACKS.ENERGY_GENERATION);
  });

  it('the help every surface renders is the registry’s own words', () => {
    expect(lensHelp(TEST_LENS)).toEqual({ id: 'energy.test', version: 3, companyType: 'ENERGY_GENERATION', title: 'Test lens', appliesWhen: 'When testing.', introduction: 'Checks the test structure.', example: 'Your deal is a test.', evidenceAsked: 'The test term sheet.', whenOn: 'The test rule runs.' });
    expect(lensOfRule('energy-test-lens-rule', REGISTRY)?.id).toBe(TEST_LENS.id);
    expect(lensOfRule('energy-aro-shortfall', REGISTRY)).toBeNull();
  });
});
