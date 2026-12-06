import { describe, expect, it } from 'vitest';
import type { PackRuleEvidence } from '../rule-types';
import { aiCostMetrics, SAAS_AI_OVER_PLAN, SAAS_AI_PROVIDER_CONCENTRATION, SOFTWARE_AI_COST_THRESHOLDS } from './ai-cost';

const MONTHS = ['2026-04', '2026-05', '2026-06'];
const cost = (provider: string, month: string, spend: string, plan: string | null, currency = 'USD'): PackRuleEvidence => ({
  id: `${provider}-${month}`,
  evidenceType: 'software.ai_cost',
  sourceRecordId: `${provider}-${month}`,
  canonical: { line_id: `${provider}-${month}`, provider, period: `${month}-01`, currency, spend, plan_spend: plan, usage_units: '10', usage_unit: 'mtokens' },
});
const terms = (provider: string, protection: string, until: string | null = null): PackRuleEvidence => ({
  id: `terms-${provider}`,
  evidenceType: 'software.ai_provider_terms',
  sourceRecordId: `terms-${provider}`,
  canonical: { term_id: `terms-${provider}`, provider, price_protection: protection, protected_until: until, protection_terms: protection === 'none' ? null : 'Price fixed for the term' },
});
const invoice = (month: string, amount: string): PackRuleEvidence => ({
  id: `inv-${month}`,
  evidenceType: 'billing.invoice_line',
  sourceRecordId: `inv-${month}`,
  canonical: { customer_name: 'Alder Co (synthetic)', amount, currency: 'USD', interval: 'month', interval_count: '1', period_start: `${month}-01` },
});
const arr = (month: string, amount: string): PackRuleEvidence => ({
  id: `arr-${month}`,
  evidenceType: 'software.ai_attributed_arr',
  sourceRecordId: `arr-${month}`,
  canonical: { statement_id: `arr-${month}`, period: `${month}-01`, currency: 'USD', ai_arr: amount, source: 'KPI pack p.1' },
});

// Synthetic: Northwind is 92% of spend and runs 40% over plan in May and June; Fabrikam is on plan.
const spend = [
  ...MONTHS.map((month) => cost('Northwind', month, month === '2026-04' ? '900' : '1260', '900')),
  ...MONTHS.map((month) => cost('Fabrikam', month, '100', '100')),
];

describe('AI inference-cost lens', () => {
  it('names spend, plan and variance for each month over plan beyond the threshold', () => {
    const [found] = SAAS_AI_OVER_PLAN.detect({ evidence: spend, pages: [] });
    expect(found).toMatchObject({ key: 'over-plan', direction: -1, domain: 'FINANCIAL' });
    expect(found?.description).toContain('May 2026: spend USD 1,360 against a plan of USD 1,000 (USD 360 over, 36.0%)');
    expect(found?.description).toContain('June 2026: spend USD 1,360 against a plan of USD 1,000');
    expect(found?.description).not.toContain('April 2026');
    expect(found?.description).toContain('in 2 of 3 planned months');
    expect(found?.evidenceIds).toHaveLength(4);
  });

  it('is silent when spend is within the threshold, has no plan or mixes currencies', () => {
    const within = [cost('Northwind', '2026-04', '1050', '1000')];
    expect(SAAS_AI_OVER_PLAN.detect({ evidence: within, pages: [] })).toEqual([]);
    expect(SAAS_AI_OVER_PLAN.detect({ evidence: [cost('Northwind', '2026-04', '9000', null)], pages: [] })).toEqual([]);
    expect(SAAS_AI_OVER_PLAN.detect({ evidence: [...spend, cost('Other', '2026-04', '5', '1', 'EUR')], pages: [] })).toEqual([]);
    // A month where one provider has no plan figure has no plan.
    expect(SAAS_AI_OVER_PLAN.detect({ evidence: [cost('Northwind', '2026-04', '9000', '1000'), cost('Fabrikam', '2026-04', '10', null)], pages: [] })).toEqual([]);
    expect(Number(SOFTWARE_AI_COST_THRESHOLDS.overPlanShare)).toBeGreaterThan(0);
  });

  it('a concentrated provider with no protection is a -1; the small protected provider produces nothing', () => {
    const found = SAAS_AI_PROVIDER_CONCENTRATION.detect({ evidence: [...spend, terms('Fabrikam', 'fixed', '2027-12')], pages: [] });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ key: 'concentration:northwind:unprotected', direction: -1 });
    expect(found[0]?.description).toContain('Northwind carries 91.9% of evidenced AI spend');
    expect(found[0]?.description).toContain('No price-protection term for this provider is in evidence');
    expect(found[0]?.evidenceIds).toContain('Northwind-2026-05');
  });

  it('a stated protection makes it informational with the protection; lapsed or none stays -1', () => {
    const protectedFound = SAAS_AI_PROVIDER_CONCENTRATION.detect({ evidence: [...spend, terms('Northwind', 'fixed', '2027-12')], pages: [] });
    expect(protectedFound[0]).toMatchObject({ key: 'concentration:northwind:protected', direction: 0, severity: 'INFO' });
    expect(protectedFound[0]?.description).toContain('fixed, through December 2027');
    expect(protectedFound[0]?.evidenceIds).toContain('terms-Northwind');
    expect(SAAS_AI_PROVIDER_CONCENTRATION.detect({ evidence: [...spend, terms('Northwind', 'fixed', '2026-05')], pages: [] })[0]).toMatchObject({ direction: -1 });
    expect(SAAS_AI_PROVIDER_CONCENTRATION.detect({ evidence: [...spend, terms('Northwind', 'none')], pages: [] })[0]?.description).toContain('contract states no price protection');
  });

  it('with no provider contract in the room it is a named gap, never an assumption', () => {
    const [gap] = SAAS_AI_PROVIDER_CONCENTRATION.detect({ evidence: spend, pages: [] });
    expect(gap).toMatchObject({ key: 'concentration:northwind:no-contract', direction: 0, title: 'No AI provider contract in the room for Northwind' });
    expect(gap?.description).toContain('Nothing is assumed either way');
  });

  it('no spend evidence means no findings and no metrics rows', () => {
    expect(SAAS_AI_OVER_PLAN.detect({ evidence: [], pages: [] })).toEqual([]);
    expect(SAAS_AI_PROVIDER_CONCENTRATION.detect({ evidence: [], pages: [] })).toEqual([]);
    expect(aiCostMetrics([]).periods).toEqual([]);
    expect(aiCostMetrics([]).asks[0]?.needs).toEqual(['SOFTWARE_AI_COST']);
  });

  it('metrics: share of revenue and per unit of stated AI ARR by month, beside plan; unstated AI ARR asks for it', () => {
    const revenue = MONTHS.map((month) => invoice(month, '10000.00'));
    const report = aiCostMetrics([...spend, ...revenue, arr('2026-05', '12000')]);
    expect(report.currency).toBe('USD');
    expect(report.periods.map((period) => [period.month, period.spend, period.plan, period.variance, period.shareOfRevenue, period.costPerAiArr])).toEqual([
      ['2026-04', '1000.00', '1000.00', '0.00', '0.1000', null],
      ['2026-05', '1360.00', '1000.00', '360.00', '0.1360', '1.3600'],
      ['2026-06', '1360.00', '1000.00', '360.00', '0.1360', '1.3600'],
    ]);
    expect(report.periods[1]).toMatchObject({ aiArr: '12000.00', aiArrAsOf: '2026-05', variancePct: '0.3600', usageUnits: '20' });
    expect(report.providers.map((provider) => [provider.provider, provider.share])).toEqual([['Fabrikam', '0.0806'], ['Northwind', '0.9194']]);
    expect(report.asks).toEqual([]);
    const unstated = aiCostMetrics([...spend, ...revenue]);
    expect(unstated.periods.every((period) => period.aiArr === null && period.costPerAiArr === null)).toBe(true);
    expect(unstated.asks).toEqual([expect.objectContaining({ needs: ['SOFTWARE_AI_ARR'] })]);
    expect(aiCostMetrics(spend).asks.map((ask) => ask.needs[0])).toEqual(['SOFTWARE_AI_ARR', 'BILLING_INVOICE_LINE']);
  });
});
