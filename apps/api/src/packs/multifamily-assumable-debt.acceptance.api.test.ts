import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, startAcceptanceDeal, type AcceptanceDeal } from './acceptance-kit';

type FindingView = {
  title: string;
  status: string;
  direction: number | null;
  description: string;
  pricedRisk: { low: string; high: string; currency: string } | null;
  valueConfirmation: { valueDriver: string; impliedValue: { low: string; high: string } | null } | null;
  evidence: { evidenceItemId: string | null; documentCitation: { quote: string } | null }[];
};
const LENS = 'multifamily.assumable-debt';
const ASSUMPTION_TITLES = /assumption|Lender approval|loan documents|new-debt quote/i;

/**
 * T-239 acceptance: the multifamily assumable-debt lens over the shared loan-terms layer. The demo's 2021-vintage
 * 3.40% agency loan, priced with a premium its documents do not support (inside a lockout, the memorandum's fee
 * understated), drafts the −1 premium finding with both figures stated, the consent finding and the approval
 * timeline; the clean HUD 223(f) deal recomputes at or above its price and drafts the +1 cushion. With the lens off
 * the same folder drafts nothing about the loan and asks for no loan evidence. Each folder is a pact of its own.
 */
describe.each(ACCEPTANCE_CURRENCIES)('multifamily assumable-debt lens (%s)', { timeout: 90_000 }, (currency) => {
  let planted: AcceptanceDeal;
  let clean: AcceptanceDeal;
  let silent: AcceptanceDeal;
  const run = async (deal: AcceptanceDeal) => {
    const ran = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    return (ran.body['rules'] as { id: string }[]).map((rule) => rule.id);
  };
  const findings = async (deal: AcceptanceDeal) => ((await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as FindingView[]).filter((finding) => ASSUMPTION_TITLES.test(finding.title));
  const checklist = async (deal: AcceptanceDeal) => ((await deal.call('GET', `/v1/deals/${deal.dealId}/intake`, 'lead')).body['checklist'] as { id: string; need: string }[]);

  beforeAll(async () => {
    const lensOn = [{ id: LENS, enabled: true }];
    [planted, clean, silent] = await Promise.all([
      startAcceptanceDeal('MULTIFAMILY', currency, { variant: 'assumable-debt', lenses: lensOn }),
      startAcceptanceDeal('MULTIFAMILY', currency, { variant: 'assumable-debt-clean', lenses: lensOn }),
      // The same planted folder, the lens left at the platform default (off).
      startAcceptanceDeal('MULTIFAMILY', currency, { variant: 'assumable-debt' }),
    ]);
    for (const deal of [planted, clean, silent]) await run(deal);
  }, 240_000);
  afterAll(async () => Promise.all([planted?.close(), clean?.close(), silent?.close()]));

  it('imports the shared loan terms on a multifamily pact and asks for them only where the lens is on', async () => {
    const targets = (await planted.call('GET', `/v1/deals/${planted.dealId}/import-targets`, 'lead')).body['items'] as { target: string }[];
    expect(targets.map((item) => item.target)).toContain('REALESTATE_LOAN_TERMS');
    expect(await checklist(planted)).toContainEqual(expect.objectContaining({ id: 'REALESTATE_LOAN_TERMS', need: 'REQUIRED' }));
    expect((await checklist(silent)).map((item) => item.id)).not.toContain('REALESTATE_LOAN_TERMS');
  });

  it('drafts the unsupported premium (−1, both figures stated), the missing consent and the approval timeline, each cited, once', async () => {
    const drafts = await findings(planted);
    const [, priced] = planted.readme.match(/prices a ([A-Z]{3} [0-9,]+) premium/) ?? [];
    expect(priced).toBeTruthy();
    const premium = drafts.filter((finding) => finding.title === 'Assumption premium above what the loan documents support');
    expect(premium).toHaveLength(1);
    expect(premium[0]).toMatchObject({ status: 'DRAFT', direction: -1, pricedRisk: { currency } });
    expect(premium[0]?.description).toContain(`assumption premium of ${priced}; recomputed from the loan documents it supports ${currency} 0`);
    expect(premium[0]?.description).toContain('The memorandum states an assumption fee of 0.50%; the loan documents set 1.00%.');
    expect(premium[0]?.evidence.some((link) => link.documentCitation?.quote.includes('assumption premium of'))).toBe(true);
    expect(premium[0]?.evidence.filter((link) => link.evidenceItemId).length).toBe(2);
    expect(drafts.filter((finding) => finding.title === 'Lender consent to the assumption not in the room (L-1)')).toEqual([expect.objectContaining({ direction: -1 })]);
    expect(drafts.filter((finding) => finding.title === 'Lender approval of the assumption: 60 days (L-1)')).toEqual([expect.objectContaining({ direction: 0 })]);
    expect(drafts).toHaveLength(3);
    // A re-run drafts nothing new.
    await run(planted);
    expect(await findings(planted)).toHaveLength(3);
  });

  it('confirms the clean assumable deal as a cushion (+1, never price)', async () => {
    const drafts = await findings(clean);
    const cushion = drafts.filter((finding) => finding.title === 'Assumption premium supported by the loan documents (cushion, not price)');
    expect(cushion).toHaveLength(1);
    expect(cushion[0]).toMatchObject({ direction: 1, pricedRisk: null, valueConfirmation: { valueDriver: 'Below-market assumable debt' } });
    const implied = cushion[0]?.valueConfirmation?.impliedValue;
    expect(Number(implied?.high)).toBeGreaterThanOrEqual(Number(implied?.low));
    expect(drafts.map((finding) => finding.title).sort()).toEqual(['Assumption premium supported by the loan documents (cushion, not price)', 'Lender approval of the assumption: 120 days (L-1)']);
    // Buyer-confidential: the seller never reads the cushion.
    expect((await clean.call('GET', `/v1/deals/${clean.dealId}/findings`, 'target_contributor')).status).toBe(403);
  });

  it('is silent with the lens off: the rule does not run and nothing about the loan is drafted', async () => {
    expect(await run(silent)).not.toContain('multifamily-assumable-debt');
    expect(await findings(silent)).toEqual([]);
  });
});
