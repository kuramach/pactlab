import { D, parseDecimal } from '../../metrics/decimal';
import { monthOf } from '../../metrics/months';
import { grouped, monthName, percent } from '../common';
import { MAX_CITED, type PackRule, type PackRuleEvidence, type PackRuleProposal } from '../rule-types';
import { monthlyRevenue } from './rules';

/**
 * The AI inference-cost lens of the software pack (T-220, lens `software.ai-cost`): what the target pays model
 * providers, tested against the seller's own plan and the provider contracts in the room. It reads three imports
 * (invoices and usage exports, the AI-attributed ARR the seller states, the provider contract terms) and nothing
 * more: no provider pricing forecast, no estimate from headcount, feature counts or token guesses, and no
 * attribution of revenue to AI features (the pack only repeats what the seller states). Decimal only; each
 * finding a DRAFT a reviewer decides.
 */
export const SOFTWARE_AI_COST_VERSION = 'software-ai-cost-1';

export const SOFTWARE_AI_COST_EVIDENCE = {
  COST: 'software.ai_cost',
  ARR: 'software.ai_attributed_arr',
  TERMS: 'software.ai_provider_terms',
} as const;
export const SOFTWARE_AI_COST_EVIDENCE_TYPES = Object.values(SOFTWARE_AI_COST_EVIDENCE);

/** The lens's thresholds, versioned with the pack: rule bodies read these and hold no numbers of their own. */
export const SOFTWARE_AI_COST_THRESHOLDS = {
  /** A period's spend above its plan by more than this share of the plan is materially over plan. */
  overPlanShare: '0.10',
  /** One provider carrying more than this share of the evidenced AI spend is a concentration. */
  providerConcentrationShare: '0.60',
} as const;

export const SOFTWARE_AI_COST_CONVENTIONS = [
  'Spend and usage are the providers’ invoices and usage exports as imported (one row per provider and month), confirmed by a person at import; Pactlab never estimates them.',
  'Plan: the seller’s own plan figure for the same provider and month, as the export states it. A month where any provider row has no plan figure has no plan, and is not tested.',
  'Over plan: a month’s spend above its plan by more than the pack threshold (SOFTWARE_AI_COST_THRESHOLDS.overPlanShare) of the plan.',
  'Inference cost as a share of revenue: the month’s AI spend ÷ the month’s recurring revenue from the billing export (invoice lines spread over their service periods), when both are in one currency.',
  'Inference cost per unit of AI-attributed ARR: the month’s AI spend ÷ one twelfth of the AI-attributed ARR the seller states, from the latest statement at or before that month. The pack does not attribute revenue to AI features; a claim the seller has not stated is shown as unstated.',
  'Provider concentration: a provider’s share of all evidenced AI spend. Price protection is the provider terms as imported (a fixed or capped price in force through the latest evidenced month); the pack tests stated terms against evidenced spend and forecasts no provider pricing.',
];

type Decimal = InstanceType<typeof D>;

const text = (row: PackRuleEvidence, name: string) => (row.canonical[name] ?? '').trim();
const decimal = (row: PackRuleEvidence, name: string): Decimal | null => parseDecimal(text(row, name).replaceAll(',', '') || null);
const monthIn = (row: PackRuleEvidence, name: string) => (/^\d{4}-\d{2}/.test(text(row, name)) ? monthOf(text(row, name)) : null);
const cited = (ids: readonly string[]) => [...new Set(ids)].slice(0, MAX_CITED);
const key = (provider: string) => provider.trim().toLowerCase();

export interface AiCostRow {
  readonly id: string;
  readonly provider: string;
  readonly month: string;
  readonly currency: string;
  readonly spend: Decimal;
  readonly plan: Decimal | null;
  readonly units: Decimal | null;
  readonly unit: string | null;
}

export interface AiProviderTerms {
  readonly id: string;
  readonly provider: string;
  /** The stated protection: `fixed`, `capped` or `none`; anything else reads as not stated. */
  readonly protection: string;
  readonly until: string | null;
  readonly statement: string | null;
}

/** The invoices and usage exports as imported; a row with no provider, month or spend is left out, never guessed. */
export function aiCostRows(evidence: readonly PackRuleEvidence[]): AiCostRow[] {
  const rows: AiCostRow[] = [];
  for (const row of evidence) {
    if (row.evidenceType !== SOFTWARE_AI_COST_EVIDENCE.COST) continue;
    const month = monthIn(row, 'period');
    const spend = decimal(row, 'spend');
    if (!text(row, 'provider') || !month || !spend || spend.lt(0)) continue;
    rows.push({ id: row.id, provider: text(row, 'provider'), month, currency: text(row, 'currency'), spend, plan: decimal(row, 'plan_spend'), units: decimal(row, 'usage_units'), unit: text(row, 'usage_unit') || null });
  }
  return rows.sort((a, b) => a.month.localeCompare(b.month) || a.provider.localeCompare(b.provider));
}

export function aiProviderTerms(evidence: readonly PackRuleEvidence[]): AiProviderTerms[] {
  return evidence
    .filter((row) => row.evidenceType === SOFTWARE_AI_COST_EVIDENCE.TERMS && text(row, 'provider'))
    .map((row) => ({ id: row.id, provider: text(row, 'provider'), protection: text(row, 'price_protection'), until: monthIn(row, 'protected_until'), statement: text(row, 'protection_terms') || null }));
}

export interface AiCostPeriod {
  readonly month: string;
  readonly spend: Decimal;
  /** The seller's plan for the month; null unless every provider row of the month states one. */
  readonly plan: Decimal | null;
  readonly units: Decimal | null;
  readonly evidenceIds: readonly string[];
}

/** Spend by month in one currency; null when the rows mix currencies (nothing is converted or guessed). */
export function aiCostPeriods(rows: readonly AiCostRow[]): { currency: string; periods: AiCostPeriod[] } | null {
  const currencies = new Set(rows.map((row) => row.currency));
  if (rows.length === 0 || currencies.size !== 1) return null;
  const months = [...new Set(rows.map((row) => row.month))].sort();
  const periods = months.map((month) => {
    const inMonth = rows.filter((row) => row.month === month);
    const planned = inMonth.every((row) => row.plan !== null);
    const unitNames = new Set(inMonth.map((row) => row.unit));
    return {
      month,
      spend: inMonth.reduce((sum, row) => sum.plus(row.spend), new D(0)),
      plan: planned ? inMonth.reduce((sum, row) => sum.plus(row.plan ?? 0), new D(0)) : null,
      // Usage adds up only where every row counts the same unit.
      units: unitNames.size === 1 && inMonth.every((row) => row.units !== null) ? inMonth.reduce((sum, row) => sum.plus(row.units ?? 0), new D(0)) : null,
      evidenceIds: inMonth.map((row) => row.id),
    };
  });
  return { currency: [...currencies][0] ?? '', periods };
}

const overPlan = (period: AiCostPeriod) => (period.plan && period.plan.gt(0) ? period.spend.minus(period.plan).div(period.plan) : null);

/** AI spend materially over the seller's plan in the months evidenced. */
export const SAAS_AI_OVER_PLAN: PackRule = {
  id: 'saas-ai-over-plan',
  version: '1',
  evidenceTypes: [SOFTWARE_AI_COST_EVIDENCE.COST],
  detect: ({ evidence }) => {
    const model = aiCostPeriods(aiCostRows(evidence));
    if (!model) return [];
    const planned = model.periods.filter((period) => overPlan(period) !== null);
    const over = planned.filter((period) => (overPlan(period) as Decimal).gt(SOFTWARE_AI_COST_THRESHOLDS.overPlanShare));
    if (over.length === 0) return [];
    const { currency } = model;
    const lines = over.map((period) => {
      const variance = period.spend.minus(period.plan as Decimal);
      return `${monthName(period.month)}: spend ${currency} ${grouped(period.spend)} against a plan of ${currency} ${grouped(period.plan as Decimal)} (${currency} ${grouped(variance)} over, ${percent(overPlan(period) as Decimal)})`;
    });
    return [
      {
        key: 'over-plan',
        domain: 'FINANCIAL',
        title: 'AI inference spend over plan',
        description:
          `AI spend is more than ${percent(new D(SOFTWARE_AI_COST_THRESHOLDS.overPlanShare))} over the seller’s plan in ${over.length} of ${planned.length} planned months. ${lines.join('; ')}. ` +
          'The gross margin on AI-attributed revenue is worse than the plan the price rests on.',
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'AI gross margin is worse than the plan the price rests on; the reviewer reprices the margin on AI-attributed revenue.',
        evidenceIds: cited(over.flatMap((period) => period.evidenceIds)),
      } satisfies PackRuleProposal,
    ];
  },
};

/** One model provider carrying most of the AI spend, tested against the price protection the contracts state. */
export const SAAS_AI_PROVIDER_CONCENTRATION: PackRule = {
  id: 'saas-ai-provider-concentration',
  version: '1',
  evidenceTypes: [SOFTWARE_AI_COST_EVIDENCE.COST, SOFTWARE_AI_COST_EVIDENCE.TERMS],
  detect: ({ evidence }) => {
    const rows = aiCostRows(evidence);
    const model = aiCostPeriods(rows);
    if (!model) return [];
    const terms = aiProviderTerms(evidence);
    const latest = model.periods.at(-1)?.month ?? '';
    const total = rows.reduce((sum, row) => sum.plus(row.spend), new D(0));
    if (!total.gt(0)) return [];
    const { currency } = model;
    const providers = [...new Set(rows.map((row) => key(row.provider)))].sort();
    const proposals: PackRuleProposal[] = [];
    for (const id of providers) {
      const own = rows.filter((row) => key(row.provider) === id);
      const spend = own.reduce((sum, row) => sum.plus(row.spend), new D(0));
      const share = spend.div(total);
      if (!share.gt(SOFTWARE_AI_COST_THRESHOLDS.providerConcentrationShare)) continue;
      const name = own[0]?.provider ?? id;
      const stated = terms.filter((row) => key(row.provider) === id);
      const inForce = stated.filter((row) => row.protection !== '' && row.protection !== 'none' && (!row.until || row.until >= latest));
      const base = `${name} carries ${percent(share)} of evidenced AI spend (${currency} ${grouped(spend)} of ${currency} ${grouped(total)}, ${monthName(model.periods[0]?.month ?? '')} to ${monthName(latest)}).`;
      const common = { domain: 'FINANCIAL', confidence: 'HIGH' } as const;
      if (terms.length === 0) {
        proposals.push({
          ...common,
          key: `concentration:${id}:no-contract`,
          title: `No AI provider contract in the room for ${name}`,
          description: `${base} No AI provider contract or price-protection term is in the room, so whether the price is protected is unknown: ask the seller for the ${name} agreement. Nothing is assumed either way.`,
          severity: 'LOW',
          direction: 0,
          directionRationale: 'Missing evidence to close before relying on the AI margin; not a price term until the contract says what is protected.',
          evidenceIds: cited(own.map((row) => row.id)),
        });
      } else if (inForce.length > 0) {
        const first = inForce[0] as AiProviderTerms;
        proposals.push({
          ...common,
          key: `concentration:${id}:protected`,
          title: `AI provider concentration with price protection: ${name}`,
          description: `${base} The contract states price protection (${first.protection}${first.until ? `, through ${monthName(first.until)}` : ''})${first.statement ? `: ${first.statement}` : ''}. Recorded for the reviewer; the margin does not rest on the provider’s repricing while it holds.`,
          severity: 'INFO',
          direction: 0,
          directionRationale: 'The stated contract term covers the concentration: recorded with its protection, never a cushion on price.',
          evidenceIds: cited([...own.map((row) => row.id), ...inForce.map((row) => row.id)]),
        });
      } else {
        const lapsed = stated.find((row) => row.protection !== '' && row.protection !== 'none' && row.until && row.until < latest);
        proposals.push({
          ...common,
          key: `concentration:${id}:unprotected`,
          title: `AI provider concentration without price protection: ${name}`,
          description:
            `${base} ${lapsed ? `Its price protection ended in ${monthName(lapsed.until ?? '')}, before ${monthName(latest)}.` : stated.length > 0 ? 'Its contract states no price protection.' : 'No price-protection term for this provider is in evidence.'} ` +
            `The AI feature set’s margin rests on ${name}’s repricing.`,
          severity: 'MEDIUM',
          direction: -1,
          directionRationale: 'The AI feature set’s margin rests on one provider’s repricing, with nothing in the contracts holding the price.',
          evidenceIds: cited([...own.map((row) => row.id), ...stated.map((row) => row.id)]),
        });
      }
    }
    return proposals;
  },
};

export const SOFTWARE_AI_COST_RULES: readonly PackRule[] = [SAAS_AI_OVER_PLAN, SAAS_AI_PROVIDER_CONCENTRATION];

export interface AiCostMetricRow {
  readonly month: string;
  readonly spend: string;
  readonly plan: string | null;
  readonly variance: string | null;
  readonly variancePct: string | null;
  readonly usageUnits: string | null;
  readonly revenue: string | null;
  /** Spend ÷ the month's recurring revenue. */
  readonly shareOfRevenue: string | null;
  /** The AI-attributed ARR the seller states, as of the latest statement at or before the month. */
  readonly aiArr: string | null;
  readonly aiArrAsOf: string | null;
  /** Spend ÷ one twelfth of the stated AI-attributed ARR. */
  readonly costPerAiArr: string | null;
  readonly evidenceIds: readonly string[];
}

export interface AiCostReport {
  readonly lens: 'software.ai-cost';
  readonly version: string;
  readonly currency: string | null;
  readonly periods: readonly AiCostMetricRow[];
  readonly providers: readonly { readonly provider: string; readonly spend: string; readonly share: string }[];
  /** Why a figure is blank and the import that would fill it. */
  readonly asks: readonly { readonly needs: readonly string[]; readonly note: string }[];
  readonly conventions: readonly string[];
}

const ratio = (value: Decimal | null) => (value ? value.toFixed(4) : null);

/** Inference cost as a share of revenue and per unit of AI-attributed ARR, by month, beside the seller's plan where it states one. */
export function aiCostMetrics(evidence: readonly PackRuleEvidence[]): AiCostReport {
  const rows = aiCostRows(evidence);
  const model = aiCostPeriods(rows);
  const revenue = monthlyRevenue(evidence);
  const statements = evidence
    .filter((row) => row.evidenceType === SOFTWARE_AI_COST_EVIDENCE.ARR)
    .flatMap((row) => {
      const month = monthIn(row, 'period');
      const arr = decimal(row, 'ai_arr');
      return month && arr && text(row, 'currency') === (model?.currency ?? '') ? [{ month, arr }] : [];
    })
    .sort((a, b) => a.month.localeCompare(b.month));
  const asks: { needs: string[]; note: string }[] = [];
  if (rows.length === 0) asks.push({ needs: ['SOFTWARE_AI_COST'], note: 'No model-provider invoices or usage exports are imported: ask the seller for them by provider and month.' });
  else if (!model) asks.push({ needs: ['SOFTWARE_AI_COST'], note: 'The AI spend rows are in more than one currency: re-import them in one currency; nothing is converted here.' });
  if (model && statements.length === 0) asks.push({ needs: ['SOFTWARE_AI_ARR'], note: 'The seller has not stated AI-attributed ARR in the room: ask them to state it and where. Pactlab does not attribute revenue to AI features itself, so the claim stays unstated.' });
  if (model && (!revenue || revenue.currency !== model.currency)) asks.push({ needs: ['BILLING_INVOICE_LINE'], note: 'Revenue for the months of AI spend is not available in the same currency: import the billing export to read inference cost as a share of revenue.' });
  const periods = (model?.periods ?? []).map((period): AiCostMetricRow => {
    const planned = period.plan && period.plan.gt(0) ? period.plan : null;
    const monthRevenue = revenue && model && revenue.currency === model.currency && revenue.months.includes(period.month) ? revenue.total(period.month) : null;
    const statement = statements.filter((entry) => entry.month <= period.month).at(-1) ?? null;
    return {
      month: period.month,
      spend: period.spend.toFixed(2),
      plan: period.plan ? period.plan.toFixed(2) : null,
      variance: planned ? period.spend.minus(planned).toFixed(2) : null,
      variancePct: planned ? ratio(period.spend.minus(planned).div(planned)) : null,
      usageUnits: period.units ? period.units.toString() : null,
      revenue: monthRevenue ? monthRevenue.toFixed(2) : null,
      shareOfRevenue: monthRevenue && monthRevenue.gt(0) ? ratio(period.spend.div(monthRevenue)) : null,
      aiArr: statement ? statement.arr.toFixed(2) : null,
      aiArrAsOf: statement?.month ?? null,
      costPerAiArr: statement && statement.arr.gt(0) ? ratio(period.spend.div(statement.arr.div(12))) : null,
      evidenceIds: period.evidenceIds,
    };
  });
  const total = rows.reduce((sum, row) => sum.plus(row.spend), new D(0));
  const providers = [...new Set(rows.map((row) => key(row.provider)))].sort().map((id) => {
    const own = rows.filter((row) => key(row.provider) === id);
    const spend = own.reduce((sum, row) => sum.plus(row.spend), new D(0));
    return { provider: own[0]?.provider ?? id, spend: spend.toFixed(2), share: total.gt(0) ? ratio(spend.div(total)) ?? '0' : '0' };
  });
  return { lens: 'software.ai-cost', version: SOFTWARE_AI_COST_VERSION, currency: model?.currency ?? null, periods, providers, asks, conventions: SOFTWARE_AI_COST_CONVENTIONS };
}
