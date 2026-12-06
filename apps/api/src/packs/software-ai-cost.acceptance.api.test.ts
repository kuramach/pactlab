import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, type AcceptanceDeal, startAcceptanceDeal } from './acceptance-kit';
import { AI_ARR, FABRIKAM, FABRIKAM_SPEND, NORTHWIND, NORTHWIND_PLAN, NORTHWIND_SPEND, writeAiCostVariant } from './software-ai-cost-fixture';

type FindingView = { title: string; domain: string; direction: number | null; description: string; evidence: { evidenceItemId: string | null }[] };
type AiCost = { lens: string; currency: string; periods: { month: string; spend: string; plan: string | null; variance: string | null; shareOfRevenue: string | null; aiArr: string | null; costPerAiArr: string | null }[]; providers: { provider: string; share: string }[]; asks: unknown[] };

const grouped = (value: number) => value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const isAiFinding = (finding: FindingView) => /AI inference|AI provider/.test(finding.title);

/**
 * T-220 acceptance: the software demo with an AI assistant line, lens `software.ai-cost` on. The planted defects —
 * the main provider's inference cost over plan from April 2026, and that provider carrying ~90% of AI spend with no
 * agreement in the room — each draft once with their figures; the price-protected, on-plan provider produces
 * neither. The provider terms import first: an import runs the checks, and a spend export alone would draft the
 * missing-contract gap. With the lens off the same files change nothing: no finding, no AI-cost metrics, no import accepted.
 */
describe.each(ACCEPTANCE_CURRENCIES)('software AI inference-cost lens acceptance (%s)', { timeout: 60_000 }, (currency) => {
  let deal: AcceptanceDeal;
  const findings = async () => (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[];

  beforeAll(async () => {
    deal = await startAcceptanceDeal('SOFTWARE_SAAS', currency, { lenses: ['software.ai-cost'], prepare: writeAiCostVariant, importFirst: ['SOFTWARE_AI_PROVIDER_TERMS'] });
  }, 180_000);
  afterAll(async () => deal?.close());

  it('the lens is on for the pact and its figures read by month: share of revenue, per AI ARR, against plan', async () => {
    const lenses = (await deal.call('GET', `/v1/deals/${deal.dealId}/lenses`, 'lead')).body['lenses'] as { lens: { id: string }; enabled: boolean }[];
    expect(lenses.map((entry) => [entry.lens.id, entry.enabled])).toEqual([['software.ai-cost', true]]);
    const aiCost = (await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'lead')).body['aiCost'] as AiCost;
    expect(aiCost).toMatchObject({ lens: 'software.ai-cost', currency, asks: [] });
    expect(aiCost.periods).toHaveLength(9);
    const september = aiCost.periods.at(-1);
    const spend = (NORTHWIND_SPEND.at(-1) ?? 0) + FABRIKAM_SPEND;
    expect(september).toMatchObject({ month: '2026-09', spend: `${spend}.00`, plan: `${NORTHWIND_PLAN + FABRIKAM_SPEND}.00`, variance: `${spend - NORTHWIND_PLAN - FABRIKAM_SPEND}.00`, aiArr: `${AI_ARR}.00` });
    expect(Number(september?.costPerAiArr)).toBeCloseTo(spend / (AI_ARR / 12), 3);
    expect(Number(september?.shareOfRevenue)).toBeGreaterThan(0);
    expect(aiCost.providers.map((provider) => provider.provider)).toEqual([FABRIKAM, NORTHWIND]);
  });

  it('over plan and provider concentration draft once, with their figures; the protected provider produces neither', async () => {
    const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect((run.body['rules'] as { id: string }[]).map((rule) => rule.id)).toEqual(expect.arrayContaining(['saas-ai-over-plan', 'saas-ai-provider-concentration']));
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead')).body['created']).toBe(0);

    const ai = (await findings()).filter(isAiFinding);
    expect(ai.map((finding) => [finding.title, finding.direction]).sort()).toEqual([
      ['AI inference spend over plan', -1],
      [`AI provider concentration without price protection: ${NORTHWIND}`, -1],
    ]);
    for (const finding of ai) expect(finding.evidence.some((link) => link.evidenceItemId !== null), finding.title).toBe(true);
    const over = ai.find((finding) => finding.title === 'AI inference spend over plan');
    const september = (NORTHWIND_SPEND.at(-1) ?? 0) + FABRIKAM_SPEND;
    const plan = NORTHWIND_PLAN + FABRIKAM_SPEND;
    expect(over?.description).toContain(`September 2026: spend ${currency} ${grouped(september)} against a plan of ${currency} ${grouped(plan)} (${currency} ${grouped(september - plan)} over, 66.7%)`);
    expect(over?.description).toContain('in 6 of 9 planned months');
    expect(over?.description).not.toContain('March 2026:');
    const concentration = ai.find((finding) => finding.title.startsWith('AI provider concentration'));
    const northwind = sum(NORTHWIND_SPEND);
    expect(concentration?.description).toContain(`${NORTHWIND} carries ${((northwind / (northwind + FABRIKAM_SPEND * 9)) * 100).toFixed(1)}% of evidenced AI spend`);
    expect(concentration?.description).toContain('No price-protection term for this provider is in evidence');
    expect(ai.some((finding) => finding.title.includes('Fabrikam') || finding.description.includes('Fabrikam'))).toBe(false);
  });

  it('a scenario run stamps the selection it ran under', async () => {
    const scenarios = `/v1/deals/${deal.dealId}/valuation/scenarios`;
    const created = await deal.call('POST', scenarios, 'lead', {
      name: 'ARR multiple',
      values: { assumptions: { method: 'ARR_MULTIPLE', arr: '650000.00', multiple: '5' }, bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' }, findingLinks: [] },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const ran = await deal.call('POST', `${scenarios}/${(created.body['scenario'] as { id: string }).id}/runs`, 'lead', { expectedVersion: 1 });
    expect(ran.status, JSON.stringify(ran.body)).toBe(201);
    expect((ran.body['latestRun'] as { lensSelection: { lenses: { id: string; enabled: boolean }[] } }).lensSelection.lenses).toEqual([expect.objectContaining({ id: 'software.ai-cost', enabled: true })]);
  });

  it('lens off, with a reason: no AI-cost figures, a rule run raises nothing of it, its imports are refused', async () => {
    const off = await deal.call('PUT', `/v1/deals/${deal.dealId}/lenses/software.ai-cost`, 'lead', { enabled: false, reason: 'The assistant is out of scope for this deal.' });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect((await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'lead')).body).not.toHaveProperty('aiCost');
    const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(run.body['created']).toBe(0);
    expect((run.body['rules'] as { id: string }[]).some((rule) => rule.id.startsWith('saas-ai-'))).toBe(false);
    const upload = await deal.upload(`/v1/deals/${deal.dealId}/uploads?system=pactlab_standard&fileName=ai-cost.csv&target=SOFTWARE_AI_COST`, 'lead', 'line_id,provider,period,currency,spend\nX,Y,2026-09-01,USD,1\n');
    expect(upload.status).toBeGreaterThanOrEqual(400);
  });
});

/** The same files in the room, the lens offered but off: the pact shows none of it. */
describe('software AI inference-cost lens off (T-220)', { timeout: 60_000 }, () => {
  let deal: AcceptanceDeal;

  beforeAll(async () => {
    deal = await startAcceptanceDeal('SOFTWARE_SAAS', 'USD', { lenses: [], prepare: writeAiCostVariant });
  }, 180_000);
  afterAll(async () => deal?.close());

  it('no finding, no AI-cost figures, no evidence demand', async () => {
    const lenses = (await deal.call('GET', `/v1/deals/${deal.dealId}/lenses`, 'lead')).body['lenses'] as { lens: { id: string }; enabled: boolean }[];
    expect(lenses.map((entry) => [entry.lens.id, entry.enabled])).toEqual([['software.ai-cost', false]]);
    const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect((run.body['rules'] as { id: string }[]).some((rule) => rule.id.startsWith('saas-ai-'))).toBe(false);
    const items = (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[];
    expect(items.filter(isAiFinding)).toEqual([]);
    expect((await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'lead')).body).not.toHaveProperty('aiCost');
    const intake = JSON.stringify((await deal.call('GET', `/v1/deals/${deal.dealId}/intake`, 'lead')).body);
    expect(intake).not.toMatch(/AI_PROVIDER_AGREEMENT|SOFTWARE_AI_/);
  });
});
