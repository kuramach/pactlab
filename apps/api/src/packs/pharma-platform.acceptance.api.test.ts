import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GatewayPolicyError, type ClaudeGateway } from '@pactlab/ai';
import { GITHUB_FIXTURES, HELIXA_REPOSITORY } from '@pactlab/connectors';
import { newId } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, type AcceptanceDeal, type Body, type PackMetricsBody, startAcceptanceDeal } from './acceptance-kit';

type FindingView = {
  id: string;
  title: string;
  domain: string;
  direction: number | null;
  description: string;
  fingerprint?: string;
  evidence: { evidenceItemId: string | null; documentCitation: { pageNumber: number; quote: string } | null }[];
};

/** Line kinds a person confirms for the demo P&L, as in the pharma acceptance test. */
const lineKind = (account: string) => (/revenue/i.test(account) ? 'REVENUE' : /^cost of/i.test(account) ? 'COGS' : 'OPEX');
/** A protein sequence and a SMILES string: dataset content that must never be imported, prompted, logged or stored. */
const SEQUENCE = 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAQ';
const SMILES = 'CC(=O)Oc1ccccc1C(=O)O';

/**
 * Every model call the app attempts, kept to check what it was shown (T-199: no dataset content ever). It answers as
 * an unconfigured gateway does, so imports fall back to names and saved formats, and documents to their text.
 */
const shown: string[] = [];
const recordingGateway: ClaudeGateway = {
  invoke: async (_prompt, request) => {
    shown.push(JSON.stringify(request));
    throw new GatewayPolicyError('NOT_CONFIGURED');
  },
};

/**
 * T-199 acceptance: pactlab-demo-data/pharma-biotech/<CURRENCY>/ai-platform — the AI-first biotech variant — loaded
 * into a fresh pharma pact with the AI-platform module on, through the real APIs: billing, every pharma extract, the
 * dataset and model registers, the P&L by year, every document, and the synthetic repository through the GitHub
 * fixture connector Software & SaaS uses. The planted (1) non-commercial dataset feeding the lead model, (2) the
 * hit-rate claim the lab does not support and (3) the ML engineer behind most of the code surface as cited drafts,
 * a re-run adds nothing, and the switch off leaves a pharma pact as it was.
 */
describe.each(ACCEPTANCE_CURRENCIES)('pharma AI-platform module acceptance (%s)', { timeout: 120_000 }, (currency) => {
  let deal: AcceptanceDeal;
  const findings = async () => (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[];
  const runRules = () => deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
  const inject = async (method: 'POST' | 'GET', url: string, payload?: Body, headers: Record<string, string> = {}) => {
    const response = await deal.app.inject({ method, url, headers: { authorization: deal.bearer('lead'), ...headers }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as Body };
  };

  beforeAll(async () => {
    deal = await startAcceptanceDeal('PHARMA_BIOTECH', currency, { variant: 'ai-platform', packModules: ['AI_PLATFORM'], gateway: recordingGateway });
    const csv = readFileSync(join(deal.folder, 'pnl.csv'), 'utf8');
    const uploaded = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=FINANCIAL_PNL&system=pactlab_standard&fileName=pnl.csv`, 'lead', csv);
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
    const accounts = csv.trim().split('\n').slice(1).map((row) => row.split(',')[0] ?? '');
    const mapping = { ...(uploaded.body['suggestedMapping'] as Body), lineKinds: Object.fromEntries(accounts.map((account) => [account, lineKind(account)])) };
    const imported = await deal.call('POST', `/v1/deals/${deal.dealId}/uploads/${uploaded.body['id'] as string}/import`, 'lead', { mapping });
    expect(imported.body, JSON.stringify(imported.body)).toMatchObject({ syncRun: { status: 'SUCCEEDED' } });
    // The code, through the same GitHub connector and analyses as Software & SaaS (the README's code step).
    const connection = await inject('POST', `/v1/deals/${deal.dealId}/connections`, { provider: 'github', displayName: 'Helixa platform (synthetic)', mode: 'FIXTURE', config: { repository: HELIXA_REPOSITORY } });
    expect(connection.status, JSON.stringify(connection.body)).toBe(201);
    const sync = await inject('POST', `/v1/deals/${deal.dealId}/sync-runs`, { connectionId: connection.body['id'] as string }, { 'idempotency-key': `sync-${newId()}` });
    expect(sync.body, JSON.stringify(sync.body)).toMatchObject({ status: 'SUCCEEDED' });
  }, 240_000);
  afterAll(async () => deal?.close());

  it('the recorded repository snapshot is the one the GitHub fixture adapter serves, commit for commit', () => {
    const snapshot = JSON.parse(readFileSync(join(deal.folder, 'repository-snapshot.json'), 'utf8')) as { repository: string; commits: unknown[]; identityMap: unknown[] };
    const fixture = GITHUB_FIXTURES[HELIXA_REPOSITORY];
    expect(snapshot.repository).toBe(HELIXA_REPOSITORY);
    expect(fixture?.commits).toEqual(snapshot.commits);
    expect(fixture?.identityMap).toEqual(snapshot.identityMap);
  });

  it('on: the source plan adds the Software & SaaS code sources and the imports add the two registers', async () => {
    const plan = await deal.call('GET', `/v1/deals/${deal.dealId}/source-plan`, 'lead');
    expect((plan.body['sources'] as { kind: string }[]).map((source) => source.kind)).toEqual(['CODE', 'DELIVERY', 'DOCUMENTS', 'INDUSTRY']);
    expect(plan.body['modules']).toEqual([expect.objectContaining({ id: 'AI_PLATFORM', on: true })]);
    const targets = ((await deal.call('GET', `/v1/deals/${deal.dealId}/import-targets`, 'lead')).body['items'] as { target: string }[]);
    expect(targets.map((target) => target.target)).toEqual(expect.arrayContaining(['PHARMA_DATASET_REGISTER', 'PHARMA_MODEL_REGISTER']));
    const audits = await deal.ownerQuery(`SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'deal.pack_modules_set'`, [deal.dealId]);
    expect(audits.rows[0]?.['n']).toBe(1);
  });

  it('every planted finding surfaces as a cited draft; a re-run adds nothing', async () => {
    const run = await runRules();
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect(run.body).toMatchObject({ pack: 'PHARMA_BIOTECH', unresolvedQuotes: 0 });
    const ids = (run.body['rules'] as { id: string }[]).map((rule) => rule.id);
    expect(ids).toEqual(expect.arrayContaining(['pharma-platform-data-rights', 'pharma-platform-validation', 'pharma-platform-key-people', 'pharma-key-scientist']));
    const promised = Number(/You should see exactly these (\d+) findings/.exec(deal.readme)?.[1]);
    expect(promised).toBe(17);
    expect(Number(run.body['created']) + Number(run.body['existing'])).toBe(promised);
    expect((await runRules()).body).toMatchObject({ created: 0, existing: promised });

    const all = await findings();
    // The engineering draft comes from the Software & SaaS analysis on sync, not from a copy in the pack.
    const engineering = all.filter((finding) => finding.title.startsWith('Single-contributor concentration'));
    expect(engineering.map((finding) => finding.title)).toEqual(['Single-contributor concentration in models/']);
    const byTitle = Object.fromEntries(all.filter((finding) => !engineering.includes(finding)).map((finding) => [finding.title, finding]));
    const listed = [...(deal.readme.split('You should see exactly these')[1]?.split('\n3. ')[0] ?? '').matchAll(/^ {3}\d+\. \*\*(.+?)\*\* — /gm)].map((match) => match[1]);
    expect(listed.sort()).toEqual(Object.keys(byTitle).sort());

    // (1) The non-commercial dataset feeding the lead model: cites the register rows.
    const rights = byTitle['Non-commercial dataset feeds a commercial model: DS-03'];
    expect(rights).toMatchObject({ domain: 'LEGAL', direction: -1 });
    expect(rights?.description).toContain('“CC-BY-NC-4.0”');
    expect(rights?.description).toContain('M-01 (HelixGen)');
    expect(rights?.evidence.filter((link) => link.evidenceItemId)).toHaveLength(2);
    // (2) The hit-rate claim the lab does not support: the register row and the deck's sentence, verified on the page.
    const validation = byTitle['Lab results fall short of the AI claim: M-01'];
    expect(validation).toMatchObject({ domain: 'OPERATIONAL', direction: -1 });
    expect(validation?.description).toContain('The lab confirmed 4 of 50 tested (8.0%; ASSAY-2025-031, ASSAY-2025-044), under 50.0% of the claimed rate.');
    expect(validation?.evidence.map((link) => link.documentCitation?.quote.replace(/\s+/g, ' ')).filter(Boolean)).toEqual(['HelixGen, our generative design model, achieves a 32% hit rate on novel kinase binders.']);
    // (3) One ML engineer behind most of the code (pseudonymous); the model lead, joined with the R&D roster, on its own key.
    const people = byTitle['Platform code concentrated in one or two engineers'];
    expect(people).toMatchObject({ domain: 'PEOPLE', direction: -1 });
    expect(people?.description).toMatch(/^One contributor \(pseudonymous key [0-9a-f]{16}\) wrote 61\.1% of the 275 commits/);
    expect(people?.description).not.toMatch(/ml-eng-01|sw-eng/);
    const lead = byTitle['Platform models depend on one ML lead: ML-01'];
    expect(lead?.description).toContain('ML-01 leads 3 of the 4 models');
    expect(lead?.description).toContain('The R&D roster lists ML-01 too');
    for (const finding of [rights, validation, people]) expect(finding?.evidence.length, finding?.title).toBeGreaterThan(0);
    // The claims register holds the contradicted claim.
    const claims = (await deal.call('GET', `/v1/deals/${deal.dealId}/claims?limit=100`, 'lead')).body['items'] as { statement: string; status: string }[];
    expect(claims.some((claim) => claim.statement.startsWith('M-01 (HelixGen)') && claim.status === 'CONTRADICTED')).toBe(true);
  });

  it('the platform section: decimal figures, platform revenue by year beside the pipeline, never blended', async () => {
    const report = (await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'lead')).body as unknown as PackMetricsBody;
    const value = (key: string) => report.metrics.find((metric) => metric.key === key)?.value;
    expect([value('platform_datasets_clear'), value('platform_datasets_not_clear'), value('platform_models_lab_validated'), value('platform_models_not_validated')]).toEqual(['4', '1', '2', '2']);
    expect(value('platform_top_contributor_share')).toBe('0.6109');
    expect(value('platform_revenue_ttm')).toMatch(/^\d+\.\d{2}$/);
    // The pipeline's figures are unchanged beside it.
    expect(value('programmes')).toBe('2');
    const years = report.history?.rows.find((row) => row.key === 'platform_collaboration')?.values ?? [];
    expect(years.filter((entry) => entry !== null).length).toBeGreaterThanOrEqual(5);
    const milestones = report.history?.rows.find((row) => row.key === 'platform_milestones')?.values ?? [];
    expect(milestones.filter((entry) => entry !== null && Number(entry) > 0)).toHaveLength(3);
  });

  it('a saved register format re-imports with no AI', async () => {
    // A seller's own column names: matched by a person once, then reused (ADR 0042).
    const csv = readFileSync(join(deal.folder, 'dataset-register.csv'), 'utf8');
    const renamed = csv.replace(/^dataset_id,name,kind,/, 'Ref,Title,Type,');
    const before = shown.length;
    const first = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=PHARMA_DATASET_REGISTER&system=pactlab_standard&fileName=datasets-seller.csv`, 'lead', renamed);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const fields = { ...((first.body['suggestedMapping'] as Body)['fields'] as Body), dataset_id: { kind: 'column', column: 'Ref' }, name: { kind: 'column', column: 'Title' }, kind: { kind: 'column', column: 'Type' } };
    const mapping = { ...(first.body['suggestedMapping'] as Body), fields };
    const imported = await deal.call('POST', `/v1/deals/${deal.dealId}/uploads/${first.body['id'] as string}/import`, 'lead', { mapping });
    expect(imported.body, JSON.stringify(imported.body)).toMatchObject({ syncRun: { status: 'SUCCEEDED' } });
    const again = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=PHARMA_DATASET_REGISTER&system=pactlab_standard&fileName=datasets-seller-q2.csv`, 'lead', renamed);
    expect(again.status).toBe(201);
    expect(again.body['assist']).toMatchObject({ source: 'FORMAT', format: { fileName: 'datasets-seller.csv' } });
    expect((again.body['suggestedMapping'] as Body)['fields']).toEqual(fields);
    // The second read asked no model anything.
    expect(shown.slice(before).filter((request) => request.includes('datasets-seller-q2'))).toEqual([]);
  });

  it('no dataset content reaches a model call, a log or the database: a register carrying it is refused, naming places only', async () => {
    const csv = readFileSync(join(deal.folder, 'dataset-register.csv'), 'utf8').trim();
    const leaking = `${csv.split('\n')[0]},notes\n${csv.split('\n')[1]},${SEQUENCE}\n${csv.split('\n')[2]},${SMILES}\n`;
    const refused = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=PHARMA_DATASET_REGISTER&system=pactlab_standard&fileName=leak.csv`, 'lead', leaking);
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).toContain('DATA_CONTENT');
    expect(JSON.stringify(refused.body)).not.toContain(SEQUENCE);
    expect(JSON.stringify(refused.body)).not.toContain(SMILES);
    const column = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=PHARMA_MODEL_REGISTER&system=pactlab_standard&fileName=leak-2.csv`, 'lead', 'model_id,name,purpose,smiles\nM-09,Leak,ADMET,x\n');
    expect(column.status).toBe(422);
    // Nothing of it anywhere: every model request, every stored row the app can write to.
    for (const request of shown) {
      expect(request).not.toContain(SEQUENCE);
      expect(request).not.toContain(SMILES);
    }
    for (const table of ['evidence_items', 'source_uploads', 'audit_events', 'ai_runs', 'findings', 'sync_runs']) {
      const found = await deal.ownerQuery(`SELECT count(*)::int AS n FROM ${table} t WHERE t::text LIKE $1 OR t::text LIKE $2`, [`%${SEQUENCE}%`, `%${SMILES}%`]);
      expect(found.rows[0]?.['n'], table).toBe(0);
    }
    expect((await deal.ownerQuery(`SELECT count(*)::int AS n FROM source_uploads WHERE deal_id = $1 AND file_name LIKE 'leak%'`, [deal.dealId])).rows[0]?.['n']).toBe(0);
    // Rule 5: commit metadata only — no source contents in the evidence the connector recorded.
    const code = await deal.ownerQuery(`SELECT canonical::text AS c FROM evidence_items WHERE deal_id = $1 AND evidence_type LIKE 'code.%'`, [deal.dealId]);
    expect(code.rows.length).toBeGreaterThan(0);
    for (const row of code.rows) expect(String(row['c'])).not.toMatch(/\bdef |\bimport |\bclass /);
  });

  it('off: the same pharma pact without the module is unchanged, and the module cannot be switched on for another pack', async () => {
    const plain = await deal.call('POST', '/v1/pacts', 'lead', {
      name: 'Plain pharma (synthetic)',
      baseCurrency: currency,
      buyer: { name: 'Alpha Capital', ownership: 'PRIVATE' },
      seller: { name: 'Plain pharma target (synthetic)', ownership: 'PRIVATE', companyType: 'PHARMA_BIOTECH' },
    });
    expect(plain.status, JSON.stringify(plain.body)).toBe(201);
    const id = plain.body['id'] as string;
    expect(plain.body['packModules']).toEqual([]);
    const plan = await deal.call('GET', `/v1/deals/${id}/source-plan`, 'lead');
    expect((plan.body['sources'] as { kind: string }[]).map((source) => source.kind)).toEqual(['DOCUMENTS', 'INDUSTRY']);
    expect(plan.body['modules']).toEqual([expect.objectContaining({ id: 'AI_PLATFORM', on: false })]);
    const targets = (((await deal.call('GET', `/v1/deals/${id}/import-targets`, 'lead')).body['items'] as { target: string }[])).map((target) => target.target);
    expect(targets).not.toContain('PHARMA_DATASET_REGISTER');
    const csv = readFileSync(join(deal.folder, 'dataset-register.csv'), 'utf8');
    expect((await deal.upload(`/v1/deals/${id}/uploads?target=PHARMA_DATASET_REGISTER&system=pactlab_standard&fileName=dataset-register.csv`, 'lead', csv)).status).toBe(422);
    const run = await deal.call('POST', `/v1/deals/${id}/findings/pack-rules/run`, 'lead');
    expect((run.body['rules'] as { id: string }[]).some((rule) => rule.id.startsWith('pharma-platform-'))).toBe(false);
    const metrics = (await deal.call('GET', `/v1/deals/${id}/metrics/pack`, 'lead')).body as unknown as PackMetricsBody;
    expect(metrics.metrics.some((metric) => metric.key.startsWith('platform_'))).toBe(false);

    // Switched on in the pact's settings (audited), then off again.
    expect((await deal.call('PUT', `/v1/deals/${id}/pack-modules`, 'lead', { modules: ['AI_PLATFORM'] })).body).toEqual({ modules: [expect.objectContaining({ id: 'AI_PLATFORM', on: true })] });
    expect((((await deal.call('GET', `/v1/deals/${id}/import-targets`, 'lead')).body['items'] as { target: string }[])).map((target) => target.target)).toContain('PHARMA_MODEL_REGISTER');
    expect((await deal.call('PUT', `/v1/deals/${id}/pack-modules`, 'lead', { modules: [] })).status).toBe(200);
    expect((await deal.ownerQuery(`SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'deal.pack_modules_set'`, [id])).rows[0]?.['n']).toBe(2);

    // Another pack never takes it, at creation or later.
    const saas = await deal.call('POST', '/v1/pacts', 'lead', {
      name: 'SaaS (synthetic)',
      baseCurrency: currency,
      buyer: { name: 'Alpha Capital', ownership: 'PRIVATE' },
      seller: { name: 'SaaS target (synthetic)', ownership: 'PRIVATE', companyType: 'SOFTWARE_SAAS' },
      packModules: ['AI_PLATFORM'],
    });
    expect(saas.status).toBe(400);
  });

  it('the switch and the platform checks are refused to a target contributor and invisible to another tenant', async () => {
    expect([403, 404]).toContain((await deal.call('PUT', `/v1/deals/${deal.dealId}/pack-modules`, 'target_contributor', { modules: [] })).status);
    expect([403, 404]).toContain((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'target_contributor')).status);
    expect((await deal.call('PUT', `/v1/deals/${deal.dealId}/pack-modules`, 'other', { modules: [] })).status).toBe(404);
    expect((await deal.call('GET', `/v1/deals/${deal.dealId}/source-plan`, 'other')).status).toBe(404);
    // Still on: the refused calls changed nothing.
    expect(((await deal.call('GET', `/v1/deals/${deal.dealId}/source-plan`, 'lead')).body['modules'] as { on: boolean }[])[0]?.on).toBe(true);
  });
});
