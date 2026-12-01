import {
  currencyScale,
  PERSONA_PROFILE,
  type BridgeLine,
  type BuyerPersona,
  type ConfirmedValueLedger,
  type MethodAssumptions,
  type MethodResult,
  type MoneyValue,
} from '@pactlab/calculations';
import { TRUST_LEVEL_NAMES, type PartyRole, type TrustLevel } from '@pactlab/domain';
import type { Scenario, ValuationRun } from '../valuation.repository';

/**
 * A valuation scenario as a workbook (T-208): the stored run, laid out as four sheets, with the
 * price bridge written as formulas over the assumptions sheet. Pure and deterministic: no model,
 * no clock, no I/O; the same input gives the same workbook. The xlsx writer (`./xlsx`) only encodes it.
 */

export const SHEETS = { summary: 'Summary', assumptions: 'Assumptions', findings: 'Findings', bridge: 'Bridge' } as const;

/** How a number cell displays; the value itself is always the stored decimal string. */
export type NumberFormat = 'money' | 'rate' | 'multiple' | 'count';

export type Cell =
  | null
  | { readonly kind: 'text'; readonly text: string; readonly bold?: boolean }
  | { readonly kind: 'number'; readonly value: string; readonly format: NumberFormat }
  /** `result` is the stored figure the formula reproduces, cached so the file reads right before Excel recalculates. */
  | { readonly kind: 'formula'; readonly formula: string; readonly result: string; readonly format: NumberFormat };

export interface SheetModel {
  readonly name: string;
  readonly columnWidths: readonly number[];
  readonly rows: readonly (readonly Cell[])[];
}

export interface WorkbookModel {
  readonly currency: string;
  readonly sheets: readonly SheetModel[];
}

/** Where a figure came from: the cited document page or evidence record, and its trust level (T-200). */
export interface SourceRef {
  readonly label: string;
  readonly trustLevel: TrustLevel | null;
}

/** An accepted finding the scenario carries, with its resolved citations. */
export interface ExportFinding {
  readonly id: string;
  readonly title: string;
  readonly domain: string;
  readonly severity: string;
  readonly direction: -1 | 0 | 1 | null;
  readonly sources: readonly SourceRef[];
}

export interface ScenarioExportInput {
  /** The exporting user's side of the pact. */
  readonly side: PartyRole;
  readonly exportedBy: { readonly userId: string; readonly name: string };
  /** ISO timestamp, UTC. */
  readonly exportedAt: string;
  readonly pact: { readonly name: string; readonly targetName: string };
  readonly scenario: Pick<Scenario, 'id' | 'name' | 'version' | 'status' | 'currency' | 'transactionType'>;
  /** The stored run exported; its inputs are the scenario's assumptions exactly as it ran them. */
  readonly run: ValuationRun;
  /** True when assumptions or linked findings changed after the run. */
  readonly stale: boolean;
  /** A source behind the run's adjusting findings was withdrawn after it ran (T-154). */
  readonly sourceWithdrawn: boolean;
  /** The assumption set's author, for typed figures. */
  readonly assumptionsBy: string;
  /** Findings by id: every linked adjustment and, on the buyer side, every confirmed-value cushion. */
  readonly findings: ReadonlyMap<string, ExportFinding>;
  /** Cited sources of linked balance-sheet items, by item id. */
  readonly balanceSheetSources: ReadonlyMap<string, SourceRef>;
  /** Buyer-confidential content: present only when `side` is BUYER. */
  readonly buyerOnly: { readonly persona: BuyerPersona; readonly confirmedValue: ConfirmedValueLedger } | null;
}

export class ExportWallError extends Error {
  constructor() {
    super('Buyer-confidential content offered to a non-buyer export');
    this.name = 'ExportWallError';
  }
}

const METHOD_LABELS: Readonly<Record<MethodAssumptions['method'], string>> = {
  ARR_MULTIPLE: 'ARR multiple',
  DCF: 'Discounted cash flow',
  NOI_CAP_RATE: 'Net operating income ÷ cap rate',
  PAYER_MIX_EBITDA: 'Payer-mix-adjusted EBITDA multiple',
  ROUND_PRE_MONEY: 'Round pre-money',
};

const DIRECTION_LABELS = { '-1': 'Drag (reprices or hardens terms)', '0': 'Neutral', '1': 'Cushion (value confirmed, not price paid)' } as const;

const text = (value: string, bold = false): Cell => ({ kind: 'text', text: value, ...(bold ? { bold } : {}) });
const number = (value: string, format: NumberFormat): Cell => ({ kind: 'number', value, format });
const money = (value: MoneyValue | string): Cell => number(typeof value === 'string' ? value : value.amount, 'money');
const title = (value: string): Cell[] => [text(value, true)];

/** Exact sign flip of a decimal string; no arithmetic, so no floating point. */
export function negate(amount: string): string {
  if (amount.startsWith('-')) return amount.slice(1);
  return /^0(\.0+)?$/.test(amount) ? amount : `-${amount}`;
}

export const trustLabel = (level: TrustLevel | null) => (level === null ? 'No level recorded' : `${level} · ${TRUST_LEVEL_NAMES[level]}`);

const sourceText = (sources: readonly SourceRef[]) => (sources.length ? sources.map((source) => source.label).join('; ') : 'No citation recorded');

/** A figure takes its weakest source (T-200). */
const weakest = (sources: readonly SourceRef[]) =>
  sources.reduce<TrustLevel | null>((low, source) => (source.trustLevel !== null && (low === null || source.trustLevel < low) ? source.trustLevel : low), null);

/** Bridge lines whose stored amount is minus the input it carries. */
const SUBTRACTED: ReadonlySet<BridgeLine['kind']> = new Set(['DEBT', 'DEBT_ITEM', 'DEBT_LIKE_ITEMS', 'DEBT_LIKE_ITEM', 'FINDING_ADJUSTMENT', 'HOLDBACK']);
const SUBTOTALS: ReadonlySet<BridgeLine['kind']> = new Set(['EQUITY_VALUE', 'EQUITY_PURCHASE_PRICE', 'CASH_AT_CLOSE']);

/** Method inputs as rows: [label, value cell]. */
function methodInputRows(assumptions: MethodAssumptions): [string, Cell][] {
  switch (assumptions.method) {
    case 'ARR_MULTIPLE':
      return [['Annual recurring revenue', money(assumptions.arr)], ['Multiple', number(assumptions.multiple, 'multiple')]];
    case 'DCF':
      return [
        ['Base revenue (year 0)', money(assumptions.baseRevenue)],
        ...assumptions.years.flatMap((year, index): [string, Cell][] => [
          [`Year ${index + 1} revenue growth`, number(year.growth, 'rate')],
          [`Year ${index + 1} free-cash-flow margin`, number(year.fcfMargin, 'rate')],
        ]),
        ['Discount rate', number(assumptions.discountRate, 'rate')],
        assumptions.terminal.kind === 'GORDON'
          ? ['Terminal growth (Gordon)', number(assumptions.terminal.growth, 'rate')]
          : ['Terminal exit revenue multiple', number(assumptions.terminal.revenueMultiple, 'multiple')],
      ];
    case 'NOI_CAP_RATE':
      return [['Net operating income', money(assumptions.noi)], ['Capitalization rate', number(assumptions.capRate, 'rate')]];
    case 'PAYER_MIX_EBITDA':
      return [
        ['Reported EBITDA', money(assumptions.ebitda)],
        ['Net patient revenue', money(assumptions.netRevenue)],
        ['Multiple', number(assumptions.multiple, 'multiple')],
        ...assumptions.payers.flatMap((payer): [string, Cell][] => [
          [`${payer.payer}: share of net revenue`, number(payer.share, 'rate')],
          [`${payer.payer}: reimbursement rate change`, number(payer.rateChange, 'rate')],
        ]),
      ];
    case 'ROUND_PRE_MONEY':
      return [['Pre-money valuation asked', money(assumptions.preMoney)]];
  }
}

/** The method's computed values, exported as values: no second valuation engine in the workbook. */
function methodResultRows(result: MethodResult): Cell[][] {
  switch (result.method) {
    case 'ARR_MULTIPLE':
      return [[text('ARR'), money(result.arr)], [text('Multiple'), number(result.multiple, 'multiple')]];
    case 'DCF':
      return [
        [text('Year', true), text('Revenue', true), text('Free cash flow', true), text('Discount factor', true), text('Present value', true)],
        ...result.years.map((year) => [number(String(year.year), 'count'), money(year.revenue), money(year.freeCashFlow), number(year.discountFactor, 'rate'), money(year.presentValue)]),
        [text('Terminal value'), money(result.terminalValue)],
        [text('Present value of terminal value'), money(result.presentValueOfTerminal)],
        [text('Present value of cash flows'), money(result.presentValueOfCashFlows)],
      ];
    case 'NOI_CAP_RATE':
      return [[text('Net operating income'), money(result.noi)], [text('Capitalization rate'), number(result.capRate, 'rate')]];
    case 'PAYER_MIX_EBITDA':
      return [
        [text('Reported EBITDA'), money(result.reportedEbitda)],
        [text('Payer-mix-adjusted EBITDA'), money(result.adjustedEbitda)],
        [text('Multiple'), number(result.multiple, 'multiple')],
        ...result.payers.map((payer) => [text(`${payer.payer}: EBITDA effect`), money(payer.ebitdaEffect)]),
      ];
    case 'ROUND_PRE_MONEY':
      return [[text('Pre-money'), money(result.preMoney)]];
  }
}

export function scenarioWorkbook(input: ScenarioExportInput): WorkbookModel {
  // The wall (T-208): buyer-confidential content never reaches another side's export, even by mistake upstream.
  if (input.side !== 'BUYER' && input.buyerOnly !== null) throw new ExportWallError();
  const { run, scenario } = input;
  const { inputs, result } = run;
  const currency = scenario.currency;
  const typed: SourceRef = { label: `Typed into assumption set v${run.assumptionVersion} by ${input.assumptionsBy}`, trustLevel: 1 };
  const findingOf = (id: string) => input.findings.get(id);
  const adjustmentOf = (id: string) => inputs.adjustments.find((adjustment) => adjustment.findingId === id);

  // ---- Assumptions: every input with its value and source; the bridge inputs are the cells the Bridge sheet reads.
  const assumptionRows: Cell[][] = [
    [text('Section', true), text('Assumption', true), text('Value', true), text('Unit', true), text('Source', true), text('Trust level', true), text('Reference', true)],
  ];
  const unitOf = (cell: Cell) => (cell?.kind === 'number' ? (cell.format === 'money' ? currency : cell.format === 'rate' ? 'fraction (0.12 = 12%)' : cell.format === 'multiple' ? '×' : '') : '');
  const pushAssumption = (section: string, label: string, value: Cell, source: SourceRef | readonly SourceRef[], reference = '') => {
    const sources = Array.isArray(source) ? (source as readonly SourceRef[]) : [source as SourceRef];
    assumptionRows.push([text(section), text(label), value, text(unitOf(value)), text(sourceText(sources)), text(trustLabel(weakest(sources))), text(reference)]);
    return assumptionRows.length;
  };

  const methodLabel = METHOD_LABELS[inputs.assumptions.method];
  for (const [label, value] of methodInputRows(inputs.assumptions)) pushAssumption(`Method: ${methodLabel}`, label, value, typed);
  const engine: SourceRef = { label: `Computed by Pactlab (${result.engineVersion}) from the method inputs above; run ${run.id}`, trustLevel: null };

  // One assumption row per non-subtotal bridge line, holding the line's input at the currency's minor unit (as the bridge uses it).
  const lineInputRow = new Map<number, number>();
  result.bridge.lines.forEach((line, index) => {
    if (SUBTOTALS.has(line.kind)) return;
    const value = money(SUBTRACTED.has(line.kind) ? negate(line.amount.amount) : line.amount.amount);
    let row: number;
    if (line.kind === 'ENTERPRISE_VALUE') {
      row = pushAssumption('Bridge input', 'Enterprise value', value, engine);
    } else if (line.findingId) {
      const finding = findingOf(line.findingId);
      const adjustment = adjustmentOf(line.findingId);
      const label = `${line.label}: ${finding?.title ?? line.findingId}${adjustment ? ` (${adjustment.point} of ${adjustment.low}–${adjustment.high} ${adjustment.currency})` : ''}`;
      row = pushAssumption('Accepted finding', label, value, finding?.sources ?? [], `Finding ${line.findingId}`);
    } else if (line.balanceSheetItemId) {
      const source = input.balanceSheetSources.get(line.balanceSheetItemId) ?? { label: 'No citation recorded', trustLevel: null };
      row = pushAssumption('Balance-sheet item', line.label, value, source, `Balance-sheet item ${line.balanceSheetItemId}`);
    } else {
      row = pushAssumption('Bridge input', line.label.replace(/^(Plus|Less) /, '').replace(/^./, (c) => c.toUpperCase()), value, typed);
    }
    lineInputRow.set(index, row);
  });

  pushAssumption('Consideration', 'Share of equity price paid in acquirer stock', number(inputs.stockConsiderationShare, 'rate'), typed);
  if (inputs.lbo) {
    const lbo = inputs.lbo;
    pushAssumption('LBO', 'Entry EBITDA', money(lbo.entryEbitda), typed);
    pushAssumption('LBO', 'Leverage (× entry EBITDA)', number(lbo.leverageMultiple, 'multiple'), typed);
    pushAssumption('LBO', 'Exit EBITDA', money(lbo.exitEbitda), typed);
    pushAssumption('LBO', 'Exit multiple', number(lbo.exitMultiple, 'multiple'), typed);
    pushAssumption('LBO', 'Hold (years)', number(String(lbo.holdYears), 'count'), typed);
    pushAssumption('LBO', 'Acquisition debt repaid by exit', money(lbo.debtRepaid), typed);
  }
  if (inputs.accretionDilution) {
    const ad = inputs.accretionDilution;
    pushAssumption('Accretion / dilution', 'Acquirer net income', money(ad.acquirerNetIncome), typed);
    pushAssumption('Accretion / dilution', 'Acquirer shares', number(ad.acquirerShares, 'count'), typed);
    pushAssumption('Accretion / dilution', 'Acquirer share price', money(ad.acquirerSharePrice), typed);
    pushAssumption('Accretion / dilution', 'Target net income', money(ad.targetNetIncome), typed);
    pushAssumption('Accretion / dilution', 'Pre-tax synergies', money(ad.pretaxSynergies), typed);
    pushAssumption('Accretion / dilution', 'Tax rate', number(ad.taxRate, 'rate'), typed);
    pushAssumption('Accretion / dilution', 'Interest forgone on cash', number(ad.cashInterestRate, 'rate'), typed);
  }

  // ---- Bridge: each line a formula over the Assumptions sheet; subtotals sum the lines above them. No pasted values.
  const bridgeRows: Cell[][] = [[text('Line', true), text(`Amount (${currency})`, true), text('Driven by', true)]];
  const first = 2;
  let lastSubtotal: number | null = null;
  result.bridge.lines.forEach((line, index) => {
    const row = bridgeRows.length + 1;
    let formula: string;
    let driver: string;
    if (SUBTOTALS.has(line.kind)) {
      const from = lastSubtotal === null ? first : lastSubtotal + 1;
      const base = lastSubtotal === null ? [] : [`B${lastSubtotal}`];
      const range = row - 1 >= from ? [`SUM(B${from}:B${row - 1})`] : [];
      formula = [...base, ...range].join('+') || '0';
      driver = 'Sum of the lines above';
      lastSubtotal = row;
    } else {
      const source = lineInputRow.get(index);
      if (source === undefined) throw new Error('Bridge line without an input row');
      formula = `${SUBTRACTED.has(line.kind) ? '-' : ''}${SHEETS.assumptions}!C${source}`;
      driver = `${SHEETS.assumptions} row ${source}`;
    }
    bridgeRows.push([text(line.label, SUBTOTALS.has(line.kind)), { kind: 'formula', formula, result: line.amount.amount, format: 'money' }, text(driver)]);
  });

  // ---- Findings: the accepted findings carried into this scenario, each with direction, price effect and citation.
  const findingRows: Cell[][] = [
    [text('Finding', true), text('Domain', true), text('Severity', true), text('Direction', true), text('Adjustment', true), text('Range applied', true), text(`Price effect (${currency})`, true), text('Citation', true), text('Trust level', true), text('Finding id', true)],
  ];
  for (const line of result.bridge.lines) {
    if (!line.findingId) continue;
    const finding = findingOf(line.findingId);
    const adjustment = adjustmentOf(line.findingId);
    findingRows.push([
      text(finding?.title ?? line.findingId),
      text(finding?.domain ?? ''),
      text(finding?.severity ?? ''),
      text(finding?.direction === null || finding?.direction === undefined ? 'Not decided' : DIRECTION_LABELS[String(finding.direction) as '-1' | '0' | '1']),
      text(line.label),
      text(adjustment ? `${adjustment.point} of ${adjustment.low}–${adjustment.high} ${adjustment.currency}` : ''),
      money(line.amount),
      text(sourceText(finding?.sources ?? [])),
      text(trustLabel(weakest(finding?.sources ?? []))),
      text(line.findingId),
    ]);
  }
  if (findingRows.length === 1) findingRows.push([text('No accepted findings adjust this scenario.')]);

  if (input.buyerOnly) {
    const ledger = input.buyerOnly.confirmedValue;
    findingRows.push([], title('Confirmed value: buyer-confidential, value confirmed and not price paid; never shared with the seller'));
    findingRows.push([text('Cushion', true), text('Value driver', true), text('Implied low', true), text('Implied high', true), text('Currency', true), text('Citation', true), text('Trust level', true), text('Finding id', true)]);
    for (const item of ledger.items) {
      const sources = findingOf(item.findingId)?.sources ?? [];
      findingRows.push([
        text(item.label),
        text(item.valueDriver),
        item.impliedValue ? money(item.impliedValue.low) : text('Not quantified'),
        item.impliedValue ? money(item.impliedValue.high) : null,
        text(item.impliedValue?.currency ?? ''),
        text(sourceText(sources)),
        text(trustLabel(weakest(sources))),
        text(item.findingId),
      ]);
    }
    for (const total of ledger.totals) findingRows.push([text('Total implied value', true), null, money(total.low), money(total.high), text(total.currency)]);
    if (ledger.items.length === 0) findingRows.push([text('No accepted cushions on this pact.')]);
  }

  // ---- Summary.
  const scale = currencyScale(currency);
  const summaryRows: Cell[][] = [
    title('Pactlab valuation scenario'),
    [text('Pact'), text(input.pact.name)],
    [text('Target'), text(input.pact.targetName)],
    [text('Scenario'), text(scenario.name)],
    [text('Scenario version'), number(String(scenario.version), 'count')],
    [text('Assumption set version'), number(String(run.assumptionVersion), 'count')],
    [text('Status'), text(scenario.status)],
    [text('Currency'), text(`${currency} (${scale} decimal place${scale === 1 ? '' : 's'})`)],
    [text('Transaction type'), text(scenario.transactionType)],
    ...(input.buyerOnly ? [[text('Buyer persona'), text(PERSONA_PROFILE[input.buyerOnly.persona].label)]] : []),
    [text('Exported by'), text(`${input.exportedBy.name} (${input.exportedBy.userId})`)],
    [text('Exporting side'), text(input.side === 'BUYER' ? 'Buyer' : 'Seller')],
    [text('Exported at (UTC)'), text(input.exportedAt)],
    [text('Run'), text(`${run.id}, ran ${run.ranAt}`)],
    [text('Engine'), text(`${result.engineVersion}; input hash ${result.inputHash}`)],
    [text('Result is current'), text(input.stale ? 'No: assumptions or linked findings changed after this run; re-run it in Pactlab' : 'Yes')],
    ...(input.sourceWithdrawn ? [[text('Source withdrawn'), text('A source behind an adjusting finding was withdrawn after this run; the run is kept as it was')]] : []),
    [],
    title('Headline outputs, as Pactlab computed them'),
    [text('Enterprise value'), money(result.enterpriseValue)],
    [text('Equity value'), money(result.bridge.equityValue)],
    [text('Equity purchase price'), money(result.bridge.equityPurchasePrice)],
    [text('Holdbacks'), money(result.bridge.holdbacks)],
    [text('Cash at close'), money(result.bridge.cashAtClose)],
    [],
    title(`Valuation method: ${methodLabel} (computed values; inputs on the ${SHEETS.assumptions} sheet)`),
    ...methodResultRows(result.method),
  ];
  if (result.lbo) {
    const lbo = result.lbo;
    summaryRows.push(
      [],
      title('Sponsor returns (LBO)'),
      [text('Entry enterprise value'), money(lbo.entryEnterpriseValue)],
      [text('Entry debt'), money(lbo.entryDebt)],
      [text('Entry equity'), money(lbo.entryEquity)],
      [text('Exit enterprise value'), money(lbo.exitEnterpriseValue)],
      [text('Exit debt'), money(lbo.exitDebt)],
      [text('Exit equity'), money(lbo.exitEquity)],
      [text('MOIC'), lbo.moic === null ? text('n/a') : number(lbo.moic, 'multiple')],
      [text('IRR'), lbo.irr === null ? text('n/a') : number(lbo.irr, 'rate')],
    );
  }
  if (result.accretionDilution) {
    const ad = result.accretionDilution;
    summaryRows.push(
      [],
      title('Accretion / dilution'),
      [text('Stock consideration'), money(ad.stockConsideration)],
      [text('Cash consideration'), money(ad.cashConsideration)],
      [text('New shares issued'), number(ad.newSharesIssued, 'count')],
      [text('Standalone EPS'), number(ad.standaloneEps, 'count')],
      [text('Pro-forma EPS'), number(ad.proFormaEps, 'count')],
      [text('Accretion'), number(ad.accretion, 'rate')],
    );
  }
  summaryRows.push(
    [],
    title('Provenance'),
    [text(`Prepared by Pactlab. Every input on the ${SHEETS.assumptions} sheet traces to its cited source, with its trust level; figures typed into the scenario are claims (level 1).`)],
    [text(`The ${SHEETS.bridge} sheet recomputes the price bridge with live formulas over the ${SHEETS.assumptions} sheet: change an input there and the bridge moves. The headline outputs above stay as Pactlab computed them.`)],
    [text(
      input.side === 'BUYER'
        ? 'Buyer-confidential: this export includes the confirmed-value ledger and the buyer persona. Do not share it with the seller.'
        : 'Seller-side export: it contains only what the seller side may see.',
    )],
  );

  return {
    currency,
    sheets: [
      { name: SHEETS.summary, columnWidths: [34, 48, 18, 18, 18], rows: summaryRows },
      { name: SHEETS.assumptions, columnWidths: [22, 52, 18, 20, 60, 16, 46], rows: assumptionRows },
      { name: SHEETS.findings, columnWidths: [44, 18, 16, 18, 26, 30, 18, 60, 16, 38], rows: findingRows },
      { name: SHEETS.bridge, columnWidths: [40, 20, 24], rows: bridgeRows },
    ],
  };
}
