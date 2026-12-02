import { describe, expect, it } from 'vitest';
import { priceBookProblems, type PriceBook } from './book';
import { planYear } from './plan-year';
import { drawPlanCredit, standardPlanTerms, STANDARD_PLANS } from './plans';
import { quotePact, QuoteInputError } from './quote';
import { SEEDED_PRICE_BOOKS, SEEDED_US_PRICE_BOOK, withStandardPlans } from './seeded-books';

const at = { version: 1, effectiveFrom: '2026-12-02T00:00:00Z' };
const US: PriceBook = { ...withStandardPlans(SEEDED_US_PRICE_BOOK), ...at };
const book = (market: string): PriceBook => ({ ...SEEDED_PRICE_BOOKS.find((entry) => entry.market === market)!, ...at });

describe('Team and Firm as a volume discount on the per-pact formula (T-215)', () => {
  it('the US book: Team 20% off, 10 pacts, $40,000 prepaid; Firm 30% off, 30 pacts, $105,000', () => {
    expect(US.plans).toEqual([
      { plan: 'TEAM', fixedDiscountPct: '20', variableDiscountPct: '20', includedPacts: 10, prepaidAmount: '40000' },
      { plan: 'FIRM', fixedDiscountPct: '30', variableDiscountPct: '30', includedPacts: 30, prepaidAmount: '105000' },
    ]);
  });

  it('a Team quote itemizes the discount as its own line; the single-pact lines are unchanged', () => {
    const single = quotePact(US, { enterpriseValue: '100000000' });
    const team = quotePact(US, { enterpriseValue: '100000000', plan: 'TEAM' });
    expect(single.plan).toBeNull();
    expect([team.fixed, team.variable.amount]).toEqual([single.fixed, single.variable.amount]);
    expect(team.plan).toEqual({ plan: 'TEAM', fixedDiscountPct: '20', variableDiscountPct: '20', fixedDiscount: '1000.00', variableDiscount: '5500.00', amount: '6500.00' });
    expect(team.total).toBe('26000.00');
    expect(quotePact(US, { enterpriseValue: '100000000', plan: 'FIRM' }).total).toBe('22750.00');
  });

  it('the cap falls by the plan’s share: a capped deal pays 80% of the cap on Team', () => {
    const team = quotePact(US, { enterpriseValue: '5000000000', plan: 'TEAM' });
    expect([team.variable.capped, team.variable.amount, team.plan?.variableDiscount, team.total]).toEqual([true, '50000.00', '10000.00', '44000.00']);
  });

  it('a pilot is flat: no plan line; a book without plans refuses a plan quote', () => {
    expect(quotePact(US, { enterpriseValue: null, pilot: true, plan: 'TEAM' }).plan).toBeNull();
    expect(() => quotePact({ ...SEEDED_US_PRICE_BOOK, ...at }, { enterpriseValue: '1', plan: 'TEAM' })).toThrow(QuoteInputError);
  });

  it('worked check: ten $100M deals cost $325,000 single and $260,000 on Team ($40,000 credit used, $220,000 billed)', () => {
    const year = planYear(US, 'TEAM', Array.from({ length: 10 }, () => '100000000'));
    expect(year).toMatchObject({ single: '325000.00', planFees: '260000.00', prepaid: '40000.00', creditUsed: '40000.00', billed: '220000.00', total: '260000.00' });
  });

  it('ten $10M deals: 20% off on Team as well ($100,000 single, $80,000 on Team at this book)', () => {
    // The brief's $55,000 / $44,000 assumes a $500 size fee at $10M; the stored US book charges $5,000 (5 bps).
    // The discount is the same 20% either way.
    const year = planYear(US, 'TEAM', Array.from({ length: 10 }, () => '10000000'));
    expect(year).toMatchObject({ single: '100000.00', total: '80000.00', creditUsed: '40000.00', billed: '40000.00' });
  });

  it('a prepayment not used up is still the year’s floor; unused credit is never refunded as a discount', () => {
    const year = planYear(US, 'TEAM', ['1000000']);
    expect(year).toMatchObject({ planFees: '4400.00', creditUsed: '4400.00', billed: '0.00', total: '40000.00' });
  });

  it('pacts draw from the credit, then bill at the Team rate; an extra pact never costs less than the rate', () => {
    const fee = quotePact(US, { enterpriseValue: '100000000', plan: 'TEAM' }).total;
    expect(drawPlanCredit('40000.00', fee, 'USD')).toEqual({ planFee: '26000.00', drawn: '26000.00', billed: '0.00', balanceBefore: '40000.00', balanceAfter: '14000.00' });
    expect(drawPlanCredit('14000.00', fee, 'USD')).toEqual({ planFee: '26000.00', drawn: '14000.00', billed: '12000.00', balanceBefore: '14000.00', balanceAfter: '0.00' });
    const extra = drawPlanCredit('0', fee, 'USD');
    expect([extra.drawn, extra.billed]).toEqual(['0.00', fee]);
    for (const balance of ['0', '1', '25999.99', '26000', '100000']) {
      const draw = drawPlanCredit(balance, fee, 'USD');
      expect(Number(draw.drawn) + Number(draw.billed)).toBe(Number(fee));
    }
  });

  it('every market book gets the same discounts in its own currency, prepaid at its own discounted fixed fee', () => {
    const prepaid = Object.fromEntries(SEEDED_PRICE_BOOKS.map((entry) => [entry.market, entry.plans?.map((plan) => plan.prepaidAmount)]));
    expect(prepaid).toEqual({
      US: ['40000', '105000'],
      GB: ['32000', '84000'],
      DE: ['36000', '94500'],
      FR: ['28000', '73500'],
      JP: ['6000000', '15750000'],
      IN: ['1600000', '4200000'],
      CA: ['60000', '157500'],
      AU: ['60000', '157500'],
    });
    for (const entry of SEEDED_PRICE_BOOKS) {
      expect(priceBookProblems({ ...entry, ...at }), entry.market).toEqual([]);
      const single = quotePact({ ...entry, ...at }, { enterpriseValue: entry.bands[0]!.upTo });
      const team = quotePact({ ...entry, ...at }, { enterpriseValue: entry.bands[0]!.upTo, plan: 'TEAM' });
      expect(team.total, entry.market).toBe(String((Number(single.total) * 0.8).toFixed(entry.currency === 'JPY' ? 0 : 2)));
    }
    // Rounded per book: whole yen.
    expect(quotePact(book('JP'), { enterpriseValue: '1000000001', plan: 'FIRM' }).total).toMatch(/^\d+$/);
  });

  it('refuses bad plan terms', () => {
    const terms = standardPlanTerms(SEEDED_US_PRICE_BOOK, STANDARD_PLANS[0]);
    const problems = priceBookProblems({ ...US, plans: [terms, { ...terms, fixedDiscountPct: '100', includedPacts: 0, prepaidAmount: '1.001' }] });
    expect(problems.map((problem) => problem.path)).toEqual(['plans.1.plan', 'plans.1.fixedDiscountPct', 'plans.1.includedPacts', 'plans.1.prepaidAmount']);
  });
});
