import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DENTAL_RULES, type PackRuleEvidence } from '@pactlab/calculations';
import {
  defaultDirectionFor,
  DENTAL_COLLECTIONS_MONTH_EVIDENCE_TYPE,
  DENTAL_COMPLIANCE_EVIDENCE_TYPE,
  DENTAL_PATIENT_MONTH_EVIDENCE_TYPE,
  DENTAL_PRODUCTION_MONTH_EVIDENCE_TYPE,
  DRIVER_TREND_SIGNAL,
  STRUCTURE_ITEM_EVIDENCE_TYPE,
} from '@pactlab/connectors';
import { applyMapping, IMPORT_TARGET_DEFINITIONS, PACK_MODULES, PACKS, parseCsv, suggestFields, type ImportMapping } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Every dental and structure rule outcome named by its evidence type and signal in VALUATION_DIRECTION_MAP (T-210b). */
const SIGNALS: Readonly<Record<string, (key: string) => readonly [string, string]>> = {
  'dental-writeoff-trend': () => [DENTAL_COLLECTIONS_MONTH_EVIDENCE_TYPE, DRIVER_TREND_SIGNAL],
  'dental-fee-schedule-concentration': () => [DENTAL_COLLECTIONS_MONTH_EVIDENCE_TYPE, 'fee-schedule-concentration'],
  'dental-associate-concentration': () => [DENTAL_PRODUCTION_MONTH_EVIDENCE_TYPE, 'associate-concentration'],
  'dental-recall-trend': () => [DENTAL_PATIENT_MONTH_EVIDENCE_TYPE, DRIVER_TREND_SIGNAL],
  'dental-active-patients-trend': () => [DENTAL_PATIENT_MONTH_EVIDENCE_TYPE, DRIVER_TREND_SIGNAL],
  'dental-compliance': (key) => [DENTAL_COMPLIANCE_EVIDENCE_TYPE, key.startsWith('no-record:') ? 'compliance-record-missing' : key.includes(':no-cover:') ? 'no-malpractice-cover' : 'board-action'],
  'structure-across-the-line': () => [STRUCTURE_ITEM_EVIDENCE_TYPE, 'across-the-line'],
  'structure-fee-basis': () => [STRUCTURE_ITEM_EVIDENCE_TYPE, 'fee-basis'],
  'structure-evidence-gaps': () => [STRUCTURE_ITEM_EVIDENCE_TYPE, 'structure-gap'],
};
const RULES = new Map(DENTAL_RULES.map((rule) => [rule.id, rule]));

/**
 * The demo's evidence with every clean outcome turned: one PPO plan carrying the collections, the patient base
 * shrinking, a dentist uncovered, one under a pending board action and one with no record, records on the wrong
 * side of the line, a share-of-collections fee, and an item in a state with no regime on file.
 */
function turned(evidence: readonly PackRuleEvidence[]): PackRuleEvidence[] {
  const set = (row: PackRuleEvidence, canonical: Record<string, string>): PackRuleEvidence => ({ ...row, canonical: { ...row.canonical, ...canonical } });
  const out = evidence.flatMap((row): PackRuleEvidence[] => {
    const field = (name: string) => row.canonical[name] ?? '';
    if (row.evidenceType === DENTAL_COLLECTIONS_MONTH_EVIDENCE_TYPE && field('payer_class') === 'ppo') return [set(row, { payer: 'Coastal Dental PPO (synthetic)' })];
    if (row.evidenceType === DENTAL_PATIENT_MONTH_EVIDENCE_TYPE) return [set(row, { active_patients: String(Math.round(6000 * 0.9 ** (Number(field('month').slice(0, 4)) - 2021))) })];
    if (row.evidenceType === DENTAL_COMPLIANCE_EVIDENCE_TYPE) {
      if (field('provider_ref') === 'D-01') return [set(row, { malpractice_cover: 'no' })];
      if (field('provider_ref') === 'D-02') return [set(row, { board_actions: 'pending' })];
      return [];
    }
    if (row.evidenceType === STRUCTURE_ITEM_EVIDENCE_TYPE) {
      if (field('kind') === 'patient_records') return [set(row, { held_by: 'management' })];
      if (field('kind') === 'services_agreement') return [set(row, { fee_basis: 'percent_of_collections' })];
    }
    return [row];
  });
  const elsewhere = { id: 'x-s-1', evidenceType: STRUCTURE_ITEM_EVIDENCE_TYPE, sourceRecordId: 'x-s-1', canonical: { item_ref: 'S-901', item: 'Equipment (synthetic)', kind: 'asset', held_by: 'management', state: 'Nowhere (synthetic)' } };
  return [...out, elsewhere];
}

describe('dental and structure rules and the valuation direction map (T-210b)', () => {
  let out = '';
  let evidence: PackRuleEvidence[] = [];

  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'pactlab-clinics-dental-directions-'));
    const run = spawnSync('python3', [resolve(import.meta.dirname, '../../../../scripts/demo-data/generate.py'), out], { encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`generate.py failed: ${run.stderr}`);
    const dir = join(out, 'small-clinics', 'USD', 'dental');
    for (const target of PACK_MODULES.DENTAL.importTargets) {
      const definition = IMPORT_TARGET_DEFINITIONS[target];
      const csv = parseCsv(readFileSync(join(dir, definition.fileName), 'utf8'));
      const mapping: ImportMapping = { target, fields: suggestFields(definition, csv.header, {}), dateFormat: 'YYYY-MM-DD', numberFormat: 'DOT_DECIMAL', amountUnit: 'MAJOR', negateAmounts: false };
      for (const entry of applyMapping(csv, mapping, 'pack', definition).rows) evidence.push({ id: `${target}:${entry.row}`, evidenceType: definition.evidenceType, sourceRecordId: `${target}:${entry.row}`, canonical: entry.canonical });
    }
  }, 60_000);
  afterAll(() => {
    if (out) rmSync(out, { recursive: true, force: true });
    evidence = [];
  });

  const outcomes = (input: readonly PackRuleEvidence[]) => {
    const seen = new Set<string>();
    for (const id of PACK_MODULES.DENTAL.findingRules) {
      const rule = RULES.get(id);
      expect(rule, id).toBeDefined();
      const signalOf = SIGNALS[id];
      expect(signalOf, id).toBeDefined();
      for (const proposal of rule?.detect({ evidence: input, pages: [] }) ?? []) {
        const [type, signal] = signalOf?.(proposal.key) ?? ['', ''];
        seen.add(`${id}:${signal}`);
        expect(defaultDirectionFor(type, signal), `${id} ${proposal.key}`).toBe(proposal.direction);
      }
    }
    return seen;
  };

  it('the module’s rules are the clinics pack’s to run, and none is listed twice', () => {
    expect(PACK_MODULES.DENTAL.packs).toEqual(['SMALL_CLINICS']);
    for (const id of PACK_MODULES.DENTAL.findingRules) expect(PACKS.SMALL_CLINICS.findingRules, id).not.toContain(id);
  });

  it('the demo’s planted outcomes propose the direction the map gives their signals', () => {
    expect([...outcomes(evidence)].sort()).toEqual(['dental-associate-concentration:associate-concentration', `dental-recall-trend:${DRIVER_TREND_SIGNAL}`, `dental-writeoff-trend:${DRIVER_TREND_SIGNAL}`]);
  });

  it('every other outcome does too', () => {
    const seen = outcomes(turned(evidence));
    for (const signal of [
      'dental-fee-schedule-concentration:fee-schedule-concentration',
      `dental-active-patients-trend:${DRIVER_TREND_SIGNAL}`,
      'dental-compliance:no-malpractice-cover',
      'dental-compliance:board-action',
      'dental-compliance:compliance-record-missing',
      'structure-across-the-line:across-the-line',
      'structure-fee-basis:fee-basis',
      'structure-evidence-gaps:structure-gap',
    ]) {
      expect(seen, signal).toContain(signal);
    }
  });
});
