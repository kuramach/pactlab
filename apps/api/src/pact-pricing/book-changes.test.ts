import { describe, expect, it } from 'vitest';
import { bookChanges } from './book-changes';

const allowance = (documents: number, aiBudget: string) => ({ documents, aiBudget });
const book = {
  fixedFee: '5000.00',
  baseIncludes: allowance(500, '50.00'),
  bands: [
    { upTo: '25000000.00', bps: '5', includes: allowance(1000, '100.00') },
    { upTo: null, bps: '1', includes: allowance(5000, '500.00') },
  ],
  variableCap: '50000.00',
  pilotFlat: '5000.00',
  rounding: '0.01',
};

describe('bookChanges', () => {
  it('names nothing for an unchanged copy', () => {
    expect(bookChanges(book, structuredClone(book))).toEqual([]);
  });

  it('names each changed field with its value before and after', () => {
    const after = structuredClone(book);
    after.fixedFee = '6000.00';
    after.bands[0]!.bps = '4';
    expect(bookChanges(book, after)).toEqual([
      { field: 'fixedFee', from: '5000.00', to: '6000.00' },
      { field: 'bands.0.bps', from: '5', to: '4' },
    ]);
  });

  it('names a band added or removed as one line', () => {
    const after = structuredClone(book);
    after.bands = [{ ...book.bands[0]!, upTo: '25000000.00' }, { upTo: '100000000.00', bps: '2', includes: allowance(2500, '250.00') }, book.bands[1]!];
    expect(bookChanges(book, after)).toEqual([
      { field: 'bands.1.upTo', from: null, to: '100000000.00' },
      { field: 'bands.1.bps', from: '1', to: '2' },
      { field: 'bands.1.includes.documents', from: '5000', to: '2500' },
      { field: 'bands.1.includes.aiBudget', from: '500.00', to: '250.00' },
      { field: 'bands.2', from: null, to: '1 bps up to no limit' },
    ]);
    expect(bookChanges(after, book).at(-1)).toEqual({ field: 'bands.2', from: '1 bps up to no limit', to: null });
  });

  it('names plan terms changed, and a plan added or removed as one line (T-215)', () => {
    const team = { plan: 'TEAM' as const, fixedDiscountPct: '20', variableDiscountPct: '20', includedPacts: 10, prepaidAmount: '40000.00' };
    const before = { ...book, plans: [team] };
    expect(bookChanges(before, { ...book, plans: [{ ...team, fixedDiscountPct: '25', prepaidAmount: '37500.00' }] })).toEqual([
      { field: 'plans.TEAM.fixedDiscountPct', from: '20', to: '25' },
      { field: 'plans.TEAM.prepaidAmount', from: '40000.00', to: '37500.00' },
    ]);
    expect(bookChanges(book, before)).toEqual([{ field: 'plans.TEAM', from: null, to: '20% / 20% off, 10 pacts, 40000.00 prepaid' }]);
  });
});
