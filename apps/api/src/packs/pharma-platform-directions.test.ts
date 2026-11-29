import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PHARMA_PLATFORM_RULES, type PackRuleEvidence, type PackRulePage, type PackRuleProposal } from '@pactlab/calculations';
import {
  CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE,
  defaultDirectionFor,
  DOCUMENT_FINDING_EVIDENCE_TYPE,
  INVOICE_LINE_EVIDENCE_TYPE,
  PHARMA_DATASET_EVIDENCE_TYPE,
  PHARMA_MODEL_EVIDENCE_TYPE,
} from '@pactlab/connectors';
import { applyMapping, IMPORT_TARGET_DEFINITIONS, PACK_MODULES, packWithModules, parseCsv, suggestFields, type ImportMapping } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const LICENCE: Readonly<Record<string, string>> = {
  non_commercial: 'model-licence-non-commercial',
  share_alike: 'model-licence-share-alike',
  attribution: 'model-licence-attribution',
  not_recorded: 'model-licence-unrecorded',
  unrecognised: 'model-licence-unrecorded',
  unsourced: 'model-licence-unsourced',
};
const RIGHTS: Readonly<Record<string, string>> = { 'non-commercial': 'dataset-non-commercial', unclear: 'dataset-rights-unclear', 'agreement-restricts': 'partner-agreement-restricts', 'no-consent': 'human-data-no-consent' };

/** Every AI-platform rule outcome named by its evidence type and signal in VALUATION_DIRECTION_MAP (T-199). */
const SIGNALS: Readonly<Record<string, (key: string) => readonly [string, string]>> = {
  'pharma-platform-data-rights': (key) => [PHARMA_DATASET_EVIDENCE_TYPE, RIGHTS[key.split(':').pop() ?? ''] ?? ''],
  'pharma-platform-provenance': (key) => (key.startsWith('dataset:') ? [PHARMA_DATASET_EVIDENCE_TYPE, 'dataset-no-provenance'] : [PHARMA_MODEL_EVIDENCE_TYPE, 'model-no-provenance']),
  'pharma-platform-validation': (key) => [PHARMA_MODEL_EVIDENCE_TYPE, key.endsWith(':short') ? 'ai-claim-short' : 'ai-claim-unverified'],
  'pharma-platform-model-licence': (key) => [PHARMA_MODEL_EVIDENCE_TYPE, LICENCE[key.split(':').pop() ?? ''] ?? ''],
  'pharma-platform-key-people': (key) => (key === 'platform:code-concentration' ? [CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE, 'platform-code-concentration'] : [PHARMA_MODEL_EVIDENCE_TYPE, 'model-lead-concentration']),
  'pharma-platform-compute': () => [DOCUMENT_FINDING_EVIDENCE_TYPE, 'compute-ending-in-hold'],
  'pharma-platform-partner-concentration': () => [INVOICE_LINE_EVIDENCE_TYPE, 'platform-partner-concentration'],
};
const RULES = new Map(PHARMA_PLATFORM_RULES.map((rule) => [rule.id, rule]));

/** Synthetic outcomes the demo leaves clear on purpose, so every signal is checked against the map. */
const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });
const EXTRA: PackRuleEvidence[] = [
  row('x-ds-1', 'pharma.dataset', { dataset_id: 'X-1', name: 'Unclear set', kind: 'omics', source: '', owner: '', commercial_use: '', human_subjects: 'yes' }),
  row('x-ds-2', 'pharma.dataset', { dataset_id: 'X-2', name: 'Partner set', kind: 'omics', source: 'partner', owner: 'P (synthetic)', commercial_use: 'yes' }),
  row('x-m-1', 'pharma.model', { model_id: 'XM-1', name: 'Xnet', purpose: 'ADMET', commercial: 'yes', training_datasets: 'X-1; X-2', weights: 'third_party', weights_licence: 'CC-BY-NC-4.0', licence_source: 'https://example.test/LICENSE', owner: '' }),
  row('x-m-2', 'pharma.model', { model_id: 'XM-2', name: 'Ynet', purpose: 'ADMET', weights: 'third_party', weights_licence: 'GPL-3.0', licence_source: 'https://example.test/LICENSE', owner: 'Y', claim: 'AI-designed' }),
  row('x-m-3', 'pharma.model', { model_id: 'XM-3', name: 'Znet', purpose: 'ADMET', weights: 'third_party', weights_licence: 'CC-BY-4.0', owner: 'Z' }),
  row('x-m-4', 'pharma.model', { model_id: 'XM-4', name: 'Wnet', purpose: 'ADMET', weights: 'third_party', weights_licence: 'CC-BY-4.0', licence_source: 'https://example.test/LICENSE', owner: 'W' }),
  row('x-m-5', 'pharma.model', { model_id: 'XM-5', name: 'Vnet', purpose: 'ADMET', weights: 'third_party', weights_licence: '', owner: 'V' }),
  row('x-l-1', 'billing.invoice_line', { customer_name: 'Q — platform collaboration', amount: '9000000', currency: 'USD', period_start: '2026-09-01' }),
];
const EXTRA_PAGES: PackRulePage[] = [
  { documentId: '0190f000-0000-7000-8000-0000000000aa', pageNumber: 1, text: 'Partner data agreement (synthetic). The Partner set may be used solely for internal research purposes.' },
  { documentId: '0190f000-0000-7000-8000-0000000000ab', pageNumber: 1, text: 'Cloud terms (synthetic). The GPU compute credits expire on 30 June 2028.' },
];

describe('pharma AI-platform rules and the valuation direction map (T-199)', () => {
  let out = '';
  let evidence: PackRuleEvidence[] = [];
  let pages: PackRulePage[] = [];

  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'pactlab-pharma-platform-directions-'));
    const run = spawnSync('python3', [resolve(import.meta.dirname, '../../../../scripts/demo-data/generate.py'), out], { encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`generate.py failed: ${run.stderr}`);
    const dir = join(out, 'pharma-biotech', 'USD', 'ai-platform');
    for (const target of packWithModules('PHARMA_BIOTECH', ['AI_PLATFORM']).importTargets) {
      const definition = IMPORT_TARGET_DEFINITIONS[target];
      const csv = parseCsv(readFileSync(join(dir, definition.fileName), 'utf8'));
      const mapping: ImportMapping = { target, fields: suggestFields(definition, csv.header, {}), dateFormat: 'YYYY-MM-DD', numberFormat: 'DOT_DECIMAL', amountUnit: 'MAJOR', negateAmounts: false };
      for (const entry of applyMapping(csv, mapping, target === 'BILLING_INVOICE_LINE' ? 'billing' : 'pack', definition).rows) evidence.push({ id: `${target}:${entry.row}`, evidenceType: definition.evidenceType, sourceRecordId: `${target}:${entry.row}`, canonical: entry.canonical });
    }
    // The code, as the GitHub connector aggregates the recorded snapshot: commits per contributor per month.
    const snapshot = JSON.parse(readFileSync(join(dir, 'repository-snapshot.json'), 'utf8')) as { commits: { authorIdentity: string; authoredAt: string }[] };
    const buckets = new Map<string, number>();
    for (const commit of snapshot.commits) buckets.set(`${commit.authorIdentity}|${commit.authoredAt.slice(0, 7)}`, (buckets.get(`${commit.authorIdentity}|${commit.authoredAt.slice(0, 7)}`) ?? 0) + 1);
    for (const [key, commits] of buckets) {
      const [contributorKey = '', month = ''] = key.split('|');
      evidence.push({ id: `code:${key}`, evidenceType: CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE, sourceRecordId: key, canonical: { contributorKey, month, commits: String(commits), lookbackMonths: '24' } });
    }
    let index = 0;
    for (const file of readdirSync(join(dir, 'documents')).filter((name) => name.endsWith('.md')).sort()) {
      index += 1;
      const documentId = `0190f000-0000-7000-8000-${String(index).padStart(12, '0')}`;
      readFileSync(join(dir, 'documents', file), 'utf8')
        .split(/^---page---$/m)
        .forEach((text, page) => pages.push({ documentId, pageNumber: page + 1, text }));
    }
  }, 60_000);
  afterAll(() => {
    if (out) rmSync(out, { recursive: true, force: true });
    evidence = [];
    pages = [];
  });

  const outcomes = (input: readonly PackRuleEvidence[], read: readonly PackRulePage[]) => {
    const seen = new Set<string>();
    for (const id of PACK_MODULES.AI_PLATFORM.findingRules) {
      const rule = RULES.get(id);
      expect(rule, id).toBeDefined();
      const signalOf = SIGNALS[id];
      expect(signalOf, id).toBeDefined();
      for (const proposal of (rule?.detect({ evidence: input, pages: rule.readsDocuments ? read : [] }) ?? []) as PackRuleProposal[]) {
        const [type, signal] = signalOf?.(proposal.key) ?? ['', ''];
        seen.add(`${id}:${signal}`);
        expect(defaultDirectionFor(type, signal), `${id} ${proposal.key}`).toBe(proposal.direction);
      }
    }
    return seen;
  };

  it('the demo’s planted outcomes propose the direction the map gives their signals', () => {
    const seen = outcomes(evidence, pages);
    expect([...seen].sort()).toEqual(['pharma-platform-data-rights:dataset-non-commercial', 'pharma-platform-key-people:model-lead-concentration', 'pharma-platform-key-people:platform-code-concentration', 'pharma-platform-validation:ai-claim-short']);
  });

  it('every other outcome does too', () => {
    const seen = outcomes([...evidence, ...EXTRA], [...pages, ...EXTRA_PAGES]);
    for (const signal of [
      'pharma-platform-data-rights:dataset-rights-unclear',
      'pharma-platform-data-rights:partner-agreement-restricts',
      'pharma-platform-data-rights:human-data-no-consent',
      'pharma-platform-provenance:dataset-no-provenance',
      'pharma-platform-provenance:model-no-provenance',
      'pharma-platform-validation:ai-claim-unverified',
      'pharma-platform-model-licence:model-licence-non-commercial',
      'pharma-platform-model-licence:model-licence-share-alike',
      'pharma-platform-model-licence:model-licence-attribution',
      'pharma-platform-model-licence:model-licence-unrecorded',
      'pharma-platform-model-licence:model-licence-unsourced',
      'pharma-platform-compute:compute-ending-in-hold',
      'pharma-platform-partner-concentration:platform-partner-concentration',
    ]) {
      expect(seen, signal).toContain(signal);
    }
  });
});
