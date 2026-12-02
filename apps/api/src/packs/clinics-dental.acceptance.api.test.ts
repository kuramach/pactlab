import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, type AcceptanceDeal, acceptAndValue, type Body, HISTORY_YEARS as YEARS, type PackMetricsBody, startAcceptanceDeal } from './acceptance-kit';

type FindingView = {
  id: string;
  title: string;
  domain: string;
  version: number;
  direction: number | null;
  description: string;
  pricedRisk: { type: string; low: string; high: string; currency: string } | null;
  evidence: { evidenceItemId: string | null; documentCitation: { pageNumber: number; quote: string } | null }[];
};

/** Line kinds a person confirms for the demo P&L, as in the small clinics acceptance test. */
const lineKind = (account: string) => (/revenue/i.test(account) ? 'REVENUE' : /^cost of/i.test(account) ? 'COGS' : 'OPEX');
const DCF = {
  method: 'DCF',
  baseRevenue: '2800000',
  years: [1, 2, 3, 4, 5].map(() => ({ growth: '0.05', fcfMargin: '0.18' })),
  discountRate: '0.12',
  terminal: { kind: 'GORDON', growth: '0.02' },
};

/**
 * T-210b acceptance: pactlab-demo-data/small-clinics/<CURRENCY>/dental — Harborview Dental Partners, the dental
 * practice variant — loaded into a fresh small clinics pact with the Dental practice module on, through the real
 * APIs: billing, every clinics extract, the five dental imports, the ownership regime and structure registers, the
 * P&L by year and every document. The planted (a) write-offs creeping up every year while gross production grows,
 * (b) one associate at ~45% of production with no retention instrument and (c) hygiene recall falling across the
 * imported years surface as cited drafts beside the clinics pack's own, once; the trends cite every year they name;
 * accepted, they reach a valuation run as drags; the switch off leaves a clinics pact as it was.
 */
describe.each(ACCEPTANCE_CURRENCIES)('small clinics dental module acceptance (%s)', { timeout: 120_000 }, (currency) => {
  let deal: AcceptanceDeal;
  const findings = async () => (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[];
  const runRules = () => deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
  /** The import year (calendar) of each evidence row a finding cites. */
  const citedYears = async (finding: FindingView | undefined) => {
    const ids = (finding?.evidence ?? []).map((link) => link.evidenceItemId).filter((id): id is string => Boolean(id));
    const rows = await deal.ownerQuery(`SELECT evidence_type, canonical->>'month' AS month FROM evidence_items WHERE id = ANY($1::uuid[])`, [ids]);
    return { types: [...new Set(rows.rows.map((row) => String(row['evidence_type'])))], years: [...new Set(rows.rows.map((row) => String(row['month']).slice(0, 4)))].sort() };
  };

  beforeAll(async () => {
    // The associate register before production, as the README orders them: the associate check reads both (T-210d).
    deal = await startAcceptanceDeal('SMALL_CLINICS', currency, { variant: 'dental', packModules: ['DENTAL'], importFirst: ['DENTAL_ASSOCIATES'] });
    const csv = readFileSync(join(deal.folder, 'pnl.csv'), 'utf8');
    const uploaded = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=FINANCIAL_PNL&system=pactlab_standard&fileName=pnl.csv`, 'lead', csv);
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
    const accounts = csv.trim().split('\n').slice(1).map((row) => row.split(',')[0] ?? '');
    const mapping = { ...(uploaded.body['suggestedMapping'] as Body), lineKinds: Object.fromEntries(accounts.map((account) => [account, lineKind(account)])) };
    const imported = await deal.call('POST', `/v1/deals/${deal.dealId}/uploads/${uploaded.body['id'] as string}/import`, 'lead', { mapping });
    expect(imported.body, JSON.stringify(imported.body)).toMatchObject({ syncRun: { status: 'SUCCEEDED', recordsCreated: accounts.length * 5 } });
  }, 240_000);
  afterAll(async () => deal?.close());

  it('on: the pact offers the Dental practice module, switched on at creation and audited, and the dental imports join the clinics pack’s', async () => {
    const plan = await deal.call('GET', `/v1/deals/${deal.dealId}/source-plan`, 'lead');
    expect(plan.body['modules']).toEqual([expect.objectContaining({ id: 'DENTAL', label: 'Dental practice', on: true })]);
    const targets = ((await deal.call('GET', `/v1/deals/${deal.dealId}/import-targets`, 'lead')).body['items'] as { target: string }[]).map((target) => target.target);
    expect(targets).toEqual(expect.arrayContaining(['CLINICS_SERVICE_LINES', 'DENTAL_PRODUCTION', 'DENTAL_COLLECTIONS', 'DENTAL_PATIENT_BASE', 'DENTAL_ASSOCIATES', 'DENTAL_COMPLIANCE', 'STRUCTURE_OWNERSHIP_REGIME', 'STRUCTURE_REGISTER']));
    const audits = await deal.ownerQuery(`SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'deal.pack_modules_set'`, [deal.dealId]);
    expect(audits.rows[0]?.['n']).toBe(1);
  });

  it('every planted finding surfaces as a cited draft once; the trends cite every year they name; a re-run adds nothing', async () => {
    const run = await runRules();
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect(run.body).toMatchObject({ pack: 'SMALL_CLINICS', unresolvedQuotes: 0 });
    const ids = (run.body['rules'] as { id: string }[]).map((rule) => rule.id);
    expect(ids).toEqual(expect.arrayContaining(['dental-writeoff-trend', 'dental-associate-concentration', 'dental-recall-trend', 'structure-across-the-line', 'clinics-owner-dependence']));
    const promised = Number(/You should see exactly these (\d+) findings/.exec(deal.readme)?.[1]);
    expect(promised).toBe(13);
    expect(Number(run.body['created']) + Number(run.body['existing'])).toBe(promised);
    expect((await runRules()).body).toMatchObject({ created: 0, existing: promised });

    const all = await findings();
    const byTitle = Object.fromEntries(all.map((finding) => [finding.title, finding]));
    // The README's list is exactly what the checks draft, each once.
    const listed = [...(deal.readme.split('You should see exactly these')[1]?.split('\n3. ')[0] ?? '').matchAll(/^ {3}\d+\. \*\*(.+?)\*\* — /gm)].map((match) => match[1]);
    expect(listed.sort()).toEqual(all.map((finding) => finding.title).sort());

    // (a) Write-offs creeping up every year while gross production grows: cites the collections rows of every year it names.
    const writeOff = byTitle['Write-off and adjustment rate rising every year, FY2021–FY2025'];
    expect(writeOff).toMatchObject({ domain: 'FINANCIAL', direction: -1, pricedRisk: null });
    expect(writeOff?.description).toContain('FY2021 29.0%, FY2022 32.0%, FY2023 35.0%, FY2024 38.0%, FY2025 41.0%');
    expect(await citedYears(writeOff)).toEqual({ types: ['dental.collections_month'], years: [...YEARS] });

    // (b) One associate at ~45% of production with no retention instrument: the production rows and the register's row.
    const [, share] = deal.readme.match(/One associate produces ([0-9.]+%) of the practice/) ?? [];
    const associate = byTitle[`One associate produces ${share} of the practice, with no retention instrument in force: D-02`];
    expect(Number(share?.replace('%', ''))).toBeGreaterThan(44);
    expect(associate).toMatchObject({ domain: 'PEOPLE', direction: -1, pricedRisk: null });
    expect(associate?.description).toContain('the associate register records no retention instrument');
    expect((await citedYears(associate)).types.sort()).toEqual(['dental.associate', 'dental.production_month']);

    // (c) Hygiene recall falling across the imported years: the patient-base rows of every year.
    const recall = byTitle['Hygiene recall rate falling every year, FY2021–FY2025'];
    expect(recall).toMatchObject({ domain: 'COMMERCIAL', direction: -1 });
    expect(recall?.description).toContain('FY2021 80.0%, FY2022 77.0%, FY2023 74.0%, FY2024 71.0%, FY2025 68.0%');
    expect(await citedYears(recall)).toEqual({ types: ['dental.patient_month'], years: [...YEARS] });

    // The clinics pack's own planted findings are unchanged beside them; the clean dental and structure checks draft nothing.
    expect(byTitle['58.0% of visits come from one referral source: Harbourside Hospital orthopaedics (synthetic)']).toMatchObject({ direction: -1 });
    expect(all.some((finding) => /fee schedule|malpractice|board action|ownership regime|services agreement|across the line|Active patients/i.test(finding.title))).toBe(false);
    for (const finding of all) expect(finding.evidence.length, finding.title).toBeGreaterThan(0);
  });

  it('the dental figures sit after the clinics figures, decimal, with five years of the dental drivers', async () => {
    const report = (await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'lead')).body as unknown as PackMetricsBody;
    expect(report.calculator).toBe('clinics-practice');
    const value = (key: string) => report.metrics.find((metric) => metric.key === key)?.value;
    expect(value('collected')).not.toBeNull();
    expect(value('dental_gross_production')).toMatch(/^\d+\.\d{2}$/);
    expect(Number(value('dental_largest_associate_share'))).toBeGreaterThan(0.44);
    expect(Number(value('dental_top_fee_schedule_share'))).toBeLessThan(0.35);
    expect([value('structure_management_items'), value('structure_licensed_items')]).toEqual(['5', '5']);
    expect(report.history?.years).toEqual(YEARS.map((year) => `FY${year}`));
    const row = (key: string) => report.history?.rows.find((entry) => entry.key === key)?.values ?? [];
    expect(row('write_off_rate')).toEqual(['0.2900', '0.3200', '0.3500', '0.3800', '0.4100']);
    expect(row('recall_rate')).toEqual(['0.8000', '0.7700', '0.7400', '0.7100', '0.6800']);
  });

  it('accepted, the write-off trend and the associate reach a valuation run as drags the reviewer prices', async () => {
    const all = await findings();
    for (const finding of [all.find((entry) => entry.title.startsWith('Write-off and adjustment rate rising')), all.find((entry) => entry.title.startsWith('One associate produces'))]) {
      expect(finding?.direction).toBe(-1);
      const lines = await acceptAndValue(deal, { id: finding?.id ?? '', version: finding?.version ?? 1 }, {
        pricedRisk: { type: 'PRICE_REDUCTION', currency, low: '150000.00', high: '250000.00', basis: 'Reviewer’s haircut on collections (synthetic).' },
        assumptions: DCF,
      });
      expect(lines.find((line) => line.kind === 'FINDING_ADJUSTMENT')).toMatchObject({ findingId: finding?.id, amount: { amount: '-150000.00' } });
    }
  });

  it('off: a clinics pact without the module is unchanged, and the module is never offered to another pack', async () => {
    const plain = await deal.call('POST', '/v1/pacts', 'lead', {
      name: 'Plain clinics (synthetic)',
      baseCurrency: currency,
      buyer: { name: 'Alpha Capital', ownership: 'PRIVATE' },
      seller: { name: 'Plain clinics target (synthetic)', ownership: 'PRIVATE', companyType: 'SMALL_CLINICS' },
    });
    expect(plain.status, JSON.stringify(plain.body)).toBe(201);
    const id = plain.body['id'] as string;
    expect(plain.body['packModules']).toEqual([]);
    expect((await deal.call('GET', `/v1/deals/${id}/source-plan`, 'lead')).body['modules']).toEqual([expect.objectContaining({ id: 'DENTAL', on: false })]);
    const targets = ((await deal.call('GET', `/v1/deals/${id}/import-targets`, 'lead')).body['items'] as { target: string }[]).map((target) => target.target);
    expect(targets).not.toContain('DENTAL_PRODUCTION');
    const csv = readFileSync(join(deal.folder, 'dental-production.csv'), 'utf8');
    expect((await deal.upload(`/v1/deals/${id}/uploads?target=DENTAL_PRODUCTION&system=pactlab_standard&fileName=dental-production.csv`, 'lead', csv)).status).toBe(422);
    const run = await deal.call('POST', `/v1/deals/${id}/findings/pack-rules/run`, 'lead');
    expect((run.body['rules'] as { id: string }[]).some((rule) => rule.id.startsWith('dental-') || rule.id.startsWith('structure-'))).toBe(false);
    const metrics = (await deal.call('GET', `/v1/deals/${id}/metrics/pack`, 'lead')).body as unknown as PackMetricsBody;
    expect(metrics.metrics.some((metric) => metric.key.startsWith('dental_'))).toBe(false);

    // A pharma pact is offered the AI platform, not this; a clinics pact never takes the AI platform.
    const pharma = await deal.call('POST', '/v1/pacts', 'lead', {
      name: 'Pharma (synthetic)',
      baseCurrency: currency,
      buyer: { name: 'Alpha Capital', ownership: 'PRIVATE' },
      seller: { name: 'Pharma target (synthetic)', ownership: 'PRIVATE', companyType: 'PHARMA_BIOTECH' },
    });
    expect((await deal.call('GET', `/v1/deals/${pharma.body['id'] as string}/source-plan`, 'lead')).body['modules']).toEqual([expect.objectContaining({ id: 'AI_PLATFORM', on: false })]);
    expect((await deal.call('PUT', `/v1/deals/${pharma.body['id'] as string}/pack-modules`, 'lead', { modules: ['DENTAL'] })).status).toBe(422);
    expect((await deal.call('PUT', `/v1/deals/${id}/pack-modules`, 'lead', { modules: ['AI_PLATFORM'] })).status).toBe(422);
  });

  it('the switch, the checks and the figures are refused to a target contributor and invisible to another tenant', async () => {
    expect([403, 404]).toContain((await deal.call('PUT', `/v1/deals/${deal.dealId}/pack-modules`, 'target_contributor', { modules: [] })).status);
    expect([403, 404]).toContain((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'target_contributor')).status);
    expect([403, 404]).toContain((await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'target_contributor')).status);
    expect((await deal.call('PUT', `/v1/deals/${deal.dealId}/pack-modules`, 'other', { modules: [] })).status).toBe(404);
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'other')).status).toBe(404);
    expect((await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'other')).status).toBe(404);
    // Still on: the refused calls changed nothing.
    expect(((await deal.call('GET', `/v1/deals/${deal.dealId}/source-plan`, 'lead')).body['modules'] as { on: boolean }[])[0]?.on).toBe(true);
  });
});
