import { describe, expect, it } from 'vitest';
import { expectedInputs, intakeChecklist } from '../intake/checklist';
import { categoriesForPack } from '../intake/categories';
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
const REGISTRY: LensRegistry = { ...PACK_LENSES, [TEST_LENS.id]: TEST_LENS };
const choice = (enabled: boolean, origin: 'CREATION' | 'OVERRIDE' = 'OVERRIDE') => ({ lensId: TEST_LENS.id, enabled, origin, reason: origin === 'OVERRIDE' ? 'The exit changed' : null, setBy: 'u', setAt: '2026-12-01T00:00:00.000Z' });

describe('pack lenses (T-218)', () => {
  it('registers energy.abs once, with its help, but offers it only when its rules ship', () => {
    const abs = PACK_LENSES['energy.abs'];
    expect(abs?.companyType).toBe('ENERGY_GENERATION');
    expect(abs?.example).toMatch(/securitization/);
    expect(lensesFor('ENERGY_GENERATION').map((lens) => lens.id)).toContain('energy.abs');
    // Nothing would run under it yet, so it is never offered.
    expect(abs?.available).toBe(abs?.findingRules.length !== 0);
    expect(lensesOffered('ENERGY_GENERATION')).toEqual(lensesFor('ENERGY_GENERATION').filter((lens) => lens.available));
    expect(lensesOffered('SOFTWARE_SAAS')).toEqual([]);
    expect(lensesOffered(null)).toEqual([]);
    expect(companyTypesWithLenses(REGISTRY)).toEqual(['MULTIFAMILY', 'ENERGY_GENERATION']);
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

  it('the shared loan terms are importable on both real-estate packs and demanded only by the assumable-debt lens (T-239)', () => {
    const lens = PACK_LENSES['multifamily.assumable-debt'];
    expect(lens).toMatchObject({ companyType: 'MULTIFAMILY', available: true, findingRules: ['multifamily-assumable-debt'], importTargets: ['REALESTATE_LOAN_TERMS'] });
    expect(lens?.appliesWhen).toBe('The offering price assumes the buyer takes over the seller’s existing loan instead of placing new debt.');
    for (const type of ['MULTIFAMILY', 'COMMERCIAL_PROPERTY'] as const) {
      expect(PACKS[type].importableTargets).toContain('REALESTATE_LOAN_TERMS');
      expect(PACKS[type].importTargets).not.toContain('REALESTATE_LOAN_TERMS');
      expect(categoriesForPack(PACKS[type]).map((category) => category.id)).toContain('REALESTATE_LOAN_TERMS');
      expect(expectedInputs(PACKS[type]).map((input) => input.id)).not.toContain('REALESTATE_LOAN_TERMS');
      expect(rinseGaps(PACKS[type], [], []).map((gap) => gap.input)).not.toContain('REALESTATE_LOAN_TERMS');
    }
    const off = applyLenses(PACKS.MULTIFAMILY, 'MULTIFAMILY', []);
    const on = applyLenses(PACKS.MULTIFAMILY, 'MULTIFAMILY', ['multifamily.assumable-debt']);
    expect(off.findingRules).not.toContain('multifamily-assumable-debt');
    expect(on.findingRules).toContain('multifamily-assumable-debt');
    expect(expectedInputs(on)).toContainEqual({ id: 'REALESTATE_LOAN_TERMS', need: 'REQUIRED' });
    expect(rinseGaps(on, [], []).map((gap) => gap.input)).toContain('REALESTATE_LOAN_TERMS');
    // Commercial property offers the layer without a lens on it yet (T-245, T-246 add their checks).
    expect(lensesOffered('COMMERCIAL_PROPERTY')).toEqual([]);
  });
});
