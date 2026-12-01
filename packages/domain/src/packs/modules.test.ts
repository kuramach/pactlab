import { describe, expect, it } from 'vitest';
import { IMPORT_TARGET_DEFINITIONS } from '../imports/targets';
import { sourcesFor } from '../pacts/catalog';
import { sectionApplies } from '../pacts/sections';
import { activeModules, modulesOffered, packWithModules, PACK_MODULES } from './modules';
import { PACKS, packFor } from './registry';

describe('pack modules (T-199)', () => {
  it('off, a pharma pact reads its pack exactly as the registry has it', () => {
    expect(packWithModules('PHARMA_BIOTECH', [])).toBe(PACKS.PHARMA_BIOTECH);
    expect(sourcesFor('PHARMA_BIOTECH', []).sources.map((source) => source.kind)).toEqual(sourcesFor('PHARMA_BIOTECH').sources.map((source) => source.kind));
    expect(sectionApplies('/engineering', { companyType: 'PHARMA_BIOTECH', initiatedBy: 'BUYER' })).toBe(false);
  });

  it('on, the AI-platform module adds its two imports, its checks and the Software & SaaS code sources by reference', () => {
    const pack = packWithModules('PHARMA_BIOTECH', ['AI_PLATFORM']);
    expect(pack.importTargets).toEqual([...PACKS.PHARMA_BIOTECH.importTargets, 'PHARMA_DATASET_REGISTER', 'PHARMA_MODEL_REGISTER']);
    expect(pack.findingRules.slice(0, PACKS.PHARMA_BIOTECH.findingRules.length)).toEqual(PACKS.PHARMA_BIOTECH.findingRules);
    expect(pack.findingRules.slice(PACKS.PHARMA_BIOTECH.findingRules.length)).toEqual(PACK_MODULES.AI_PLATFORM.findingRules);
    expect(pack.metricCalculator).toBe('pharma-pipeline');
    // The same source definitions Software & SaaS reads, never a copy.
    const code = sourcesFor('PHARMA_BIOTECH', ['AI_PLATFORM']).sources.filter((source) => source.kind === 'CODE' || source.kind === 'DELIVERY');
    expect(code).toEqual(sourcesFor('SOFTWARE_SAAS').sources.filter((source) => source.kind === 'CODE' || source.kind === 'DELIVERY'));
    expect(sectionApplies('/engineering', { companyType: 'PHARMA_BIOTECH', initiatedBy: 'BUYER', packModules: ['AI_PLATFORM'] })).toBe(true);
  });

  it('a module applies only to the packs that offer it; anything else stored is ignored', () => {
    expect(modulesOffered('PHARMA_BIOTECH').map((module) => module.id)).toEqual(['AI_PLATFORM']);
    expect(modulesOffered('SMALL_CLINICS').map((module) => module.id)).toEqual(['DENTAL']);
    expect(activeModules('PHARMA_BIOTECH', ['DENTAL'])).toEqual([]);
    expect(modulesOffered('SOFTWARE_SAAS')).toEqual([]);
    expect(modulesOffered(null)).toEqual([]);
    expect(activeModules('HOSPITALS', ['AI_PLATFORM'])).toEqual([]);
    expect(activeModules('PHARMA_BIOTECH', ['AI_PLATFORM', 'SOMETHING_ELSE'])).toEqual(['AI_PLATFORM']);
    expect(packWithModules('HOSPITALS', ['AI_PLATFORM'])).toBe(packFor('HOSPITALS'));
  });

  it('the registers hold metadata only, refuse people columns, and name people by pseudonymous reference', () => {
    const datasets = IMPORT_TARGET_DEFINITIONS.PHARMA_DATASET_REGISTER;
    const models = IMPORT_TARGET_DEFINITIONS.PHARMA_MODEL_REGISTER;
    expect([datasets.people, models.people]).toEqual(['NONE', 'PSEUDONYMOUS']);
    expect(datasets.refusesPeopleColumns && models.refusesPeopleColumns).toBe(true);
    // No field carries the data itself: no sequence, structure, SMILES or file contents.
    for (const field of [...datasets.fields, ...models.fields]) expect(field.name).not.toMatch(/sequence|structure_data|smiles|inchi|content|payload|file/i);
    expect(models.fields.find((field) => field.name === 'licence_source')?.hint).toMatch(/official/);
  });
});

describe('the dental practice variant of small clinics (T-210)', () => {
  it('off, a clinic reads its pack exactly as the registry has it; on, the dental imports, checks and documents join it', () => {
    expect(packWithModules('SMALL_CLINICS', [])).toBe(PACKS.SMALL_CLINICS);
    const pack = packWithModules('SMALL_CLINICS', ['DENTAL']);
    expect(pack.importTargets).toEqual([...PACKS.SMALL_CLINICS.importTargets, ...PACK_MODULES.DENTAL.importTargets]);
    expect(pack.findingRules).toEqual([...PACKS.SMALL_CLINICS.findingRules, ...PACK_MODULES.DENTAL.findingRules]);
    expect(pack.documentCategories).toEqual([...(PACKS.SMALL_CLINICS.documentCategories ?? []), 'SERVICES_AGREEMENT', 'OWNERSHIP_MEMO', 'MALPRACTICE_CERTIFICATE', 'BOARD_LOOKUP']);
    // The clinics P&L trend and history run as they are: the variant reuses them, never copies them.
    expect(pack.findingRules).toEqual(expect.arrayContaining(['clinics-pnl-trend', 'clinics-pnl-margin-drift', 'clinics-pnl-expense-outpacing']));
    expect(pack.metricCalculator).toBe('clinics-practice');
    expect(sourcesFor('SMALL_CLINICS', ['DENTAL']).sources.map((source) => source.kind)).toEqual(sourcesFor('SMALL_CLINICS').sources.map((source) => source.kind));
    // The ownership regime imports before the structure register it is read against.
    expect(PACK_MODULES.DENTAL.importTargets.indexOf('STRUCTURE_OWNERSHIP_REGIME')).toBeLessThan(PACK_MODULES.DENTAL.importTargets.indexOf('STRUCTURE_REGISTER'));
  });

  it('every dental register refuses people columns and names people by pseudonymous reference only', () => {
    for (const target of PACK_MODULES.DENTAL.importTargets) {
      const definition = IMPORT_TARGET_DEFINITIONS[target];
      expect(definition.refusesPeopleColumns).toBe(true);
      for (const field of definition.fields) expect(field.name).not.toMatch(/name$|salary|compensation|pay_|wage|bonus|patient_id/i);
    }
    expect(['DENTAL_PRODUCTION', 'DENTAL_ASSOCIATES', 'DENTAL_COMPLIANCE'].map((target) => IMPORT_TARGET_DEFINITIONS[target as 'DENTAL_PRODUCTION'].people)).toEqual(['PSEUDONYMOUS', 'PSEUDONYMOUS', 'PSEUDONYMOUS']);
    // What the law requires is the register's, as counsel states it, with its source: never inferred.
    expect(IMPORT_TARGET_DEFINITIONS.STRUCTURE_OWNERSHIP_REGIME.fields.find((field) => field.name === 'source')).toMatchObject({ required: true });
  });
});

describe('metadata-only registers refuse data content (T-199, rule 5)', () => {
  it('a sequence, a SMILES string or a structure column is refused, naming the place, never the value', async () => {
    const { dataContentProblems } = await import('../imports/targets');
    const register = IMPORT_TARGET_DEFINITIONS.PHARMA_DATASET_REGISTER;
    const header = ['dataset_id', 'name', 'licence', 'notes'];
    const clean = [['DS-01', 'Kinase assay results', 'CC-BY-NC-4.0', 'Proprietary (company-owned)'], ['DS-02', 'Structures', 'Apache-2.0', 'https://example.test/LICENSE?v=2']];
    expect(dataContentProblems(register, header, clean)).toEqual([]);
    const sequence = 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAQ';
    const smiles = 'CC(=O)Oc1ccccc1C(=O)O';
    const problems = dataContentProblems(register, [...header, 'smiles'], [['DS-03', 'Leak', 'MIT', sequence, smiles]]);
    expect(problems).toHaveLength(3);
    expect(problems.join(' ')).not.toContain(sequence);
    expect(problems.join(' ')).not.toContain(smiles);
    expect(problems[1]).toBe('Row 2, column "notes" holds what looks like a sequence or a compound. Remove it: this register holds metadata only.');
    // Every other target is untouched.
    expect(dataContentProblems(IMPORT_TARGET_DEFINITIONS.PHARMA_PIPELINE, ['notes'], [[sequence]])).toEqual([]);
  });
});
