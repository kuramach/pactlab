import { D } from '../../metrics/decimal';
import type { MetricCalculator } from '../calculators';
import { monthName } from '../common';
import { packHistory, withHistory } from '../history';
import type { PackMetric, PackMetricsInput, PackMetricsReport } from '../metrics-types';
import { PNL_LINE } from '../pnl-trend';
import { itemsAcrossTheLine, ownershipRegimes, regimeFor, STRUCTURE_ITEM, STRUCTURE_REGIME } from '../structure';
import { LAW_HISTORY, ORIGINATION_TOP_TWO_SHARE } from './rules';
import {
  ageingByYear,
  billingRows,
  LAW_AGEING_BAND,
  LAW_BILLING_MONTH,
  LAW_CONFLICT_HIT,
  LAW_ENTITY_ITEM,
  LAW_OFFICE,
  LAW_PARTNER,
  LAW_PRACTICE_VERSION,
  LAW_TRUST_RECONCILIATION,
  offices,
  onSharedRegister,
  sharesBy,
  structureLeaks,
  sumOf,
  trailingWindow,
  trustGaps,
  unresolvedAdverse,
} from './practice';

type Decimal = InstanceType<typeof D>;
const cash = (value: Decimal) => value.toFixed(2);
const ratio = (value: Decimal) => value.toFixed(4);

/**
 * The law firm pack's figures (T-209): fees, realization and collection over the trailing twelve months; the
 * contingency share; the largest carrier panel's share and the top two originators' share; unbilled WIP over 90
 * days; offices in states where counsel's regime bars lay ownership and items the MSO holds that it reserves to the
 * practice (on a pact still on the law pack's own map, T-210c: offices under the standard prohibition and practice
 * items on the MSO's side); open adverse conflicts; trust months not reconciled. Five years of fees, realization and collection beside the P&L, each with its coverage.
 */
export function lawMetrics(input: PackMetricsInput): PackMetricsReport {
  const rows = billingRows(input.evidence);
  const window = trailingWindow(rows);
  const trailing = window?.complete ? window : null;
  const span = trailing ? `the twelve months to ${monthName(trailing.months.at(-1) ?? '')}` : 'twelve complete months';
  const needBilling = { value: null, unavailableReason: 'Import the fees by client and originator (twelve complete months).', needs: ['LAW_MATTER_BILLING'] };
  const billed = trailing ? sumOf(trailing.rows, (row) => row.billed) : new D(0);
  const standard = trailing ? sumOf(trailing.rows, (row) => row.standard) : new D(0);
  const collected = trailing ? sumOf(trailing.rows, (row) => row.collected ?? new D(0)) : new D(0);
  const originators = trailing ? sharesBy(trailing.rows, (row) => row.originator) : [];
  const panels = trailing ? sharesBy(trailing.rows.filter((row) => row.panel), (row) => row.client) : [];
  const contingency = trailing ? sharesBy(trailing.rows, (row) => row.arrangement).find((share) => share.key === 'contingency') : undefined;
  const wip = ageingByYear(input.evidence).filter((report) => report.ledger === 'wip').at(-1);
  const register = offices(input.evidence);
  const gaps = trustGaps(input.evidence);
  const trustRows = input.evidence.filter((row) => row.evidenceType === LAW_TRUST_RECONCILIATION);
  const conflictRows = input.evidence.filter((row) => row.evidenceType === LAW_CONFLICT_HIT);
  const entityRows = input.evidence.filter((row) => row.evidenceType === LAW_ENTITY_ITEM);
  const topTwo = originators.slice(0, 2);
  const metrics: PackMetric[] = [
    { key: 'fees', label: 'Fees billed, trailing', unit: 'MONEY', formula: `Σ fees billed in ${span}`, sourceCount: trailing?.rows.length ?? 0, ...(trailing ? { value: cash(billed) } : needBilling) },
    { key: 'realization', label: 'Realization', unit: 'RATIO', formula: `Fees billed ÷ standard value of the time worked, ${span}`, sourceCount: trailing?.rows.length ?? 0, ...(trailing && standard.gt(0) ? { value: ratio(billed.div(standard)) } : needBilling) },
    { key: 'collection', label: 'Collection', unit: 'RATIO', formula: `Cash collected ÷ fees billed, ${span}`, sourceCount: trailing?.rows.length ?? 0, ...(trailing && billed.gt(0) ? { value: ratio(collected.div(billed)) } : needBilling) },
    { key: 'contingency_share', label: 'Contingency fees', unit: 'RATIO', formula: `Contingency fees ÷ all fees, ${span}`, sourceCount: trailing?.rows.length ?? 0, ...(trailing ? { value: ratio(contingency?.share ?? new D(0)) } : needBilling) },
    {
      key: 'largest_panel_share',
      label: panels[0] ? `Largest carrier panel (${panels[0].key})` : 'Largest carrier panel',
      unit: 'RATIO',
      formula: `The carrier's panel fees ÷ all fees, ${span}`,
      sourceCount: panels[0]?.rows.length ?? 0,
      ...(trailing ? { value: ratio(panels[0] && billed.gt(0) ? panels[0].billed.div(billed) : new D(0)) } : needBilling),
    },
    {
      key: 'top_two_originators_share',
      label: topTwo.length === 2 ? `Top two originators (${topTwo.map((share) => share.key).join(', ')})` : 'Top two originators',
      unit: 'RATIO',
      formula: `Fees the two largest originating partners bring ÷ all fees, ${span}; a finding at ${new D(ORIGINATION_TOP_TWO_SHARE).times(100).toFixed(0)}% or more`,
      sourceCount: topTwo.reduce((total, share) => total + share.rows.length, 0),
      ...(trailing ? { value: ratio(sumOf(topTwo, (share) => share.share)) } : needBilling),
    },
    {
      key: 'wip_over_90_share',
      label: wip ? `Unbilled WIP over 90 days, ${wip.asOf}` : 'Unbilled WIP over 90 days',
      unit: 'RATIO',
      formula: 'WIP in the 91–180 and over-180 bands ÷ all WIP, latest ageing report',
      sourceCount: wip?.rows.length ?? 0,
      ...(wip && wip.total.gt(0) ? { value: ratio(wip.over90.div(wip.total)) } : { value: null, unavailableReason: 'Import the WIP and receivables ageing.', needs: ['LAW_AGEING'] }),
    },
    // A pact still on the law pack's own map reads it until the structure register is imported (T-210c, legacy).
    ...(entityRows.length && !onSharedRegister(input.evidence)
      ? [
          {
            key: 'standard_regime_offices',
            label: 'Offices under the standard prohibition',
            unit: 'COUNT',
            formula: 'Offices whose state keeps practice ownership and legal fees with lawyers (all but Arizona and Utah), from the office register',
            sourceCount: register.length,
            ...(register.length ? { value: String(register.filter((office) => office.regime === 'STANDARD').length) } : { value: null, unavailableReason: 'Import the office register.', needs: ['LAW_OFFICES'] }),
          } satisfies PackMetric,
          {
            key: 'practice_items_on_mso',
            label: 'Practice items on the MSO\'s side',
            unit: 'COUNT',
            formula: 'Legal fees, lawyers, client trust accounts and client files the two-entity map puts with the MSO where an office is under the standard prohibition',
            sourceCount: entityRows.length,
            value: String(structureLeaks(input.evidence).length),
          } satisfies PackMetric,
        ]
      : structureMetrics(input)),
    {
      key: 'open_adverse_conflicts',
      label: 'Open matters adverse to platform clients',
      unit: 'COUNT',
      formula: 'Conflicts-check hits: adverse, open and neither cleared nor waived',
      sourceCount: conflictRows.length,
      ...(conflictRows.length ? { value: String(unresolvedAdverse(input.evidence).length) } : { value: null, unavailableReason: 'Import the conflicts check.', needs: ['LAW_CONFLICTS'] }),
    },
    {
      key: 'trust_months_unreconciled',
      label: 'Trust account months not reconciled',
      unit: 'COUNT',
      formula: 'Months with no record, balances that disagree, or no reconciliation date, across the trust accounts',
      sourceCount: trustRows.length,
      ...(trustRows.length ? { value: String(gaps.reduce((total, gap) => total + gap.missing.length + gap.unreconciled.length, 0)) } : { value: null, unavailableReason: 'Import the trust account reconciliations.', needs: ['LAW_TRUST_RECONCILIATIONS'] }),
    },
  ];
  const history = packHistory(LAW_HISTORY, input.evidence, input);
  const strips = new Set(['realization', 'collection']);
  return {
    calculator: 'law-practice',
    version: LAW_PRACTICE_VERSION,
    currency: input.currency,
    metrics: metrics.map((metric) => (strips.has(metric.key) ? withHistory(metric, history, metric.key) : metric)),
    history: history.table,
  };
}

/**
 * The structure figures on the shared register (T-210c): offices whose state counsel's regime register records lay
 * ownership as prohibited or restricted, and items the MSO holds that the regime reserves to the practice.
 */
function structureMetrics(input: PackMetricsInput): PackMetric[] {
  const register = offices(input.evidence);
  const regimes = ownershipRegimes(input.evidence);
  const itemRows = input.evidence.filter((row) => row.evidenceType === STRUCTURE_ITEM);
  const barred = register.filter((office) => {
    const regime = regimeFor(regimes, office.state);
    return regime?.layOwnership === 'PROHIBITED' || regime?.layOwnership === 'RESTRICTED';
  });
  return [
    {
      key: 'offices_lay_ownership_barred',
      label: 'Offices where lay ownership is barred',
      unit: 'COUNT',
      formula: 'Offices in a state whose ownership regime, as counsel states it, prohibits or restricts lay ownership of the practice',
      sourceCount: register.length + regimes.size,
      ...(register.length && regimes.size
        ? { value: String(barred.length) }
        : { value: null, unavailableReason: 'Import the office register and the ownership regime by state.', needs: [...(register.length ? [] : ['LAW_OFFICES']), ...(regimes.size ? [] : ['STRUCTURE_OWNERSHIP_REGIME'])] }),
    },
    {
      key: 'structure_items_across_the_line',
      label: 'Items the MSO holds that belong with the practice',
      unit: 'COUNT',
      formula: 'Structure register items held by the MSO whose kind the state\'s ownership regime, as counsel states it, reserves to the lawyer-owned practice',
      sourceCount: itemRows.length,
      ...(itemRows.length && regimes.size
        ? { value: String(itemsAcrossTheLine(input.evidence).length) }
        : { value: null, unavailableReason: 'Import the structure register and the ownership regime by state.', needs: [...(itemRows.length ? [] : ['STRUCTURE_REGISTER']), ...(regimes.size ? [] : ['STRUCTURE_OWNERSHIP_REGIME'])] }),
    },
  ];
}

export const LAW_METRICS_CALCULATOR: MetricCalculator<PackMetricsInput, PackMetricsReport> = {
  id: 'law-practice',
  version: LAW_PRACTICE_VERSION,
  evidenceTypes: [LAW_BILLING_MONTH, LAW_AGEING_BAND, LAW_OFFICE, STRUCTURE_ITEM, STRUCTURE_REGIME, LAW_ENTITY_ITEM, LAW_PARTNER, LAW_CONFLICT_HIT, LAW_TRUST_RECONCILIATION, PNL_LINE],
  compute: lawMetrics,
};
