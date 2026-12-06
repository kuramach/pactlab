import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, type AcceptanceDeal, startAcceptanceDeal } from './acceptance-kit';
import { writeBtrClean, writeBtrPlanted } from './multifamily-btr-fixture';

type FindingView = { id: string; title: string; domain: string; direction: number | null; description: string; evidence: { evidenceItemId: string | null }[] };

const LENS = 'multifamily.build-to-rent';
const BTR_RULES = ['multifamily-btr-unstabilised-value', 'multifamily-btr-absorption', 'multifamily-btr-expense-realism', 'multifamily-btr-builder-concentration', 'multifamily-btr-forward-takeout'];
const BTR_DEMANDS = ['MULTIFAMILY_BTR_HOMES', 'MULTIFAMILY_FORWARD_COMMITMENTS', 'MULTIFAMILY_BTR_PRO_FORMA', 'FORWARD_PURCHASE_AGREEMENT', 'BUILDER_AGREEMENT'];

const btrFindings = async (deal: AcceptanceDeal) =>
  ((await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[]).filter((finding) => finding.title.startsWith('Build-to-rent:'));
const demands = async (deal: AcceptanceDeal) => {
  const intake = await deal.call('GET', `/v1/deals/${deal.dealId}/intake`, 'lead');
  expect(intake.status, JSON.stringify(intake.body)).toBe(200);
  return (intake.body['checklist'] as { id: string }[]).map((item) => item.id).filter((id) => BTR_DEMANDS.includes(id));
};
const runRules = async (deal: AcceptanceDeal) => {
  const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
  expect(run.status, JSON.stringify(run.body)).toBe(200);
  return run.body as { created: number; rules: { id: string }[] };
};

/**
 * T-241 acceptance: the multifamily demo with a build-to-rent community added and the BTR lens on. Juniper Flats,
 * mid-lease-up, carries the two planted defects — stabilised value on an unbuilt phase, absorption trailing the
 * takeout's schedule — which each draft once with their figures; turning the lens off (an override with a reason)
 * makes it silent: no BTR rule runs, nothing more is drafted, its import is refused and intake asks for none of its
 * evidence. Aspen Row, fully stabilised, passes. Apartment pacts (lens off by default) are covered by
 * multifamily.acceptance.api.test.ts.
 */
describe.each(ACCEPTANCE_CURRENCIES)('multifamily build-to-rent lens acceptance (%s)', { timeout: 60_000 }, (currency) => {
  let deal: AcceptanceDeal;

  beforeAll(async () => {
    deal = await startAcceptanceDeal('MULTIFAMILY', currency, { dataClasses: { '01-offering-memorandum.md': 'FINANCIAL' }, lenses: [LENS], prepare: writeBtrPlanted });
  }, 180_000);
  afterAll(async () => deal?.close());

  it('the lens is on; intake asks for the register, commitments, pro forma and agreements', async () => {
    const lenses = (await deal.call('GET', `/v1/deals/${deal.dealId}/lenses`, 'lead')).body['lenses'] as { lens: { id: string }; enabled: boolean }[];
    expect(lenses.map((entry) => [entry.lens.id, entry.enabled])).toEqual([[LENS, true]]);
    expect((await demands(deal)).sort()).toEqual([...BTR_DEMANDS].sort());
  });

  it('the planted defects draft once each, with their figures, cited; a re-run adds nothing', async () => {
    const run = await runRules(deal);
    expect(run.rules.map((rule) => rule.id)).toEqual(expect.arrayContaining(BTR_RULES));
    expect((await runRules(deal)).created).toBe(0);

    const drafted = await btrFindings(deal);
    expect(drafted.map((finding) => [finding.title, finding.direction]).sort()).toEqual(
      [
        ['Build-to-rent: stabilised value on unbuilt or unleased phases (66.7% of value)', -1],
        ['Build-to-rent: absorption trailing the takeout schedule (Phase 2)', -1],
      ].sort(),
    );
    for (const finding of drafted) expect(finding.evidence.some((link) => link.evidenceItemId !== null), finding.title).toBe(true);
    const value = drafted.find((finding) => finding.title.includes('stabilised value'));
    expect(value?.description).toContain("24,000,000 of the pro forma's 36,000,000");
    expect(value?.description).toContain('Phase 3 — 0 of 40 homes built (40 platted only), 0 leased');
    const absorption = drafted.find((finding) => finding.title.includes('absorption'));
    expect(absorption?.description).toContain('Phase 2: 14 of 40 delivered homes leased (35.0%)');
    expect(absorption?.description).toContain('2026-09 14 of 30');
  });

  it('lens off: silent — no BTR rule runs, nothing more drafts, its import is refused, intake asks for none of it', async () => {
    const off = await deal.call('PUT', `/v1/deals/${deal.dealId}/lenses/${LENS}`, 'lead', { enabled: false, reason: 'The community is valued as a single apartment asset.' });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    const before = (await btrFindings(deal)).length;
    const run = await runRules(deal);
    expect(run.created).toBe(0);
    expect(run.rules.some((rule) => BTR_RULES.includes(rule.id))).toBe(false);
    expect((await btrFindings(deal)).length).toBe(before);
    expect(await demands(deal)).toEqual([]);
    const upload = await deal.upload(`/v1/deals/${deal.dealId}/uploads?system=pactlab_standard&fileName=btr-homes.csv&target=MULTIFAMILY_BTR_HOMES`, 'lead', 'home_id,phase,build_status,lease_status,as_of\nP9-001,Phase 9,platted,not_delivered,2026-09-30\n');
    expect(upload.status).toBeGreaterThanOrEqual(400);
  });
});

describe('multifamily build-to-rent lens acceptance: the clean community passes', { timeout: 60_000 }, () => {
  let deal: AcceptanceDeal;

  beforeAll(async () => {
    deal = await startAcceptanceDeal('MULTIFAMILY', 'USD', { dataClasses: { '01-offering-memorandum.md': 'FINANCIAL' }, lenses: [LENS], prepare: writeBtrClean });
  }, 180_000);
  afterAll(async () => deal?.close());

  it('every BTR rule runs and none drafts', async () => {
    const run = await runRules(deal);
    expect(run.rules.map((rule) => rule.id)).toEqual(expect.arrayContaining(BTR_RULES));
    expect(await btrFindings(deal)).toEqual([]);
  });
});
