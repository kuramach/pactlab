import { currencyScale } from '@pactlab/calculations';
import ExcelJS from 'exceljs';
import type { Cell, NumberFormat, WorkbookModel } from './scenario-workbook';

/**
 * The one place a workbook model becomes .xlsx bytes (T-208), behind ExcelJS. Excel stores numbers
 * as doubles, so each stored decimal string is handed over only when it survives the trip exactly;
 * one that would not (beyond ~15 significant digits) is refused rather than silently rounded.
 */

export class NotRepresentableInExcelError extends Error {
  constructor(readonly value: string) {
    super('A figure cannot be written to Excel exactly');
    this.name = 'NotRepresentableInExcelError';
  }
}

/** Canonical decimal text: no leading `+`, no trailing fractional zeros, `-0` as `0`. */
function canonical(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new NotRepresentableInExcelError(value);
  const whole = (match[2] ?? '').replace(/^0+(?=\d)/, '');
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  const body = fraction ? `${whole}.${fraction}` : whole;
  return body === '0' ? '0' : `${match[1]}${body}`;
}

/** The decimal as the number Excel will store, only when that number prints back as the same decimal. */
export function excelNumber(value: string): number {
  const exact = canonical(value);
  const encoded = Number(exact);
  // Number#toString switches to exponent form past 1e21 and below 1e-6; neither occurs for money or rates here.
  if (!Number.isFinite(encoded) || canonical(String(encoded)) !== exact) throw new NotRepresentableInExcelError(value);
  return encoded;
}

function numberFormat(format: NumberFormat, currency: string): string {
  switch (format) {
    case 'money': {
      const scale = currencyScale(currency);
      const pattern = scale === 0 ? '#,##0' : `#,##0.${'0'.repeat(scale)}`;
      return `${pattern};-${pattern}`;
    }
    case 'rate':
      return '0.00##%';
    case 'multiple':
      return '0.0###"×"';
    case 'count':
      return '#,##0.####';
  }
}

function write(target: ExcelJS.Cell, cell: Cell, currency: string) {
  if (cell === null) return;
  if (cell.kind === 'text') {
    target.value = cell.text;
    if (cell.bold) target.font = { bold: true };
    return;
  }
  target.numFmt = numberFormat(cell.format, currency);
  target.value = cell.kind === 'number' ? excelNumber(cell.value) : { formula: cell.formula, result: excelNumber(cell.result) };
}

export async function writeXlsx(model: WorkbookModel, meta: { createdAt: string }): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Pactlab';
  workbook.created = new Date(meta.createdAt);
  workbook.modified = new Date(meta.createdAt);
  // Excel recalculates every formula on open, so a flexed input moves the bridge straight away.
  workbook.calcProperties.fullCalcOnLoad = true;
  for (const sheet of model.sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);
    sheet.columnWidths.forEach((width, index) => {
      worksheet.getColumn(index + 1).width = width;
    });
    sheet.rows.forEach((row, r) => {
      row.forEach((cell, c) => write(worksheet.getCell(r + 1, c + 1), cell, model.currency));
    });
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
