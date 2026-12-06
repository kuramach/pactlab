import type { LensSelectionStampView } from '@pactlab/contracts';
/**
 * View model for valuation scenarios as returned by the API. Amounts stay
 * decimal strings end to end; the page only groups digits and shifts
 * percent points, never parses into JavaScript numbers.
 */

import type { SourceWithdrawnFlag } from '@pactlab/domain';

export interface MoneyValue {
  amount: string;
  currency: string;
}

export type ScenarioStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED';

export interface BridgeLine {
  kind: string;
  label: string;
  amount: MoneyValue;
  findingId: string | null;
  adjustmentType: string | null;
  /** Set on lines for cited balance-sheet items. */
  balanceSheetItemId?: string;
}

/** Bridge lines typed into a scenario with no evidence behind them. */
export const ENTERED_BRIDGE_KINDS = new Set(['CASH', 'DEBT', 'DEBT_LIKE_ITEMS']);

export interface ValuationResultView {
  engineVersion: string;
  inputHash: string;
  method:
    | { method: 'ARR_MULTIPLE'; arr: MoneyValue; multiple: string }
    | {
        method: 'DCF';
        years: { year: number; revenue: MoneyValue; freeCashFlow: MoneyValue; presentValue: MoneyValue }[];
        terminalValue: MoneyValue;
        presentValueOfTerminal: MoneyValue;
        presentValueOfCashFlows?: MoneyValue;
      }
    | { method: 'NOI_CAP_RATE'; noi: MoneyValue; capRate: string }
    | {
        method: 'PAYER_MIX_EBITDA';
        reportedEbitda: MoneyValue;
        adjustedEbitda: MoneyValue;
        multiple: string;
        payers: { payer: string; share: string; rateChange: string; ebitdaEffect: MoneyValue }[];
      }
    | { method: 'ROUND_PRE_MONEY'; preMoney: MoneyValue };
  enterpriseValue: MoneyValue;
  bridge: { lines: BridgeLine[]; equityPurchasePrice: MoneyValue; cashAtClose: MoneyValue };
  sensitivity: {
    rowVariable: string;
    columnVariable: string;
    rows: string[];
    columns: string[];
    cells: (MoneyValue | null)[][];
  } | null;
  lbo: { entryEquity: MoneyValue; exitEquity: MoneyValue; moic: string | null; irr: string | null } | null;
  accretionDilution: {
    newSharesIssued: string;
    standaloneEps: string;
    proFormaEps: string;
    accretion: string;
    accretive: boolean;
  } | null;
}

export interface StaleReason {
  kind:
    | 'ASSUMPTIONS_CHANGED'
    | 'FINDING_MISSING'
    | 'FINDING_NOT_ACCEPTED'
    | 'PRICED_RISK_REMOVED'
    | 'FINDING_CHANGED'
    | 'BALANCE_SHEET_ITEM_CHANGED'
    | 'BALANCE_SHEET_ITEM_MISSING';
  findingId?: string;
  itemId?: string;
}

export interface AskingSide {
  value: MoneyValue;
  gap: MoneyValue;
  gapRatio: string;
  verdict: 'BELOW' | 'AT' | 'ABOVE';
}

export type AskingComparisonView =
  | {
      askingVersion: number;
      comparable: true;
      basis: 'ENTERPRISE_VALUE' | 'EQUITY_VALUE';
      asking: MoneyValue;
      beforeRisks: AskingSide;
      afterRisks: AskingSide;
      riskAdjustments: { findingId: string; label: string; amount: MoneyValue }[];
      holdbacks: { findingId: string; label: string; amount: MoneyValue }[];
    }
  | { askingVersion: number; comparable: false; reason: 'CURRENCY' };

export const BASIS_LABELS = { ENTERPRISE_VALUE: 'enterprise value', EQUITY_VALUE: 'equity value' } as const;
export const SOURCE_LABELS: Record<string, string> = {
  TEASER: 'Teaser or information memorandum',
  MANAGEMENT: 'Seller’s management',
  LETTER_OF_INTENT: 'Letter of intent',
  BANKER: 'Sell-side banker',
  OTHER: 'Other',
};

/** "12.5% below asking" from a signed ratio string such as "-0.1250"; never parsed into a float for display. */
export function describeGap(side: AskingSide): string {
  if (side.verdict === 'AT') return 'at the asking price';
  const negative = side.gapRatio.startsWith('-');
  const [integer = '0', fraction = ''] = side.gapRatio.replace('-', '').split('.');
  const padded = fraction.padEnd(4, '0');
  const whole = `${integer}${padded.slice(0, 2)}`.replace(/^0+(?=\d)/, '');
  const decimals = padded.slice(2, 4).replace(/0+$/, '');
  return `${decimals ? `${whole}.${decimals}` : whole}% ${negative ? 'below' : 'above'} asking`;
}

/** One payer row of a payer-mix-adjusted EBITDA (fractions as decimal strings). */
export interface PayerRow {
  payer: string;
  share: string;
  rateChange: string;
}

export interface RunInputsView {
  assumptions:
    | { method: 'ARR_MULTIPLE'; arr: string; multiple: string }
    | {
        method: 'DCF';
        baseRevenue: string;
        years: { growth: string; fcfMargin: string }[];
        discountRate: string;
        terminal: { kind: 'GORDON'; growth: string } | { kind: 'EXIT_MULTIPLE'; revenueMultiple: string };
      }
    | { method: 'NOI_CAP_RATE'; noi: string; capRate: string }
    | { method: 'PAYER_MIX_EBITDA'; ebitda: string; netRevenue: string; multiple: string; payers: PayerRow[] }
    | { method: 'ROUND_PRE_MONEY'; preMoney: string };
  adjustments: {
    findingId: string;
    type: string;
    currency: string;
    low: string;
    high: string;
    point: 'LOW' | 'MID' | 'HIGH';
    basis: string;
  }[];
}

export interface ScenarioView {
  askingComparison: AskingComparisonView | null;
  /** Accepted cushions — value confirmed, not price paid. Buyer-only; never part of the price. */
  confirmedValue?: ConfirmedValueView;
  scenario: {
    id: string;
    name: string;
    currency: string;
    transactionType: string;
    status: ScenarioStatus;
    assumptionVersion: number;
    /** The case buyer personas weight it as (T-105); null is untagged. */
    scenarioCase: 'DOWNSIDE' | 'BASE' | 'UPSIDE' | null;
    version: number;
  };
  latestRun: {
    id: string;
    assumptionVersion: number;
    ranAt: string;
    ranBy: string;
    result: ValuationResultView;
    /** The exact inputs the run used. */
    inputs?: RunInputsView;
    /** The pack lens selection it ran under (T-218); null on runs made before lenses were recorded. */
    lensSelection?: LensSelectionStampView | null;
  } | null;
  stale: boolean | null;
  staleReasons: StaleReason[];
  /** A source behind the latest run was withdrawn after it ran (T-154): flagged, the run kept as it was. */
  sourceWithdrawn?: SourceWithdrawnFlag[];
  submissions: { id: string; digest: string; submittedAt: string; submittedBy: string }[];
  decisions: {
    id: string;
    submissionId: string;
    decision: 'APPROVED' | 'REJECTED';
    rationale: string;
    decidedAt: string;
    decidedBy?: string;
  }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Accept only a UUID deal id from the query string. */
export function parseDealParam(value: string | string[] | undefined): string | undefined {
  const single = (Array.isArray(value) ? value[0] : value)?.trim();
  return single && UUID.test(single) ? single : undefined;
}

export function statusVariant(status: ScenarioStatus): 'draft' | 'reviewed' | 'neutral' {
  if (status === 'APPROVED') return 'reviewed';
  if (status === 'DRAFT') return 'draft';
  return 'neutral';
}

export function freshness(view: Pick<ScenarioView, 'stale'>): {
  label: string;
  variant: 'calculation' | 'danger' | 'neutral';
} {
  if (view.stale === null) return { label: 'Not run', variant: 'neutral' };
  return view.stale
    ? { label: 'Stale — re-run required', variant: 'danger' }
    : { label: 'Current', variant: 'calculation' };
}

export function describeStaleReason(reason: StaleReason): string {
  const finding = reason.findingId ? ` (finding ${reason.findingId.slice(0, 8)})` : '';
  switch (reason.kind) {
    case 'ASSUMPTIONS_CHANGED':
      return 'Assumptions changed since the last run';
    case 'FINDING_CHANGED':
      return `A linked accepted risk was re-priced${finding}`;
    case 'FINDING_NOT_ACCEPTED':
      return `A linked finding is no longer accepted${finding}`;
    case 'PRICED_RISK_REMOVED':
      return `A linked finding lost its priced risk${finding}`;
    case 'FINDING_MISSING':
      return `A linked finding no longer resolves${finding}`;
    case 'BALANCE_SHEET_ITEM_CHANGED':
      return 'A linked balance-sheet item was revised — re-run to use the new amount';
    case 'BALANCE_SHEET_ITEM_MISSING':
      return 'A linked balance-sheet item was withdrawn — edit the scenario to remove it';
  }
}

export const SENSITIVITY_LABELS: Readonly<Record<string, string>> = {
  arr: 'ARR',
  // ARR or EBITDA multiple, by the scenario's method.
  multiple: 'Multiple',
  discountRate: 'Discount rate',
  terminalGrowth: 'Terminal growth',
  terminalMultiple: 'Terminal revenue multiple',
  noi: 'Net operating income',
  capRate: 'Cap rate',
  ebitda: 'Reported EBITDA',
  preMoney: 'Pre-money valuation',
};

/** Rates are fractions; multiples and amounts are shown as given. */
export function isRateVariable(variable: string): boolean {
  return variable === 'discountRate' || variable === 'terminalGrowth' || variable === 'capRate';
}

/** Bridge subtotals are emphasised; signed contributions are not. */
export function isSubtotal(line: Pick<BridgeLine, 'kind'>): boolean {
  return ['ENTERPRISE_VALUE', 'EQUITY_VALUE', 'EQUITY_PURCHASE_PRICE', 'CASH_AT_CLOSE'].includes(
    line.kind,
  );
}

export interface ConfirmedValueView {
  visibility: 'BUYER_ONLY';
  items: { findingId: string; label: string; valueDriver: string; impliedValue: { low: string; high: string; currency: string } | null }[];
  totals: { currency: string; low: MoneyValue; high: MoneyValue }[];
  unquantified: number;
}
