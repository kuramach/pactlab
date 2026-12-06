import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { MULTIFAMILY_ASSUMABLE_DEBT, type PackRuleEvidence, type PackRulePage } from '@pactlab/calculations';
import { defaultDirectionFor, REALESTATE_LOAN_TERMS_EVIDENCE_TYPE } from '@pactlab/connectors';
import { applyMapping, IMPORT_TARGET_DEFINITIONS, PACK_LENSES, parseCsv, suggestFields, type ImportMapping } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The assumable-debt lens's outcomes map to findings through VALUATION_DIRECTION_MAP (T-239), run over both demo
 * variants: each proposal named by its signal on `realestate.loan_terms` and proposing the map's default direction.
 * The lens drafts exactly the README's assumable-debt findings on each folder.
 */
const SIGNAL_OF = (key: string) =>
  key.startsWith('premium-unsupported:')
    ? 'assumption-premium-unsupported'
    : key.startsWith('premium-supported:')
      ? 'assumption-premium-supported'
      : key.startsWith('consent:')
        ? 'assumption-consent-missing'
        : key.startsWith('approval:')
          ? 'assumption-approval-timeline'
          : key === 'loan-documents-missing'
            ? 'loan-documents-missing'
            : 'new-debt-quote-missing';

describe('the assumable-debt lens and the valuation direction map (T-239)', () => {
  let out = '';
  const load = (variant: string) => {
    const dir = join(out, 'multifamily', 'USD', variant);
    const definition = IMPORT_TARGET_DEFINITIONS.REALESTATE_LOAN_TERMS;
    const csv = parseCsv(readFileSync(join(dir, definition.fileName), 'utf8'));
    const mapping: ImportMapping = { target: 'REALESTATE_LOAN_TERMS', fields: suggestFields(definition, csv.header, {}), dateFormat: 'YYYY-MM-DD', numberFormat: 'DOT_DECIMAL', amountUnit: 'MAJOR', negateAmounts: false };
    const evidence: PackRuleEvidence[] = applyMapping(csv, mapping, 'pack', definition).rows.map((row) => ({ id: `loan:${row.row}`, evidenceType: definition.evidenceType, sourceRecordId: `loan:${row.row}`, canonical: row.canonical }));
    const pages: PackRulePage[] = [];
    readdirSync(join(dir, 'documents'))
      .filter((name) => name.endsWith('.md'))
      .sort()
      .forEach((file, index) =>
        readFileSync(join(dir, 'documents', file), 'utf8')
          .split(/^---page---$/m)
          .forEach((text, page) => pages.push({ documentId: `0190f000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`, pageNumber: page + 1, text })),
      );
    return { evidence, pages, readme: readFileSync(join(dir, 'README.md'), 'utf8') };
  };

  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'pactlab-assumable-directions-'));
    const run = spawnSync('python3', [resolve(import.meta.dirname, '../../../../scripts/demo-data/generate.py'), out], { encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`generate.py failed: ${run.stderr}`);
  }, 60_000);
  afterAll(() => {
    if (out) rmSync(out, { recursive: true, force: true });
  });

  it('the lens names its rule and evidence type, and every map entry for it exists', () => {
    expect(PACK_LENSES['multifamily.assumable-debt']).toMatchObject({ findingRules: [MULTIFAMILY_ASSUMABLE_DEBT.id], evidenceTypes: [REALESTATE_LOAN_TERMS_EVIDENCE_TYPE] });
    for (const signal of ['assumption-premium-unsupported', 'assumption-premium-supported', 'assumption-consent-missing', 'assumption-approval-timeline', 'loan-documents-missing', 'new-debt-quote-missing']) {
      expect(defaultDirectionFor(REALESTATE_LOAN_TERMS_EVIDENCE_TYPE, signal), signal).not.toBeNull();
    }
  });

  it.each(['assumable-debt', 'assumable-debt-clean'])('every outcome on %s proposes the map’s direction, and the drafts are the README’s', (variant) => {
    const { evidence, pages, readme } = load(variant);
    const proposals = MULTIFAMILY_ASSUMABLE_DEBT.detect({ evidence, pages });
    expect(proposals.length).toBeGreaterThan(0);
    for (const proposal of proposals) expect(defaultDirectionFor(REALESTATE_LOAN_TERMS_EVIDENCE_TYPE, SIGNAL_OF(proposal.key)), proposal.key).toBe(proposal.direction);
    const listed = [...readme.matchAll(/^ {3}\d+\. \*\*(.+?)\*\* — /gm)].map((match) => match[1]);
    for (const proposal of proposals) expect(listed, proposal.title).toContain(proposal.title);
  });
});
