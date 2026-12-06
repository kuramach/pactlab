import { D } from '../../metrics/decimal';
import { findMatch, MAX_CITED, type PackRule, type PackRuleEvidence, type PackRulePage } from '../rule-types';
import { MULTIFAMILY_HISTORY_RULES } from './history-rules';
import { MARKET_RENT, marketComparison } from './market-rents';
import { amount, DELINQUENCY, grouped, INSPECTION, lossToLease, of, pct, T12, total, UNIT } from './shared';

export const MULTIFAMILY_INSURANCE_THRESHOLDS = { premiumMaterialityPct: '0.10', deductiblePct: '0.05' } as const;

const INSURANCE_PRO_FORMA = /(?:annual\s+)?insurance\s+(?:premium\s+)?(?:assumption|pro[- ]forma)\s*:?\s*([A-Z]{3})\s*([0-9][0-9,]*(?:\.[0-9]+)?)(?:\s*\((declining|flat|level)\))?/i;
const INSURANCE_RESERVE = /insurance\s+deductible\s+reserve\s*:?\s*([A-Z]{3})\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
const moneyInPage = (pages: readonly PackRulePage[], pattern: RegExp) => findMatch(pages, pattern);
const insuranceMoney = (value: InstanceType<typeof D>) => {
  const [whole = '0', fraction = '00'] = value.toFixed(2).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
};
const isBound = (quote: PackRuleEvidence) => quote.canonical['quote_status']?.toUpperCase() === 'BOUND';
const sourceLabel = (quote: PackRuleEvidence) => isBound(quote) ? 'bound renewal quote' : 'broker indication (unbound)';

export const MULTIFAMILY_INSURANCE_REPRICING: PackRule = {
  id: 'multifamily-insurance-repricing', version: '2', evidenceTypes: ['multifamily.insurance_quote', 'finance.pnl_line', UNIT], readsDocuments: true,
  detect: ({ evidence, pages }) => {
    const quotes = of(evidence, 'multifamily.insurance_quote');
    const insuranceLines = of(evidence, 'finance.pnl_line').filter((row) => /insurance/i.test(row.canonical['account'] ?? '') && !/refund/i.test(row.canonical['account'] ?? ''));
    const periods = [...new Set(insuranceLines.map((row) => row.canonical['month'] ?? ''))].sort();
    const latestPeriod = periods.at(-1);
    const trailingPeriods = latestPeriod && /^\d{4}-\d{2}$/.test(latestPeriod) ? new Set(periods.slice(-12)) : new Set(latestPeriod ? [latestPeriod] : []);
    const pnl = insuranceLines.filter((row) => trailingPeriods.has(row.canonical['month'] ?? ''));
    const inPlace = total(pnl, 'amount');
    const doors = of(evidence, UNIT).length;
    const findings: ReturnType<PackRule['detect']>[number][] = [];
    if (pnl.length > 0 && quotes.length === 0) findings.push({
      key: 'insurance-quote-missing', domain: 'FINANCIAL', title: 'Insurance renewal quote not evidenced',
      description: `The T-12 insurance line is ${insuranceMoney(inPlace)}; a renewal quote is not in evidence, so the priced premium cannot be compared.`,
      severity: 'MEDIUM', confidence: 'HIGH', direction: 0, directionRationale: 'This is a missing-evidence gap, not a price adjustment.', evidenceIds: pnl.slice(0, MAX_CITED).map((row) => row.id),
    });
    const quote = quotes[0];
    const premium = quote ? amount(quote, 'total_premium') : new D(0);
    const threshold = new D(MULTIFAMILY_INSURANCE_THRESHOLDS.premiumMaterialityPct);
    if (quote && pnl.length > 0 && inPlace.greaterThan(0)) {
      const delta = premium.minus(inPlace);
      if (delta.greaterThan(0) && delta.div(inPlace).greaterThanOrEqualTo(threshold)) findings.push({
        key: `insurance-stale:${quote.id}`, domain: 'FINANCIAL', title: 'T-12 insurance premium below quote',
        description: `The T-12 insurance line is ${insuranceMoney(inPlace)} and the ${sourceLabel(quote)} is ${insuranceMoney(premium)}; the increase is ${insuranceMoney(delta)} (${doors ? `${insuranceMoney(delta.div(doors))} per door` : 'per-door delta unavailable without a unit count'}).`,
        severity: 'HIGH', confidence: 'HIGH', direction: -1, directionRationale: 'The in-place insurance line is materially below the supplied renewal figure.', evidenceIds: [quote.id, ...pnl.slice(0, MAX_CITED - 1).map((row) => row.id)],
      });
    }
    const proForma = moneyInPage(pages, INSURANCE_PRO_FORMA);
    if (proForma && quote && isBound(quote)) {
      const assumption = figure(proForma.match[2]);
      const currency = proForma.match[1]?.toUpperCase() ?? '';
      const trend = (proForma.match[3] ?? '').toLowerCase();
      if (premium.greaterThan(assumption) && (trend === 'declining' || trend === 'flat' || premium.greaterThan(assumption.times(new D(1).plus(threshold))))) findings.push({
        key: `insurance-proforma-shortfall:${quote.id}:${proForma.page.documentId}:${proForma.page.pageNumber}`, domain: 'FINANCIAL', title: 'Pro forma insurance assumption below quote',
        description: `The pro forma insurance assumption is ${currency} ${insuranceMoney(assumption)}${trend ? ` (${trend})` : ''}; the ${sourceLabel(quote)} is ${insuranceMoney(premium)}.`,
        severity: 'HIGH', confidence: 'HIGH', direction: -1, directionRationale: 'The supplied renewal figure contradicts the pro forma insurance assumption.', evidenceIds: [quote.id],
        quotes: [{ documentId: proForma.page.documentId, pageNumber: proForma.page.pageNumber, quote: proForma.quote }],
      });
      else if (premium.lessThan(assumption)) findings.push({
        key: `insurance-proforma-cushion:${quote.id}:${proForma.page.documentId}:${proForma.page.pageNumber}`, domain: 'FINANCIAL', title: 'Insurance assumption above verified quote',
        description: `The pro forma insurance assumption is ${currency} ${insuranceMoney(assumption)} and the ${sourceLabel(quote)} is ${insuranceMoney(premium)}. The difference is ${insuranceMoney(assumption.minus(premium))} of buyer-side cushion, not a price increase.`,
        severity: 'LOW', confidence: 'HIGH', direction: 1, directionRationale: 'A supplied quote below the buyer assumption confirms a buyer-side cushion only.',
        valueConfirmation: { valueDriver: 'Insurance assumption above supplied quote', impliedValue: null, basis: `Pro forma ${currency} ${insuranceMoney(assumption)} less ${sourceLabel(quote)} ${insuranceMoney(premium)}; buyer-confidential cushion only.` },
        evidenceIds: [quote.id], quotes: [{ documentId: proForma.page.documentId, pageNumber: proForma.page.pageNumber, quote: proForma.quote }],
      });
    }
    if (quote) {
      const storm = amount(quote, 'named_storm_deductible');
      const insured = amount(quote, 'insured_value');
      if (storm.greaterThan(0) && insured.greaterThan(0) && storm.div(insured).greaterThan(new D(MULTIFAMILY_INSURANCE_THRESHOLDS.deductiblePct))) {
        const reserve = moneyInPage(pages, INSURANCE_RESERVE);
        const reserved = reserve ? figure(reserve.match[2]) : new D(0);
        const unreserved = storm.minus(reserved).greaterThan(0);
        findings.push({
          key: `insurance-storm-deductible:${quote.id}`, domain: 'PROPERTY', title: unreserved ? 'Named-storm deductible exposure is not reserved' : 'Named-storm deductible exposure',
          description: `The named-storm deductible is ${insuranceMoney(storm)} (${pct(storm.div(insured))} of insured value ${insuranceMoney(insured)}); the capital plan reserves ${insuranceMoney(reserved)}${unreserved ? `, leaving ${insuranceMoney(storm.minus(reserved))} unreserved` : ''}. This compares supplied figures and is not an insurance adequacy opinion.`,
          severity: unreserved ? 'HIGH' : 'INFO', confidence: 'HIGH', direction: unreserved ? -1 : 0, directionRationale: unreserved ? 'The capital plan does not reserve the supplied deductible exposure.' : 'The deductible is compared with the supplied insured value as information only.',
          evidenceIds: [quote.id], ...(reserve ? { quotes: [{ documentId: reserve.page.documentId, pageNumber: reserve.page.pageNumber, quote: reserve.quote }] } : {}),
        });
      }
    }
    return findings;
  },
};

/**
 * Multifamily pack rules (T-059, ADR 0008 pack 7). Deterministic, versioned,
 * decimal-only; drafts for a reviewer. Upside (loss-to-lease) is confirmed
 * value, never a reason to pay more.
 */
const STATED_NOI = /net operating income\s*:?\s*([A-Z]{3})\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
const CAPITAL_PLAN = /capital plan\s*:?\s*([A-Z]{3})\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
const figure = (text: string | undefined) => new D((text ?? '0').replaceAll(',', ''));

export const MULTIFAMILY_OM_NOI: PackRule = {
  id: 'multifamily-om-noi',
  version: '1',
  evidenceTypes: [T12],
  readsDocuments: true,
  detect: ({ evidence, pages }) => {
    const months = of(evidence, T12);
    const stated = findMatch(pages, STATED_NOI);
    if (months.length === 0 || !stated) return [];
    const actual = total(months, 'net_operating_income');
    const claimed = figure(stated.match[2]);
    if (actual.lessThanOrEqualTo(0) || claimed.lessThanOrEqualTo(actual.times('1.02'))) return [];
    const currency = stated.match[1]?.toUpperCase() ?? '';
    return [
      {
        key: `${stated.page.documentId}:${stated.page.pageNumber}`,
        domain: 'FINANCIAL',
        title: 'Offering memorandum NOI above the T-12',
        description: `The memorandum states net operating income of ${currency} ${grouped(claimed)}; the trailing twelve months sum to ${currency} ${grouped(actual)} (${pct(claimed.div(actual).minus(1))} higher). The memorandum's figure uses pro-forma rents.`,
        severity: 'HIGH',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'Value the property on the T-12 NOI; the memorandum figure is pro forma, so no separate price adjustment.',
        evidenceIds: months.slice(0, MAX_CITED).map((row) => row.id),
        quotes: [{ documentId: stated.page.documentId, pageNumber: stated.page.pageNumber, quote: stated.quote }],
      },
    ];
  },
};

export const MULTIFAMILY_DEFERRED_MAINTENANCE: PackRule = {
  id: 'multifamily-deferred-maintenance',
  version: '1',
  evidenceTypes: [INSPECTION, UNIT],
  readsDocuments: true,
  detect: ({ evidence, pages }) => {
    const repairs = of(evidence, INSPECTION).filter((row) => amount(row, 'estimated_repair_cost').greaterThan(0));
    const plan = findMatch(pages, CAPITAL_PLAN);
    if (repairs.length === 0 || !plan) return [];
    const estimate = total(repairs, 'estimated_repair_cost');
    const budget = figure(plan.match[2]);
    if (estimate.lessThanOrEqualTo(budget)) return [];
    const currency = plan.match[1]?.toUpperCase() ?? '';
    const doors = of(evidence, UNIT).length || of(evidence, INSPECTION).length;
    return [
      {
        key: `${plan.page.documentId}:${plan.page.pageNumber}`,
        domain: 'PROPERTY',
        title: 'Deferred maintenance above the capital plan',
        description: `Unit inspections estimate ${currency} ${grouped(estimate)} of repairs (${currency} ${grouped(estimate.div(doors))} per door across ${doors} units) against a ${currency} ${grouped(budget)} capital plan.`,
        severity: estimate.greaterThan(budget.times('1.25')) ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        pricedRisk: {
          type: 'REMEDIATION_COST',
          currency,
          low: estimate.minus(budget).toFixed(2),
          high: estimate.toFixed(2),
          basis: 'Inspection repair estimates; low end is the excess over the capital plan, high end the full estimate if the plan is not funded.',
        },
        evidenceIds: repairs.slice(0, MAX_CITED).map((row) => row.id),
        quotes: [{ documentId: plan.page.documentId, pageNumber: plan.page.pageNumber, quote: plan.quote }],
      },
    ];
  },
};

export const MULTIFAMILY_DELINQUENCY_CONCENTRATION: PackRule = {
  id: 'multifamily-delinquency-concentration',
  version: '1',
  evidenceTypes: [DELINQUENCY],
  detect: ({ evidence }) => {
    const rows = of(evidence, DELINQUENCY);
    if (rows.length < 2) return [];
    const byBuilding = new Map<string, typeof rows>();
    for (const row of rows) {
      const building = row.canonical['building'] ?? '';
      byBuilding.set(building, [...(byBuilding.get(building) ?? []), row]);
    }
    const [building, units] = [...byBuilding.entries()].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]))[0] ?? ['', []];
    const share = new D(units.length).div(rows.length);
    if (units.length < 2 || share.lessThan('0.5')) return [];
    return [
      {
        key: `building:${building}`,
        domain: 'OPERATIONAL',
        title: `Delinquency concentrated in Building ${building}`,
        description: `${units.length} of ${rows.length} delinquent units (${pct(share)}) are in Building ${building}, owing ${grouped(total(units, 'balance_due'))} in the deal's currency.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A collections covenant and a downside case, not a price term.',
        evidenceIds: units.slice(0, MAX_CITED).map((row) => row.id),
      },
    ];
  },
};

export const MULTIFAMILY_LOSS_TO_LEASE: PackRule = {
  id: 'multifamily-loss-to-lease',
  version: '1',
  evidenceTypes: [UNIT],
  detect: ({ evidence }) => {
    const ltl = lossToLease(of(evidence, UNIT));
    if (!ltl || ltl.ratio.lessThanOrEqualTo('0.02')) return [];
    return [
      {
        key: 'occupied-units',
        domain: 'PROPERTY',
        title: 'Loss-to-lease (upside, not price)',
        description: `Occupied units rent ${pct(ltl.ratio)} below market: ${grouped(ltl.monthlyGap.times(12))} a year in the deal's currency if leases reset to market. Confirmed value — never a reason to pay more.`,
        severity: 'LOW',
        confidence: 'MEDIUM',
        direction: 1,
        valueConfirmation: {
          valueDriver: 'Below-market in-place rents (loss-to-lease)',
          impliedValue: null,
          basis: `Rent roll: market rent exceeds in-place rent by ${pct(ltl.ratio)} across occupied units (${grouped(ltl.monthlyGap.times(12))} a year).`,
        },
        evidenceIds: ltl.units.slice(0, MAX_CITED).map((row) => row.id),
      },
    ];
  },
};

/** The rule drafts when at least this share of occupied units with an estimate rent below the RentCast range (T-158). */
export const BELOW_MARKET_RANGE_SHARE = '0.25';
/** …and at least this many units: one cheap unit is not a pattern. */
export const BELOW_MARKET_RANGE_MIN_UNITS = 2;

/**
 * In-place rents below the market range (T-158): occupied units whose rent is under the low end of the RentCast
 * estimate range for their floor plan. Upside, like loss-to-lease: confirmed value, never a reason to pay more.
 * Cites the estimates first (so they always survive the cap) and then the units.
 */
export const MULTIFAMILY_BELOW_MARKET_RANGE: PackRule = {
  id: 'multifamily-below-market-range',
  version: '1',
  evidenceTypes: [UNIT, MARKET_RENT],
  detect: ({ evidence }) => {
    const { covered } = marketComparison(of(evidence, UNIT), evidence);
    const below = covered.filter(({ unit, estimate }) => amount(unit, 'in_place_rent').lessThan(amount(estimate, 'rent_range_low')));
    if (covered.length === 0 || below.length < BELOW_MARKET_RANGE_MIN_UNITS) return [];
    const share = new D(below.length).div(covered.length);
    if (share.lessThan(BELOW_MARKET_RANGE_SHARE)) return [];
    const gap = below.reduce((sum, { unit, estimate }) => sum.plus(amount(estimate, 'rent')).minus(amount(unit, 'in_place_rent')), new D(0));
    const estimates = [...new Set(below.map(({ estimate }) => estimate.id))];
    const plans = [...new Set(below.map(({ estimate }) => estimate.canonical['floor_plan_label'] ?? estimate.canonical['floor_plan'] ?? ''))].join(', ');
    const retrieved = [...new Set(below.map(({ estimate }) => estimate.canonical['retrieved_on'] ?? ''))].sort().join(', ');
    return [
      {
        key: 'occupied-units-vs-rentcast',
        domain: 'PROPERTY',
        title: 'In-place rents below the market range (RentCast)',
        description: `${below.length} of ${covered.length} occupied units with a market estimate (${pct(share)}) rent below the low end of the RentCast range for their floor plan (${plans}; retrieved ${retrieved}). The rule drafts at ${pct(new D(BELOW_MARKET_RANGE_SHARE))} of units or more. Leased up to the estimates they would add ${grouped(gap.times(12))} a year in the deal's currency. Market data, not a price: confirm with a local rent survey.`,
        severity: 'LOW',
        confidence: 'MEDIUM',
        direction: 1,
        valueConfirmation: {
          valueDriver: 'In-place rents below the market range (RentCast)',
          impliedValue: null,
          basis: `RentCast estimates: ${below.length} of ${covered.length} occupied units (${pct(share)}) below the low end of the range; ${grouped(gap.times(12))} a year to the estimates.`,
        },
        evidenceIds: [...estimates, ...below.map(({ unit }) => unit.id)].slice(0, MAX_CITED),
      },
    ];
  },
};

export const MULTIFAMILY_RULES: readonly PackRule[] = [MULTIFAMILY_OM_NOI, MULTIFAMILY_DEFERRED_MAINTENANCE, MULTIFAMILY_DELINQUENCY_CONCENTRATION, MULTIFAMILY_LOSS_TO_LEASE, MULTIFAMILY_BELOW_MARKET_RANGE, ...MULTIFAMILY_HISTORY_RULES, MULTIFAMILY_INSURANCE_REPRICING];
