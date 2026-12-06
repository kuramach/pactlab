import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, type AcceptanceDeal, startAcceptanceDeal } from './acceptance-kit';
import { ABS_STRUCTURE_ID, writeAbsVariant } from './energy-abs-fixture';

type FindingView = { id: string; title: string; domain: string; direction: number | null; description: string; evidence: { evidenceItemId: string | null; documentCitation: { quote: string } | null }[] };
type Securitization = {
  lens: string;
  structures: {
    structureId: string;
    noteAmount: string;
    ineligible: { category: string; volume: string | null }[];
    advance: { rate: string; above: boolean } | null;
    coverage: { dscr: string | null; below: boolean } | null;
    concentration: { dimension: string; breach: boolean; limitSource: string }[];
    hedging: { hedges: number };
    exit: { absProceeds: { net: string; noteAmount: string; currency: string }; outrightSale: { scenarioName: string; enterpriseValue: string }[] };
  }[];
} | null;

/**
 * T-217 acceptance: the energy demo's mature-field package offered into an ABS structure, with the securitization
 * lens (`energy.abs`) on. The planted defects — PUD counted in the collateral pool, notes at 80% of the PDP value,
 * no hedge evidence — each draft once and cite the structure; the pooled interest set passes coverage and
 * concentration. Turning the lens off (an override with a reason) makes it silent again: its import is refused, the
 * Assets tab shows no securitization and a rule run adds nothing of it. The ordinary energy pact (lens off by
 * default) is covered by energy-generation.acceptance.api.test.ts.
 */
describe.each(ACCEPTANCE_CURRENCIES)('energy securitization lens acceptance (%s)', { timeout: 60_000 }, (currency) => {
  let deal: AcceptanceDeal;
  const findings = async () => (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[];
  const securitization = async () => ((await deal.call('GET', `/v1/deals/${deal.dealId}/energy`, 'lead')).body['securitization'] ?? null) as Securitization;

  beforeAll(async () => {
    deal = await startAcceptanceDeal('ENERGY_GENERATION', currency, { lenses: ['energy.abs'], prepare: writeAbsVariant });
  }, 180_000);
  afterAll(async () => deal?.close());

  it('the lens is on for the pact; the structure is read on the Assets tab beside the scenarios', async () => {
    const lenses = (await deal.call('GET', `/v1/deals/${deal.dealId}/lenses`, 'lead')).body['lenses'] as { lens: { id: string }; enabled: boolean }[];
    expect(lenses.map((entry) => [entry.lens.id, entry.enabled])).toEqual([['energy.abs', true]]);
    const view = await securitization();
    expect(view?.lens).toBe('energy.abs');
    const [structure] = view?.structures ?? [];
    expect(structure).toMatchObject({ structureId: ABS_STRUCTURE_ID, ineligible: [{ category: 'PUD', volume: '880' }], advance: { above: true }, coverage: { below: false }, hedging: { hedges: 0 } });
    expect(Number(structure?.advance?.rate)).toBeCloseTo(0.8, 2);
    expect(Number(structure?.coverage?.dscr)).toBeCloseTo(1.7, 1);
    expect(structure?.concentration.map((check) => [check.dimension, check.breach, check.limitSource])).toEqual([
      ['field', false, 'STATED'],
      ['operator', false, 'STATED'],
      ['basin', false, 'STATED'],
    ]);
    // Proceeds net of the stated 2% fees and 5% retained interest; no scenario has run yet.
    expect(Number(structure?.exit.absProceeds.net)).toBe(Number(structure?.noteAmount) * 0.93);
    expect(structure?.exit.absProceeds.currency).toBe(currency);
    expect(structure?.exit.outrightSale).toEqual([]);
  });

  it('each planted defect drafts once, cited; the rest passes; a re-run adds nothing', async () => {
    const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect((run.body['rules'] as { id: string }[]).map((rule) => rule.id)).toEqual(expect.arrayContaining(['energy-abs-pdp-eligibility', 'energy-abs-advance-rate', 'energy-abs-coverage', 'energy-abs-concentration', 'energy-abs-hedge-cover']));
    const again = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(again.body['created']).toBe(0);
    // The energy checks run the same rules with the same fingerprints: nothing new either.
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/energy/checks`, 'lead')).body).toMatchObject({ created: 0 });

    const abs = (await findings()).filter((finding) => finding.title.includes(`(${ABS_STRUCTURE_ID})`));
    expect(abs.map((finding) => [finding.title.replace(/: [\d.]+% of PDP value/, ''), finding.direction]).sort()).toEqual(
      [
        [`Ineligible collateral in the securitization pool: PUD (${ABS_STRUCTURE_ID})`, -1],
        [`Advance rate above the pack threshold (${ABS_STRUCTURE_ID})`, -1],
        [`No hedge evidence for the securitized volumes (${ABS_STRUCTURE_ID})`, 0],
      ].sort(),
    );
    for (const finding of abs) expect(finding.evidence.some((link) => link.evidenceItemId !== null), finding.title).toBe(true);
    const advance = abs.find((finding) => finding.title.startsWith('Advance rate above'));
    expect(advance?.title).toMatch(/: (79\.[5-9]|80\.[0-4])% of PDP value/);
    expect(advance?.evidence.some((link) => link.documentCitation?.quote.includes('PDP discounted at 10%'))).toBe(true);
    // A plant's ARO is outside the pool: the core finding carries no securitization consequence.
    const aro = (await findings()).find((finding) => finding.title.startsWith('ARO shortfall'));
    expect(aro?.description).not.toMatch(/Securitization:/);
  });

  it('a scenario run appears beside the proceeds, traced to its run', async () => {
    const scenarios = `/v1/deals/${deal.dealId}/valuation/scenarios`;
    const created = await deal.call('POST', scenarios, 'lead', {
      name: 'Outright sale',
      values: { assumptions: { method: 'ARR_MULTIPLE', arr: '30000000.00', multiple: '1' }, bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' }, findingLinks: [] },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const ran = await deal.call('POST', `${scenarios}/${(created.body['scenario'] as { id: string }).id}/runs`, 'lead', { expectedVersion: 1 });
    expect(ran.status, JSON.stringify(ran.body)).toBe(201);
    // The run stamps the lens selection it ran under (T-218).
    expect((ran.body['latestRun'] as { lensSelection: { lenses: { id: string; enabled: boolean }[] } }).lensSelection.lenses).toEqual([expect.objectContaining({ id: 'energy.abs', enabled: true })]);
    const [structure] = (await securitization())?.structures ?? [];
    expect(structure?.exit.outrightSale).toEqual([expect.objectContaining({ scenarioName: 'Outright sale', enterpriseValue: '30000000.00' })]);
  });

  it('lens off: silent — no securitization view, its import refused, a rule run adds nothing of it', async () => {
    const off = await deal.call('PUT', `/v1/deals/${deal.dealId}/lenses/energy.abs`, 'lead', { enabled: false, reason: 'The sponsor chose an outright sale.' });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(await securitization()).toBeNull();
    const before = (await findings()).length;
    const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(run.body['created']).toBe(0);
    expect((run.body['rules'] as { id: string }[]).some((rule) => rule.id.startsWith('energy-abs-'))).toBe(false);
    expect((await findings()).length).toBe(before);
    const upload = await deal.upload(`/v1/deals/${deal.dealId}/uploads?system=pactlab_standard&fileName=hedge-positions.csv&target=ENERGY_HEDGES`, 'lead', 'hedge_id,product,monthly_volume,starts_on,ends_on\nHG-1,oil,1000,2026-10-01,2029-09-30\n');
    expect(upload.status).toBeGreaterThanOrEqual(400);
  });
});
