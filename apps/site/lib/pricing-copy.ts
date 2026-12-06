import type { Messages } from '../messages/en/ui';
import { fill } from './i18n/localize';
import { bookPlan, bpsPercent, planDiscount, SSO_ADD_ON, US_BOOK, usd, usPlanYear, usQuote, VENTURE_PRICES } from './price-books';

/**
 * The Pricing page's words with the US book's figures filled in (T-214l): the plans, the line under the heading and
 * the questions, in any language. Every figure is read from the price book; the catalogs hold only placeholders,
 * so English and every translation quote the same prices.
 */
export type PlanId = 'pact' | 'team' | 'venture-raise' | 'firm';
export interface PlanCopy {
  readonly name: string;
  readonly audience: string;
  readonly price: string | null;
  readonly cadence: string;
  readonly alternatives: readonly string[];
  readonly includes: readonly string[];
}

const [firstBand] = US_BOOK.bands;
const TEAM = bookPlan(US_BOOK, 'TEAM');
const FIRM = bookPlan(US_BOOK, 'FIRM');
/** One worked example, from the engine: what a $100M deal costs. */
const WORKED = usQuote('100000000');
/** The worked year (T-215): ten $100M deals, one at a time and on Team. */
export const TEAM_YEAR = usPlanYear('TEAM', TEAM.includedPacts, '100000000');

export function pricingCopy(words: Messages['pricing']) {
  const discount = planDiscount(TEAM);
  const team = { discount, deals: TEAM.includedPacts, prepaid: usd(TEAM.prepaidAmount), size: TEAM_YEAR.size, plan: TEAM_YEAR.plan, single: TEAM_YEAR.single };
  const { pact, venture, firm } = words.plans;
  const plans: Readonly<Record<PlanId, PlanCopy>> = {
    pact: {
      name: pact.name,
      audience: pact.audience,
      price: usd(US_BOOK.fixedFee),
      cadence: fill(pact.cadence, { rate: bpsPercent(firstBand?.bps ?? '0'), cap: usd(US_BOOK.variableCap) }),
      alternatives: [],
      includes: pact.includes.map((line) => fill(line, { size: WORKED.size, total: WORKED.total })),
    },
    team: {
      name: words.plans.team.name,
      audience: words.plans.team.audience,
      price: fill(words.plans.team.price, { discount }),
      cadence: fill(words.plans.team.cadence, team),
      alternatives: [],
      includes: words.plans.team.includes.map((line) => fill(line, team)),
    },
    'venture-raise': {
      name: venture.name,
      audience: venture.audience,
      price: usd(VENTURE_PRICES.monthly),
      cadence: venture.cadence,
      alternatives: venture.alternatives.map((line) => fill(line, { yearly: usd(VENTURE_PRICES.yearly), round: usd(VENTURE_PRICES.round) })),
      includes: venture.includes,
    },
    firm: { name: firm.name, audience: firm.audience, price: fill(firm.price, { discount: planDiscount(FIRM) }), cadence: firm.cadence, alternatives: [], includes: firm.includes },
  };
  const values = { ...team, firmDiscount: planDiscount(FIRM), setup: usd(SSO_ADD_ON.setup), connection: usd(SSO_ADD_ON.perConnectionYearly) };
  return {
    plans,
    title: words.title,
    body: fill(words.body, { fixed: usd(US_BOOK.fixedFee) }),
    subhead: words.subhead,
    questions: words.questions.map((item) => ({ q: item.q, a: fill(item.a, values) })),
    teamYear: TEAM_YEAR,
  };
}
