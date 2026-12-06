import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, type AcceptanceDeal, startAcceptanceDeal } from './acceptance-kit';
import { MISTAGGED, SEAT_EROSION_CUSTOMER, USAGE_CUSTOMER, writePricingVariant } from './saas-pricing-fixture';

type FindingView = { id: string; title: string; direction: number | null; description: string; evidence: { evidenceItemId: string | null }[] };
type PricingModel = {
  lens: string;
  currency: string;
  latest: string;
  periods: { month: string; billedArr: string; composedArr: string; untaggedArr: string; byModel: Record<string, string>; reconciles: boolean }[];
  latestShares: Record<string, string>;
  untaggedLines: number;
  mismatchedLines: { lineId: string; customer: string; evidenceIds: string[] }[];
  seatTrends: { customer: string; status: string; seatsFirst: string | null; seatsLast: string | null; evidenceIds: string[] }[];
} | null;

const LENS = 'software.pricing-model';
const LENS_RULES = ['saas-pricing-reconciliation', 'saas-pricing-exposure', 'saas-seat-erosion'];
const LENS_TARGETS = ['SAAS_PRICING_TAGS', 'SAAS_SEAT_COUNTS'];
const EROSION_TITLE = `ARR held up by price on a shrinking seat base: ${SEAT_EROSION_CUSTOMER}`;
const RECONCILIATION_TITLE = 'Stated ARR composition does not reconcile to billed ARR';
const EXPOSURE_TITLE = 'Per-seat share of ARR';
const LENS_TITLES = [EROSION_TITLE, RECONCILIATION_TITLE, EXPOSURE_TITLE];

type Line = { lineId: string; customer: string; amount: number; month: string };
const billing = (folder: string): Line[] =>
  readFileSync(join(folder, 'invoice-lines.csv'), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((row) => row.split(','))
    .map((cells) => ({ lineId: cells[0] ?? '', customer: cells[3] ?? '', amount: Number(cells[7]), month: (cells[10] ?? '').slice(0, 7) }));
const grouped = (value: number) => Math.round(value).toLocaleString('en-US');

/**
 * T-219 acceptance: the software demo's billing, tagged by pricing model and with seat counts for the top
 * customers, loaded with the pricing-model lens (`software.pricing-model`) on. The planted defects — Northgate's
 * seats falling while its ARR rises on price, and a June 2026 line tagged with a platform fee its invoice never
 * billed — each draft once and cite their rows; the usage-priced customer passes clean; per-seat exposure is stated
 * with its share. Then the lens is turned off on the same pact (silent again), and a pact started with it off shows
 * neither the findings nor the evidence demands.
 */
describe.each(ACCEPTANCE_CURRENCIES)('software pricing-model lens acceptance (%s)', { timeout: 60_000 }, (currency) => {
  let deal: AcceptanceDeal;
  const findings = async () => (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[];
  const pricingModel = async () => (await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pricing-model`, 'lead')).body['pricingModel'] as PricingModel;

  beforeAll(async () => {
    deal = await startAcceptanceDeal('SOFTWARE_SAAS', currency, { lenses: [LENS], prepare: writePricingVariant });
  }, 180_000);
  afterAll(async () => deal?.close());

  it('the lens is on; ARR splits by model per month, every month but one reconciling to billed ARR', async () => {
    const lenses = (await deal.call('GET', `/v1/deals/${deal.dealId}/lenses`, 'lead')).body['lenses'] as { lens: { id: string }; enabled: boolean }[];
    expect(lenses.map((entry) => [entry.lens.id, entry.enabled])).toEqual([[LENS, true]]);
    const targets = ((await deal.call('GET', `/v1/deals/${deal.dealId}/import-targets`, 'lead')).body['items'] as { target: string }[]).map((item) => item.target);
    expect(targets).toEqual(expect.arrayContaining(LENS_TARGETS));

    const view = await pricingModel();
    expect(view).toMatchObject({ lens: LENS, currency, latest: '2026-09' });
    expect(view?.periods.filter((period) => !period.reconciles).map((period) => period.month)).toEqual([MISTAGGED.month]);
    // Hand-computed from the billing export: every line is a month's billing, so September's ARR is its lines × 12.
    const september = billing(deal.folder).filter((line) => line.month === '2026-09');
    const total = september.reduce((sum, line) => sum + line.amount, 0);
    const usage = september.filter((line) => line.customer === USAGE_CUSTOMER).reduce((sum, line) => sum + line.amount, 0);
    const latest = view?.periods.at(-1);
    expect(Number(latest?.billedArr)).toBeCloseTo(total * 12, 2);
    expect(Number(latest?.byModel['usage'])).toBeCloseTo(usage * 12, 2);
    expect(Number(latest?.composedArr)).toBeCloseTo(total * 12, 2);
    expect(Number(latest?.untaggedArr)).toBeGreaterThan(0);
    expect(view?.mismatchedLines.map((line) => line.customer)).toEqual([MISTAGGED.customer]);
    expect(view?.seatTrends.find((trend) => trend.customer === SEAT_EROSION_CUSTOMER)).toMatchObject({ status: 'ERODING', seatsFirst: '85', seatsLast: '68' });
    expect(view?.seatTrends.find((trend) => trend.customer === USAGE_CUSTOMER)?.status).toBe('NOT_PER_SEAT');
  });

  it('each planted defect drafts once, with its figures and citations; the usage customer passes; a re-run adds nothing', async () => {
    const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect((run.body['rules'] as { id: string }[]).map((rule) => rule.id)).toEqual(expect.arrayContaining(LENS_RULES));
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead')).body['created']).toBe(0);

    const items = await findings();
    const lens = items.filter((finding) => LENS_TITLES.includes(finding.title));
    expect(lens.map((finding) => [finding.title, finding.direction]).sort()).toEqual(
      [
        [EROSION_TITLE, -1],
        [RECONCILIATION_TITLE, -1],
        [EXPOSURE_TITLE, 0],
      ].sort(),
    );
    for (const finding of lens) expect(finding.evidence.some((link) => link.evidenceItemId !== null), finding.title).toBe(true);
    expect(items.some((finding) => finding.title.includes(USAGE_CUSTOMER) && finding.title.startsWith('ARR held up by price'))).toBe(false);

    const lines = billing(deal.folder).filter((line) => line.customer === SEAT_EROSION_CUSTOMER).sort((a, b) => a.month.localeCompare(b.month));
    const [first, last] = [lines[0], lines.at(-1)];
    const erosion = lens.find((finding) => finding.title === EROSION_TITLE);
    expect(erosion?.description).toContain('went from 85 contracted seats in December 2024 to 68 in September 2026 (-20.0%)');
    expect(erosion?.description).toContain(`ARR went from ${currency} ${grouped((first?.amount ?? 0) * 12)} to ${currency} ${grouped((last?.amount ?? 0) * 12)} (+20.0%)`);

    const mistagged = billing(deal.folder).find((line) => line.customer === MISTAGGED.customer && line.month === MISTAGGED.month);
    const reconciliation = lens.find((finding) => finding.title === RECONCILIATION_TITLE);
    expect(reconciliation?.description).toContain(`June 2026: the tags compose`);
    expect(reconciliation?.description).toContain(`${currency} ${grouped((mistagged?.amount ?? 0) * 0.15 * 12)} over`);
    expect(reconciliation?.description).toContain(`line ${mistagged?.lineId} (${MISTAGGED.customer})`);

    const view = await pricingModel();
    const exposure = lens.find((finding) => finding.title === EXPOSURE_TITLE);
    expect(exposure?.description).toContain(`Per-seat pricing carries ${(Number(view?.latestShares['per_seat']) * 100).toFixed(1)}% of ARR at September 2026`);
    expect(exposure?.description).toContain('untagged');
  });

  it('a valuation run stamps the selection it ran under', async () => {
    const scenarios = `/v1/deals/${deal.dealId}/valuation/scenarios`;
    const created = await deal.call('POST', scenarios, 'lead', {
      name: 'ARR multiple',
      values: { assumptions: { method: 'ARR_MULTIPLE', arr: '600000.00', multiple: '5' }, bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' }, findingLinks: [] },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const ran = await deal.call('POST', `${scenarios}/${(created.body['scenario'] as { id: string }).id}/runs`, 'lead', { expectedVersion: 1 });
    expect(ran.status, JSON.stringify(ran.body)).toBe(201);
    expect((ran.body['latestRun'] as { lensSelection: { lenses: { id: string; enabled: boolean; version: number }[] } }).lensSelection.lenses).toEqual([expect.objectContaining({ id: LENS, enabled: true, version: 1 })]);
  });

  it('lens off (an override with a reason): silent — no decomposition, no demands, a rule run adds nothing of it', async () => {
    const off = await deal.call('PUT', `/v1/deals/${deal.dealId}/lenses/${LENS}`, 'lead', { enabled: false, reason: 'The target sells usage-priced software only.' });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(await pricingModel()).toBeNull();
    const targets = ((await deal.call('GET', `/v1/deals/${deal.dealId}/import-targets`, 'lead')).body['items'] as { target: string }[]).map((item) => item.target);
    for (const target of LENS_TARGETS) expect(targets).not.toContain(target);
    const before = (await findings()).length;
    const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(run.body['created']).toBe(0);
    expect((run.body['rules'] as { id: string }[]).some((rule) => LENS_RULES.includes(rule.id))).toBe(false);
    expect((await findings()).length).toBe(before);
    const upload = await deal.upload(`/v1/deals/${deal.dealId}/uploads?system=pactlab_standard&fileName=seat-counts.csv&target=SAAS_SEAT_COUNTS`, 'lead', 'customer_id,period,seats_contracted\nss-cus-0001,2026-09,10\n');
    expect(upload.status).toBeGreaterThanOrEqual(400);
  });
});

/** A pact started with the lens off: the same files in the room, yet neither the findings nor the evidence demands. */
describe('software pricing-model lens off from the start', { timeout: 60_000 }, () => {
  let deal: AcceptanceDeal;

  beforeAll(async () => {
    deal = await startAcceptanceDeal('SOFTWARE_SAAS', 'USD', { lenses: [], prepare: writePricingVariant });
  }, 180_000);
  afterAll(async () => deal?.close());

  it('shows neither the lens findings nor the seat and pricing-model demands', async () => {
    const lenses = (await deal.call('GET', `/v1/deals/${deal.dealId}/lenses`, 'lead')).body['lenses'] as { lens: { id: string }; enabled: boolean }[];
    expect(lenses.map((entry) => [entry.lens.id, entry.enabled])).toEqual([[LENS, false]]);
    const targets = ((await deal.call('GET', `/v1/deals/${deal.dealId}/import-targets`, 'lead')).body['items'] as { target: string }[]).map((item) => item.target);
    for (const target of LENS_TARGETS) expect(targets).not.toContain(target);
    const intake = await deal.call('GET', `/v1/deals/${deal.dealId}/intake`, 'lead');
    expect(intake.status, JSON.stringify(intake.body)).toBe(200);
    for (const target of LENS_TARGETS) expect(JSON.stringify(intake.body)).not.toContain(target);
    expect((await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pricing-model`, 'lead')).body).toEqual({ pricingModel: null });

    const run = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect((run.body['rules'] as { id: string }[]).some((rule) => LENS_RULES.includes(rule.id))).toBe(false);
    const titles = ((await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[]).map((finding) => finding.title);
    for (const title of LENS_TITLES) expect(titles).not.toContain(title);
    // The core checks run as on any software pact.
    expect(titles).toEqual(expect.arrayContaining(['Management ARR exceeds billed ARR', 'Revenue concentration', 'Contraction hidden in the logo count']));
  });

  it('is refused to another tenant', async () => {
    expect((await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pricing-model`, 'other')).status).toBe(404);
  });
});
