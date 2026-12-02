import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, type AcceptanceDeal, type Body, type PackMetricsBody, startAcceptanceDeal } from './acceptance-kit';

type FindingView = {
  id: string;
  title: string;
  domain: string;
  direction: number | null;
  description: string;
  evidence: { evidenceItemId: string | null; documentCitation: { pageNumber: number; quote: string } | null }[];
};

const lineKind = (account: string) => (/revenue/i.test(account) ? 'REVENUE' : /^cost of/i.test(account) ? 'COGS' : 'OPEX');

/**
 * T-209 acceptance: pactlab-demo-data/law-firm/<CURRENCY> (Marlowe Ashby, a fictional insurance-defence firm) loaded
 * into a fresh LAW_FIRM pact through the real APIs — billing, the law extracts and the shared structure register and
 * ownership regime (T-210c), the four-year P&L and every
 * document — surfaces the README's findings as cited drafts, among them the three planted defects: (a) fees growing
 * while realization falls every year, each year's rows cited; (b) the top two originators over half the work, both
 * over 60, held only by non-competes; (c) a trust account reconciliation gap, a noted gap and not a clean pass.
 */
describe.each(ACCEPTANCE_CURRENCIES)('law firm pack acceptance (%s)', { timeout: 90_000 }, (currency) => {
  let deal: AcceptanceDeal;
  const findings = async () => (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[];
  const runRules = () => deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');

  beforeAll(async () => {
    deal = await startAcceptanceDeal('LAW_FIRM', currency);
    const csv = readFileSync(join(deal.folder, 'pnl.csv'), 'utf8');
    const uploaded = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=FINANCIAL_PNL&system=pactlab_standard&fileName=pnl.csv`, 'lead', csv);
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
    const accounts = csv.trim().split('\n').slice(1).map((row) => row.split(',')[0] ?? '');
    const mapping = { ...(uploaded.body['suggestedMapping'] as Body), lineKinds: Object.fromEntries(accounts.map((account) => [account, lineKind(account)])) };
    const imported = await deal.call('POST', `/v1/deals/${deal.dealId}/uploads/${uploaded.body['id'] as string}/import`, 'lead', { mapping });
    expect(imported.body, JSON.stringify(imported.body)).toMatchObject({ syncRun: { status: 'SUCCEEDED', recordsCreated: accounts.length * 4 } });
  }, 180_000);
  afterAll(async () => deal?.close());

  it('every finding the README lists surfaces as a cited draft; a re-run adds nothing', async () => {
    const run = await runRules();
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect(run.body).toMatchObject({ pack: 'LAW_FIRM', unresolvedQuotes: 0 });
    const promised = Number(/You should see exactly these (\d+) findings/.exec(deal.readme)?.[1]);
    expect(Number(run.body['created']) + Number(run.body['existing'])).toBe(promised);
    expect((await runRules()).body).toMatchObject({ created: 0, existing: promised });

    const all = await findings();
    const byTitle = Object.fromEntries(all.map((finding) => [finding.title, finding]));
    const listed = [...(deal.readme.split('You should see exactly these')[1]?.split('\n3. ')[0] ?? '').matchAll(/^ {3}\d+\. \*\*(.+?)\*\* — /gm)].map((match) => match[1]);
    expect(listed.sort()).toEqual(Object.keys(byTitle).sort());
    // Every draft cites its evidence: imported rows, or a quote verified on the stored page.
    for (const finding of all) expect(finding.evidence.length, finding.title).toBeGreaterThan(0);

    // (a) Fees growing while realization falls, every year stated and cited.
    const realization = byTitle['Revenue growing while realization falls, FY2022–FY2025'];
    expect(realization).toMatchObject({ domain: 'FINANCIAL', direction: -1 });
    expect(realization?.description).toMatch(/FY2022 93\.0%, FY2023 90\.5%, FY2024 88\.0%, FY2025 85\.0%/);
    expect(realization?.evidence.filter((link) => link.evidenceItemId).length).toBeGreaterThanOrEqual(4);

    // (b) Two originators over half the work, both over 60, retention resting on non-competes.
    expect(Object.keys(byTitle).find((title) => title.startsWith('Two originators carry '))).toBeDefined();
    for (const ref of ['O-01', 'O-02']) {
      const retention = byTitle[`Retention of ${ref} rests on a non-compete`];
      expect(retention, ref).toMatchObject({ domain: 'PEOPLE', direction: -1 });
      expect(retention?.description).toContain('Model Rule 5.6');
    }

    // (c) The trust reconciliation gap: a noted gap (neutral, high), never a clean pass.
    const trust = byTitle['Trust account reconciliation gap: IOLTA-1, 3 months'];
    expect(trust).toMatchObject({ domain: 'REGULATORY', direction: 0 });
    expect(trust?.description).toContain('Not a clean pass');

    // The structure drafts through the shared register (T-210c), each finding citing the register and counsel's regime.
    const across = byTitle['1 item the services company holds in CA must sit with the licensed practice'];
    expect(across).toMatchObject({ domain: 'LEGAL', direction: -1 });
    expect(across?.evidence.filter((link) => link.evidenceItemId).length).toBe(2);
    const fee = byTitle['The services agreement’s fee is a share of the practice’s collections, where fee splitting is prohibited'];
    expect(fee).toMatchObject({ domain: 'LEGAL', direction: -1 });
    expect(fee?.description).toContain('Ownership regime memo §2.1 (synthetic)');
    expect(byTitle['Two-entity structure: what sits with the MSO and what with the practice']?.description).toContain('lawyer staff (1; 6 people)');
    // The malpractice finding cites the stored page.
    expect(byTitle['Claims-made malpractice policy with no tail on file']?.evidence.find((link) => link.documentCitation)?.documentCitation?.quote).toMatch(/claims-made/);
  });

  it('the pack figures read the trailing year and every P&L year with its coverage', async () => {
    const metrics = (await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'lead')).body as PackMetricsBody;
    expect(metrics.calculator).toBe('law-practice');
    const value = (key: string) => metrics.metrics.find((metric) => metric.key === key)?.value;
    expect(value('trust_months_unreconciled')).toBe('3');
    expect(value('open_adverse_conflicts')).toBe('1');
    expect(Number(value('top_two_originators_share'))).toBeGreaterThan(0.5);
    // Five years are expected (ADR 0057): FY2021 is not in the export, so it is shown empty and asked of the seller.
    expect(metrics.history?.years).toEqual(['FY2021', 'FY2022', 'FY2023', 'FY2024', 'FY2025']);
    expect(metrics.history?.rows.find((row) => row.key === 'realization')?.values).toEqual([null, '0.9300', '0.9050', '0.8800', '0.8500']);
    expect(metrics.history?.asks.length).toBeGreaterThan(0);
  });

  it('the seller, a target contributor, cannot run the buyer\'s checks', async () => {
    const denied = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'target_contributor');
    expect([403, 404]).toContain(denied.status);
  });
});
