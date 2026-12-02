import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { LAW_METRICS_CALCULATOR, LAW_RULES, type PackRuleEvidence, type PackRulePage } from '@pactlab/calculations';
import {
  defaultDirectionFor,
  DOCUMENT_FINDING_EVIDENCE_TYPE,
  LAW_AGEING_BAND_EVIDENCE_TYPE,
  LAW_BILLING_MONTH_EVIDENCE_TYPE,
  LAW_CONFLICT_HIT_EVIDENCE_TYPE,
  LAW_ENTITY_ITEM_EVIDENCE_TYPE,
  LAW_PANEL_RATE_EVIDENCE_TYPE,
  LAW_PARTNER_EVIDENCE_TYPE,
  LAW_TRUST_RECONCILIATION_EVIDENCE_TYPE,
  PNL_LINE_EVIDENCE_TYPE,
  STRUCTURE_ITEM_EVIDENCE_TYPE,
} from '@pactlab/connectors';
import { applyMapping, IMPORT_TARGET_DEFINITIONS, PACKS, parseCsv, suggestFields, type ImportMapping } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The law firm pack over its generated demo firm (T-209): every rule outcome proposes the direction
 * VALUATION_DIRECTION_MAP gives its signal; the rules draft exactly the README's findings; each planted defect is
 * found with its citations; and trend findings cite rows from every year they state.
 */
const SIGNALS: Readonly<Record<string, (key: string, proposal: { direction: number }) => readonly [string, string] | null>> = {
  // One structure pattern (T-210c): the record and the MSA's term cite the shared register; the legacy entity-map
  // outcomes (a pact that imported the map before) keep their own signals.
  'law-structure-record': (key) => (key.startsWith('register:') ? [STRUCTURE_ITEM_EVIDENCE_TYPE, 'structure-record'] : [LAW_ENTITY_ITEM_EVIDENCE_TYPE, 'structure-record']),
  'structure-across-the-line': () => [STRUCTURE_ITEM_EVIDENCE_TYPE, 'across-the-line'],
  'structure-fee-basis': () => [STRUCTURE_ITEM_EVIDENCE_TYPE, 'fee-basis'],
  'structure-evidence-gaps': () => [STRUCTURE_ITEM_EVIDENCE_TYPE, 'structure-gap'],
  'law-structure-leakage': () => [LAW_ENTITY_ITEM_EVIDENCE_TYPE, 'practice-on-mso-side'],
  'law-msa-terms': (key) => (key.startsWith('fee:') ? [LAW_ENTITY_ITEM_EVIDENCE_TYPE, 'msa-fee-on-legal-fees'] : [STRUCTURE_ITEM_EVIDENCE_TYPE, 'msa-terminable']),
  'law-realization-trend': () => [LAW_BILLING_MONTH_EVIDENCE_TYPE, 'realization-falling'],
  'law-collection-trend': () => [LAW_BILLING_MONTH_EVIDENCE_TYPE, 'driver-trend'],
  'law-ageing-drift': () => [LAW_AGEING_BAND_EVIDENCE_TYPE, 'ageing-drift'],
  'law-fee-mix': () => [LAW_BILLING_MONTH_EVIDENCE_TYPE, 'fee-mix'],
  'law-panel-concentration': () => [LAW_BILLING_MONTH_EVIDENCE_TYPE, 'panel-concentration'],
  'law-panel-rates': (key) => [LAW_PANEL_RATE_EVIDENCE_TYPE, key.includes(':cut:') ? 'panel-rate-cut' : 'panel-rate-flat'],
  'law-origination-concentration': () => [LAW_BILLING_MONTH_EVIDENCE_TYPE, 'origination-concentration'],
  'law-rainmaker-retention': () => [LAW_BILLING_MONTH_EVIDENCE_TYPE, 'retention-rests-on-covenant'],
  'law-conflicts': () => [LAW_CONFLICT_HIT_EVIDENCE_TYPE, 'unresolved-adverse-matter'],
  'law-trust-reconciliation': () => [LAW_TRUST_RECONCILIATION_EVIDENCE_TYPE, 'reconciliation-gap'],
  'law-malpractice-coverage': () => [DOCUMENT_FINDING_EVIDENCE_TYPE, 'malpractice-tail-missing'],
  'law-bar-standing': (_key, proposal) => [LAW_PARTNER_EVIDENCE_TYPE, proposal.direction === -1 ? 'bar-suspended' : 'bar-record'],
  'law-pnl-trend': () => [PNL_LINE_EVIDENCE_TYPE, 'trend'],
  'law-pnl-margin-drift': () => [PNL_LINE_EVIDENCE_TYPE, 'margin-drift'],
  'law-pnl-expense-outpacing': () => [PNL_LINE_EVIDENCE_TYPE, 'expense-outpacing'],
  'law-recent-run': () => [PNL_LINE_EVIDENCE_TYPE, 'recent-run'],
};

describe('law firm rules over the demo firm (T-209, T-210c)', () => {
  let out = '';
  let evidence: PackRuleEvidence[] = [];
  let pages: PackRulePage[] = [];
  const detect = () => LAW_RULES.flatMap((rule) => rule.detect({ evidence, pages: rule.readsDocuments ? pages : [] }).map((proposal) => ({ rule: rule.id, ...proposal })));

  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'pactlab-law-firm-'));
    const run = spawnSync('python3', [resolve(import.meta.dirname, '../../../../scripts/demo-data/generate.py'), out], { encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`generate.py failed: ${run.stderr}`);
    const dir = join(out, 'law-firm', 'USD');
    for (const target of PACKS.LAW_FIRM.importTargets) {
      const definition = IMPORT_TARGET_DEFINITIONS[target];
      const csv = parseCsv(readFileSync(join(dir, definition.fileName === 'invoice-lines.csv' ? 'invoice-lines.csv' : definition.fileName), 'utf8'));
      const mapping: ImportMapping = { target, fields: suggestFields(definition, csv.header, {}), dateFormat: 'YYYY-MM-DD', numberFormat: 'DOT_DECIMAL', amountUnit: 'MAJOR', negateAmounts: false };
      for (const row of applyMapping(csv, mapping, target === 'BILLING_INVOICE_LINE' ? 'billing' : 'pack', definition).rows) {
        evidence.push({ id: `${target}:${row.row}`, evidenceType: definition.evidenceType, sourceRecordId: `${target}:${row.row}`, canonical: row.canonical });
      }
    }
    // The P&L, by year, as the import reads it (years across; line kinds as a person confirms them).
    const [header = '', ...lines] = readFileSync(join(dir, 'pnl.csv'), 'utf8').trim().split('\n');
    const years = header.split(',').slice(1).map((year) => year.replace(/^FY/, ''));
    for (const line of lines) {
      const [account = '', ...amounts] = line.split(',');
      const kind = /revenue/i.test(account) ? 'REVENUE' : /^cost of/i.test(account) ? 'COGS' : 'OPEX';
      amounts.forEach((amount, index) => evidence.push({ id: `pnl:${account}:${years[index]}`, evidenceType: PNL_LINE_EVIDENCE_TYPE, sourceRecordId: `${account}|${years[index]}`, canonical: { account, month: years[index] ?? '', amount, line_kind: kind, currency: 'USD' } }));
    }
    let documentIndex = 0;
    for (const file of readdirSync(join(dir, 'documents')).filter((name) => name.endsWith('.md')).sort()) {
      documentIndex += 1;
      const documentId = `0190f000-0000-7000-8000-${String(documentIndex).padStart(12, '0')}`;
      readFileSync(join(dir, 'documents', file), 'utf8')
        .split(/^---page---$/m)
        .forEach((text, index) => pages.push({ documentId, pageNumber: index + 1, text }));
    }
  }, 60_000);
  afterAll(() => {
    if (out) rmSync(out, { recursive: true, force: true });
    evidence = [];
    pages = [];
  });

  it('every rule outcome proposes the direction the map gives its signal', () => {
    const seen = new Set<string>();
    for (const proposal of detect()) {
      const signal = SIGNALS[proposal.rule]?.(proposal.key, proposal);
      expect(signal, proposal.rule).toBeDefined();
      if (!signal) continue;
      seen.add(`${proposal.rule}:${signal[1]}`);
      expect(defaultDirectionFor(signal[0], signal[1]), `${proposal.rule} ${proposal.key}`).toBe(proposal.direction);
    }
    for (const rule of LAW_RULES) expect(SIGNALS[rule.id], rule.id).toBeDefined();
    // Every rule family the brief names is exercised by the demo firm.
    for (const outcome of [
      'law-structure-record:structure-record',
      'structure-across-the-line:across-the-line',
      'structure-fee-basis:fee-basis',
      'law-realization-trend:realization-falling',
      'law-fee-mix:fee-mix',
      'law-panel-concentration:panel-concentration',
      'law-origination-concentration:origination-concentration',
      'law-rainmaker-retention:retention-rests-on-covenant',
      'law-conflicts:unresolved-adverse-matter',
      'law-trust-reconciliation:reconciliation-gap',
      'law-malpractice-coverage:malpractice-tail-missing',
      'law-bar-standing:bar-record',
      'law-pnl-trend:trend',
    ]) {
      expect(seen, outcome).toContain(outcome);
    }
  });

  it('the rules draft exactly the README’s findings from the demo data', () => {
    const titles = detect().map((proposal) => proposal.title);
    const readme = readFileSync(join(out, 'law-firm', 'USD', 'README.md'), 'utf8');
    const listed = [...(readme.split('You should see exactly these')[1]?.split('\n3. ')[0] ?? '').matchAll(/^ {3}\d+\. \*\*(.+?)\*\* — /gm)].map((match) => match[1]);
    expect(titles.sort()).toEqual(listed.sort());
  });

  it('finds each planted defect with its citations', () => {
    const found = detect();
    const realization = found.find((proposal) => proposal.rule === 'law-realization-trend');
    expect(realization?.title).toBe('Revenue growing while realization falls, FY2022–FY2025');
    expect(realization?.direction).toBe(-1);
    // Trend findings cite rows from every year they state (Kumar, 2026-11-30).
    const yearsCited = new Set(evidence.filter((row) => realization?.evidenceIds.includes(row.id)).map((row) => (row.canonical['month'] ?? '').slice(0, 4)));
    expect([...yearsCited].sort()).toEqual(['2022', '2023', '2024', '2025']);
    for (const year of ['FY2022', 'FY2023', 'FY2024', 'FY2025']) expect(realization?.description).toContain(year);

    const origination = found.find((proposal) => proposal.rule === 'law-origination-concentration');
    expect(origination?.description).toContain('Both are 60 or over');
    const retention = found.filter((proposal) => proposal.rule === 'law-rainmaker-retention');
    expect(retention.map((proposal) => proposal.title).sort()).toEqual(['Retention of O-01 rests on a non-compete', 'Retention of O-02 rests on a non-compete']);
    for (const proposal of retention) expect(proposal.evidenceIds.length).toBeGreaterThan(1);

    const trust = found.find((proposal) => proposal.rule === 'law-trust-reconciliation');
    expect(trust?.title).toBe('Trust account reconciliation gap: IOLTA-1, 3 months');
    expect(trust?.direction).toBe(0);
    expect(trust?.description).toContain('Not a clean pass');
    expect(trust?.evidenceIds).toHaveLength(3);

    // The structure drafts through the shared register, cited by both registers (T-210c): the Arizona office's fees on
    // the MSO side draw nothing, because counsel's regime says Arizona permits it; the legacy map rules draft nothing.
    const across = found.filter((proposal) => proposal.rule === 'structure-across-the-line');
    expect(across.map((proposal) => proposal.key)).toEqual(['ca:S-009']);
    const regimeRows = evidence.filter((row) => row.evidenceType === 'structure.regime');
    expect(across[0]?.evidenceIds).toContain(regimeRows.find((row) => row.canonical['state'] === 'CA')?.id);
    expect(found.find((proposal) => proposal.rule === 'structure-fee-basis')?.severity).toBe('HIGH');
    expect(found.filter((proposal) => proposal.rule === 'law-structure-leakage' || proposal.key.startsWith('fee:'))).toEqual([]);
    // Quotes are exact sentences of the pages, so the citation check can verify them.
    for (const proposal of found) for (const quote of proposal.quotes ?? []) expect(pages.some((page) => page.documentId === quote.documentId && page.text.replace(/\s+/g, ' ').includes(quote.quote))).toBe(true);
  });

  it('computes the practice figures with their coverage', () => {
    const report = LAW_METRICS_CALCULATOR.compute({ currency: 'USD', evidence });
    const value = (key: string) => report.metrics.find((metric) => metric.key === key)?.value;
    expect(Number(value('top_two_originators_share'))).toBeGreaterThan(0.5);
    expect(value('trust_months_unreconciled')).toBe('3');
    expect(value('open_adverse_conflicts')).toBe('1');
    expect(value('structure_items_across_the_line')).toBe('1');
    expect(value('offices_lay_ownership_barred')).toBe('2');
    expect(report.history?.years.slice(-4)).toEqual(['FY2022', 'FY2023', 'FY2024', 'FY2025']);
  });
});
