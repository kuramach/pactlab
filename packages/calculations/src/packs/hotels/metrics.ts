import { D } from '../../metrics/decimal';
import type { MetricCalculator } from '../calculators';
import { INVOICE_LINE, monthName } from '../common';
import { packHistory, withHistory } from '../history';
import type { PackMetric, PackMetricsInput, PackMetricsReport } from '../metrics-types';
import { PNL_LINE } from '../pnl-trend';
import {
  AGREEMENT,
  agreements,
  BENCHMARK,
  brandFeeYears,
  CAPEX_LINE,
  hotelsAnalysisDate,
  HOTELS_OPERATIONS_VERSION,
  OPERATING,
  operatingFigures,
  PIP_ITEM,
  pipFunding,
  revparIndex,
  seasonality,
} from './operations';
import { HOTELS_HISTORY } from './rules';

type Decimal = InstanceType<typeof D>;
const ratio = (value: Decimal) => value.toFixed(4);
const cash = (value: Decimal) => value.toFixed(2);

/**
 * The hotels pack's figures (T-166): from the operating history, occupancy, ADR and RevPAR over the trailing twelve
 * months and the strongest month's room revenue against the weakest (monthly seasonality); from the STR report, the
 * RevPAR index; from the PIP and the owner's capex budget, the PIP estimate and what no budget line funds; from the
 * agreements register, the franchise's remaining term at the analysis date; from the P&L, brand fees ÷ rooms revenue
 * in the latest year. The years side by side read the P&L with occupancy, ADR and RevPAR. The rules measure the
 * franchise and the PIP from the expected closing a document states; these figures read the imports as they are.
 */
export function hotelsMetrics(input: PackMetricsInput): PackMetricsReport {
  const operating = operatingFigures(input.evidence);
  const index = revparIndex(input.evidence);
  const season = seasonality(input.evidence);
  const asOf = hotelsAnalysisDate(input.evidence);
  const funding = pipFunding(input.evidence, null);
  const unfunded = funding.reduce((sum, entry) => sum.plus(entry.shortfall), new D(0));
  const franchise = agreements(input.evidence).find((agreement) => agreement.kind === 'franchise' && agreement.expiresOn) ?? null;
  const fees = brandFeeYears(input.evidence).filter((year) => year.ratio !== null).at(-1) ?? null;
  const needs = (what: string, targets: readonly string[]) => ({ value: null, unavailableReason: `Import the ${what}.`, needs: targets });
  const needHistory = needs('operating history', ['HOTELS_OPERATING_HISTORY']);
  const window = operating ? ` (${monthName(operating.window.from)} to ${monthName(operating.window.to)})` : '';
  const months = operating?.window.rows.length ?? 0;
  const remaining = franchise?.expiresOn && asOf ? new D(Date.parse(`${franchise.expiresOn}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)).div(86_400_000).div('365.25') : null;
  const metrics: PackMetric[] = [
    { key: 'occupancy', label: `Occupancy${window}`, unit: 'RATIO', formula: 'Σ rooms sold ÷ Σ rooms available, trailing twelve months', sourceCount: months, ...(operating?.occupancy ? { value: ratio(operating.occupancy) } : needHistory) },
    { key: 'adr', label: `ADR${window}`, unit: 'MONEY', formula: 'Σ room revenue ÷ Σ rooms sold, trailing twelve months', sourceCount: months, ...(operating?.adr ? { value: cash(operating.adr) } : needHistory) },
    { key: 'revpar', label: `RevPAR${window}`, unit: 'MONEY', formula: 'Σ room revenue ÷ Σ rooms available, trailing twelve months', sourceCount: months, ...(operating?.revpar ? { value: cash(operating.revpar) } : needHistory) },
    {
      key: 'revpar_index',
      label: index ? `RevPAR index against the competitive set (${monthName(index.window.from)} to ${monthName(index.window.to)})` : 'RevPAR index against the competitive set',
      unit: 'RATIO',
      formula: 'Σ the hotel’s RevPAR ÷ Σ the competitive set’s RevPAR, STR report, trailing twelve months (100% is a fair share)',
      sourceCount: index?.window.rows.length ?? 0,
      ...(index ? { value: ratio(index.index.div(100)) } : needs('STR benchmark report', ['HOTELS_STR_BENCHMARK'])),
    },
    {
      key: 'seasonality',
      label: season ? `Strongest month ÷ weakest, room revenue (${monthName(season.peak.canonical['month'] ?? '')} ÷ ${monthName(season.trough.canonical['month'] ?? '')})` : 'Strongest month ÷ weakest, room revenue',
      unit: 'COUNT',
      formula: 'The trailing twelve months’ highest monthly room revenue ÷ the lowest (monthly operating history)',
      sourceCount: season?.window.rows.length ?? 0,
      ...(season ? { value: season.ratio.toFixed(2) } : needs('operating history by month, twelve months at least', ['HOTELS_OPERATING_HISTORY'])),
    },
    { key: 'pip_estimate', label: 'PIP estimate, every item', unit: 'MONEY', formula: 'Σ estimated cost, PIP schedule', sourceCount: funding.length, ...(funding.length ? { value: cash(funding.reduce((sum, entry) => sum.plus(entry.item.cost), new D(0))) } : needs('PIP schedule', ['HOTELS_PIP_SCHEDULE'])) },
    {
      key: 'pip_unfunded',
      label: 'PIP not funded by the owner’s capex budget',
      unit: 'MONEY',
      formula: 'Σ (each PIP item’s estimate − the budget lines naming it, in a year no later than it falls due)',
      sourceCount: funding.length,
      ...(funding.length && input.evidence.some((row) => row.evidenceType === CAPEX_LINE) ? { value: cash(unfunded) } : needs('PIP schedule and the capex budget', ['HOTELS_PIP_SCHEDULE', 'HOTELS_CAPEX_BUDGET'])),
    },
    {
      key: 'franchise_years_left',
      label: franchise ? `Franchise term remaining, years (${franchise.agreementId})` : 'Franchise term remaining, years',
      unit: 'COUNT',
      formula: 'Years from the analysis date to the franchise’s expiry on the agreements register (the rules measure from the expected closing and read the agreement)',
      sourceCount: franchise ? 1 : 0,
      ...(remaining ? { value: D.max(0, remaining).toFixed(1) } : needs('franchise and management agreements register', ['HOTELS_AGREEMENTS'])),
    },
    {
      key: 'brand_fee_ratio',
      label: fees ? `Brand fees ÷ rooms revenue (${fees.year})` : 'Brand fees ÷ rooms revenue',
      unit: 'RATIO',
      formula: 'Franchise and brand fee lines ÷ rooms revenue, latest fiscal year of the imported P&L',
      sourceCount: fees?.evidenceIds.length ?? 0,
      ...(fees?.ratio ? { value: ratio(fees.ratio) } : needs('P&L by year', ['FINANCIAL_PNL'])),
    },
  ];
  // The years side by side (ADR 0057): the P&L with occupancy, ADR and RevPAR; occupancy carries a History strip.
  const history = packHistory(HOTELS_HISTORY, input.evidence, input);
  return {
    calculator: 'hotels-operations',
    version: HOTELS_OPERATIONS_VERSION,
    currency: input.currency,
    metrics: metrics.map((metric) => (metric.key === 'occupancy' ? withHistory(metric, history, 'occupancy') : metric)),
    history: history.table,
  };
}

export const HOTELS_METRICS_CALCULATOR: MetricCalculator<PackMetricsInput, PackMetricsReport> = {
  id: 'hotels-operations',
  version: HOTELS_OPERATIONS_VERSION,
  evidenceTypes: [OPERATING, BENCHMARK, AGREEMENT, PIP_ITEM, CAPEX_LINE, INVOICE_LINE, PNL_LINE],
  compute: hotelsMetrics,
};
