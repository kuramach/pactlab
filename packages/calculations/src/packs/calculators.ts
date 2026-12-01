import { computeSaasMetrics, prepareWorkspace, type MetricsInput } from '../metrics/metrics';
import { METRICS_ENGINE_VERSION } from '../metrics/types';
import { MULTIFAMILY_METRICS_CALCULATOR } from './multifamily/metrics';
import { MUSIC_METRICS_CALCULATOR } from './music/metrics';
import { ENERGY_METRICS_CALCULATOR } from './energy/metrics';
import { FINTECH_METRICS_CALCULATOR } from './fintech/metrics';
import { HEALTHCARE_METRICS_CALCULATOR } from './healthcare/metrics';
import { CLINICS_METRICS_CALCULATOR } from './clinics/metrics';
import { HOSPITALS_METRICS_CALCULATOR } from './hospitals/metrics';
import { CRE_METRICS_CALCULATOR } from './commercial-property/metrics';
import { HOTELS_METRICS_CALCULATOR } from './hotels/metrics';
import { PHARMA_METRICS_CALCULATOR } from './pharma/metrics';
import { ECOMMERCE_METRICS_CALCULATOR } from './ecommerce/metrics';
import { SERVICES_METRICS_CALCULATOR } from './services/metrics';
import { LAW_METRICS_CALCULATOR } from './law/metrics';
import { TELECOM_METRICS_CALCULATOR } from './telecom/metrics';
import { SPV_METRICS_CALCULATOR } from './spv/metrics';

/**
 * Metric calculators, one per pack family (ADR 0009). Deterministic,
 * decimal-only and versioned; each names the evidence types it reads. The
 * SaaS engine is the software pack's calculator and every pack's until its
 * own ships (T-058+). The first non-revenue calculator (multifamily, T-059)
 * decides how the metrics API serves more than one.
 */
export interface MetricCalculator<Input, Report> {
  readonly id: string;
  readonly version: string;
  readonly evidenceTypes: readonly string[];
  readonly compute: (input: Input) => Report;
}

export const SAAS_METRICS_CALCULATOR: MetricCalculator<MetricsInput, ReturnType<typeof computeSaasMetrics>> = {
  id: 'saas-metrics',
  version: METRICS_ENGINE_VERSION,
  evidenceTypes: ['billing.invoice_line', 'fx.rate', 'management.kpi'],
  compute: (input) => computeSaasMetrics(input, prepareWorkspace(input)),
};

export const METRIC_CALCULATORS: Readonly<Record<string, MetricCalculator<never, unknown>>> = {
  [SAAS_METRICS_CALCULATOR.id]: SAAS_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [MULTIFAMILY_METRICS_CALCULATOR.id]: MULTIFAMILY_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [MUSIC_METRICS_CALCULATOR.id]: MUSIC_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [ENERGY_METRICS_CALCULATOR.id]: ENERGY_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [SPV_METRICS_CALCULATOR.id]: SPV_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [FINTECH_METRICS_CALCULATOR.id]: FINTECH_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [HEALTHCARE_METRICS_CALCULATOR.id]: HEALTHCARE_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [CLINICS_METRICS_CALCULATOR.id]: CLINICS_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [PHARMA_METRICS_CALCULATOR.id]: PHARMA_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [ECOMMERCE_METRICS_CALCULATOR.id]: ECOMMERCE_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [SERVICES_METRICS_CALCULATOR.id]: SERVICES_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [TELECOM_METRICS_CALCULATOR.id]: TELECOM_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [HOSPITALS_METRICS_CALCULATOR.id]: HOSPITALS_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [CRE_METRICS_CALCULATOR.id]: CRE_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [HOTELS_METRICS_CALCULATOR.id]: HOTELS_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
  [LAW_METRICS_CALCULATOR.id]: LAW_METRICS_CALCULATOR as MetricCalculator<never, unknown>,
};
