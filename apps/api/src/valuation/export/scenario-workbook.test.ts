import { confirmedValueLedger, Money, runValuation, type ValuationInputs } from '@pactlab/calculations';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { ValuationRun } from '../valuation.repository';
import { ExportWallError, negate, scenarioWorkbook, SHEETS, type ScenarioExportInput } from './scenario-workbook';
import { excelNumber, NotRepresentableInExcelError, writeXlsx } from './xlsx';

const DRAG = '0190f000-0000-7000-8000-00000000000a';
const ESCROW = '0190f000-0000-7000-8000-00000000000b';
const CUSHION = '0190f000-0000-7000-8000-00000000000c';
const ITEM = '0190f000-0000-7000-8000-0000000000d1';

function inputsIn(currency: string): ValuationInputs {
  return {
    currency,
    transactionType: 'PRIVATE_ACQUIRER',
    assumptions: { method: 'ARR_MULTIPLE', arr: '10000000.00', multiple: '6.5' },
    bridge: { cash: '2000000', debt: '5000000', debtLikeItems: '500000', workingCapitalAdjustment: '-250000' },
    stockConsiderationShare: '0',
    adjustments: [
      { findingId: DRAG, findingVersion: 3, type: 'PRICE_REDUCTION', currency, low: '1000000', high: '3000000', point: 'MID', basis: 'Relicensing estimate' },
      { findingId: ESCROW, findingVersion: 2, type: 'ESCROW', currency, low: '400000', high: '600000', point: 'HIGH', basis: 'Open claim' },
    ],
    balanceSheetItems: [{ itemId: ITEM, itemVersion: 1, kind: 'DEBT', category: 'TERM_LOAN', label: 'Term loan', currency, amount: '1200000.555' }],
    lbo: null,
    accretionDilution: null,
    sensitivity: null,
  };
}

function runIn(currency: string): ValuationRun {
  const inputs = inputsIn(currency);
  return { id: '0190f000-0000-7000-8000-0000000000e1', scenarioId: '0190f000-0000-7000-8000-0000000000f1', assumptionVersion: 2, inputs, result: runValuation(inputs), ranBy: 'u-1', ranAt: '2026-11-30T09:00:00.000Z' };
}

const ledger = confirmedValueLedger([{ findingId: CUSHION, label: 'Net revenue retention above plan', valueDriver: 'Expansion revenue', impliedValue: { low: '800000', high: '1500000', currency: 'USD' } }]);

function input(side: 'BUYER' | 'SELLER', currency = 'USD'): ScenarioExportInput {
  return {
    side,
    exportedBy: { userId: 'u-9', name: 'Avery Analyst' },
    exportedAt: '2026-12-01T10:00:00.000Z',
    pact: { name: 'Project Alpha', targetName: 'TroubledCo' },
    scenario: { id: '0190f000-0000-7000-8000-0000000000f1', name: 'Base case', version: 4, status: 'DRAFT', currency, transactionType: 'PRIVATE_ACQUIRER' },
    run: runIn(currency),
    stale: false,
    sourceWithdrawn: false,
    assumptionsBy: 'u-1',
    findings: new Map([
      [DRAG, { id: DRAG, title: 'Copyleft dependency in shipped binary', domain: 'OSS_LICENSE', severity: 'HIGH', direction: -1, sources: [{ label: 'TroubledCo export (csv): customer cus_1', trustLevel: 2 }] }],
      [ESCROW, { id: ESCROW, title: 'Open customer claim', domain: 'LEGAL', severity: 'MEDIUM', direction: -1, sources: [{ label: 'Claims register.pdf, p. 4', trustLevel: 3 }] }],
      [CUSHION, { id: CUSHION, title: 'Net revenue retention above plan', domain: 'COMMERCIAL', severity: 'INFO', direction: 1, sources: [{ label: 'Cohorts.pdf, p. 2', trustLevel: 2 }] }],
    ]),
    balanceSheetSources: new Map([[ITEM, { label: 'Loan agreement.pdf, p. 7', trustLevel: 2 }]]),
    buyerOnly: side === 'BUYER' ? { persona: 'VALUE_INVESTOR', confirmedValue: ledger } : null,
  };
}

async function roundTrip(model: ReturnType<typeof scenarioWorkbook>) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await writeXlsx(model, { createdAt: '2026-12-01T10:00:00.000Z' })) as never);
  return workbook;
}

/** Every string a workbook holds, for wall checks. */
function allText(workbook: ExcelJS.Workbook): string {
  const parts: string[] = [];
  workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => parts.push(String(typeof cell.value === 'object' && cell.value && 'formula' in cell.value ? cell.value.formula : cell.value)))));
  return parts.join('\n');
}

/**
 * Evaluates the bridge's formula grammar (references, unary minus, `+`, `SUM` of a column range)
 * in decimal money, reading the current cell values: what Excel would do when an input changes.
 */
function evaluate(workbook: ExcelJS.Workbook, sheetName: string, address: string, currency: string): Money {
  const cell = workbook.getWorksheet(sheetName)!.getCell(address);
  const value = cell.value;
  if (typeof value === 'number') return Money.of(String(value), currency);
  if (!value || typeof value !== 'object' || !('formula' in value) || typeof value.formula !== 'string') throw new Error(`No figure at ${sheetName}!${address}`);
  return value.formula.split('+').reduce((total, term) => {
    const sum = /^SUM\(B(\d+):B(\d+)\)$/.exec(term);
    if (sum) {
      let subtotal = Money.zero(currency);
      for (let row = Number(sum[1]); row <= Number(sum[2]); row++) subtotal = subtotal.add(evaluate(workbook, sheetName, `B${row}`, currency));
      return total.add(subtotal);
    }
    const ref = /^(-?)(?:(\w+)!)?([A-Z]+\d+)$/.exec(term);
    if (!ref) throw new Error(`Unexpected formula term ${term}`);
    const referenced = evaluate(workbook, ref[2] ?? sheetName, ref[3]!, currency);
    return ref[1] ? total.subtract(referenced) : total.add(referenced);
  }, Money.zero(currency));
}

const rowOf = (sheet: ExcelJS.Worksheet, label: string) => {
  let found = 0;
  sheet.eachRow((row, index) => {
    if (row.getCell(1).value === label) found = index;
  });
  if (!found) throw new Error(`No row ${label}`);
  return found;
};

describe('scenario workbook (T-208)', () => {
  it('writes the four sheets with the headline values exactly as the stored run holds them', async () => {
    const workbook = await roundTrip(scenarioWorkbook(input('BUYER')));
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([SHEETS.summary, SHEETS.assumptions, SHEETS.findings, SHEETS.bridge]);
    const result = runIn('USD').result;
    const summary = workbook.getWorksheet(SHEETS.summary)!;
    const headline = (label: string) => summary.getCell(`B${rowOf(summary, label)}`).value;
    expect(headline('Enterprise value')).toBe(excelNumber(result.enterpriseValue.amount));
    expect(headline('Equity value')).toBe(excelNumber(result.bridge.equityValue.amount));
    expect(headline('Equity purchase price')).toBe(excelNumber(result.bridge.equityPurchasePrice.amount));
    expect(headline('Cash at close')).toBe(excelNumber(result.bridge.cashAtClose.amount));
    expect(summary.getCell(`B${rowOf(summary, 'Scenario version')}`).value).toBe(4);
    expect(summary.getCell(`B${rowOf(summary, 'Exported by')}`).value).toBe('Avery Analyst (u-9)');
    expect(summary.getCell(`B${rowOf(summary, 'Exporting side')}`).value).toBe('Buyer');
    expect(allText(workbook)).toContain('Prepared by Pactlab. Every input');
  });

  it('writes the bridge as formulas that foot to the stored bridge and move when an assumption changes', async () => {
    const workbook = await roundTrip(scenarioWorkbook(input('BUYER')));
    const result = runIn('USD').result;
    const bridge = workbook.getWorksheet(SHEETS.bridge)!;
    // No pasted values in the arithmetic: every amount is a formula, and the stored figure is only its cached result.
    for (let row = 2; row <= bridge.rowCount; row++) {
      const value = bridge.getCell(`B${row}`).value;
      expect(value && typeof value === 'object' && 'formula' in value).toBe(true);
      expect((value as ExcelJS.CellFormulaValue).formula).toMatch(/^(-?Assumptions!C\d+|B\d+|SUM\(B\d+:B\d+\))(\+(B\d+|SUM\(B\d+:B\d+\)))*$/);
    }
    const total = `B${rowOf(bridge, 'Cash at close')}`;
    result.bridge.lines.forEach((line, index) => {
      expect(evaluate(workbook, SHEETS.bridge, `B${index + 2}`, 'USD').toJSON().amount).toBe(line.amount.amount);
    });
    expect(evaluate(workbook, SHEETS.bridge, total, 'USD').toJSON().amount).toBe(result.bridge.cashAtClose.amount);

    // Flex cash on the Assumptions sheet by 1,000,000: equity value and cash at close move with it.
    const assumptions = workbook.getWorksheet(SHEETS.assumptions)!;
    let cashRow = 0;
    assumptions.eachRow((row, index) => {
      if (row.getCell(2).value === 'Cash') cashRow = index;
    });
    const cash = assumptions.getCell(`C${cashRow}`);
    cash.value = (cash.value as number) + 1_000_000;
    expect(evaluate(workbook, SHEETS.bridge, total, 'USD').toJSON().amount).toBe(Money.of(result.bridge.cashAtClose.amount, 'USD').add(Money.of('1000000', 'USD')).toJSON().amount);
    expect(evaluate(workbook, SHEETS.bridge, `B${rowOf(bridge, 'Equity value')}`, 'USD').toJSON().amount).toBe(Money.of(result.bridge.equityValue.amount, 'USD').add(Money.of('1000000', 'USD')).toJSON().amount);
  });

  it('carries a source and trust level for every input and a citation for every finding', async () => {
    const workbook = await roundTrip(scenarioWorkbook(input('BUYER')));
    const assumptions = workbook.getWorksheet(SHEETS.assumptions)!;
    for (let row = 2; row <= assumptions.rowCount; row++) {
      expect(String(assumptions.getCell(`E${row}`).value)).not.toBe('');
      expect(String(assumptions.getCell(`E${row}`).value)).not.toBe('No citation recorded');
    }
    const text = allText(workbook);
    expect(text).toContain('Loan agreement.pdf, p. 7');
    expect(text).toContain('Claims register.pdf, p. 4');
    expect(text).toContain('3 · Rinsed');
    expect(text).toContain('Typed into assumption set v2 by u-1');
    const findings = workbook.getWorksheet(SHEETS.findings)!;
    const drag = rowOf(findings, 'Copyleft dependency in shipped binary');
    expect(findings.getCell(`D${drag}`).value).toBe('Drag (reprices or hardens terms)');
    expect(findings.getCell(`G${drag}`).value).toBe(-2_000_000);
    expect(findings.getCell(`H${drag}`).value).toBe('TroubledCo export (csv): customer cus_1');
  });

  it('keeps buyer-confidential content out of a seller-side export (the wall)', async () => {
    const buyer = allText(await roundTrip(scenarioWorkbook(input('BUYER'))));
    expect(buyer).toContain('Net revenue retention above plan');
    expect(buyer).toContain('Confirmed value');
    expect(buyer).toContain('Value Investor');

    const seller = allText(await roundTrip(scenarioWorkbook(input('SELLER'))));
    expect(seller).not.toContain('Net revenue retention above plan');
    expect(seller).not.toContain('Confirmed value');
    expect(seller).not.toContain('Expansion revenue');
    expect(seller).not.toMatch(/persona/i);
    expect(seller).toContain('Seller-side export');

    // Defence in depth: offering buyer-only content to a seller-side export is refused outright.
    expect(() => scenarioWorkbook({ ...input('SELLER'), buyerOnly: { persona: 'VALUE_INVESTOR', confirmedValue: ledger } })).toThrow(ExportWallError);
  });

  it('writes JPY at zero decimals and refuses figures Excel cannot hold exactly', async () => {
    const workbook = await roundTrip(scenarioWorkbook(input('BUYER', 'JPY')));
    const bridge = workbook.getWorksheet(SHEETS.bridge)!;
    expect(bridge.getCell('B2').numFmt).toBe('#,##0;-#,##0');
    const result = runIn('JPY').result;
    for (const line of result.bridge.lines) expect(line.amount.amount).not.toContain('.');
    expect(evaluate(workbook, SHEETS.bridge, `B${rowOf(bridge, 'Cash at close')}`, 'JPY').toJSON().amount).toBe(result.bridge.cashAtClose.amount);

    expect(excelNumber('1200000.56')).toBe(1200000.56);
    expect(excelNumber('-0.00')).toBe(0);
    expect(() => excelNumber('12345678901234567.89')).toThrow(NotRepresentableInExcelError);
    expect(negate('0.00')).toBe('0.00');
    expect(negate('-5')).toBe('5');
  });
});
