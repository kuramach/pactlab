import { describe, expect, it } from 'vitest';
import { draftFromForm, effectiveFromInput, fieldLabel } from './pricing-form';

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const usd = {
  fixedFee: '6,000',
  baseDocuments: '500',
  baseAiBudget: '50',
  'band-0-upTo': '25000000',
  'band-0-bps': '5',
  'band-0-documents': '1000',
  'band-0-aiBudget': '100',
  'band-1-upTo': '',
  'band-1-bps': '1',
  'band-1-documents': '5000',
  'band-1-aiBudget': '500',
  // The blank row for a new band is left out.
  'band-2-upTo': '',
  'band-2-bps': '',
  variableCap: '50000',
  pilotFlat: '5000',
  rounding: '0.01',
};

describe('draftFromForm', () => {
  it('reads the book as decimal strings, with the last band open-ended and blank rows left out', () => {
    const result = draftFromForm(form(usd), 'US');
    expect(result).toEqual({
      ok: true,
      book: {
        market: 'US',
        currency: 'USD',
        fixedFee: '6000',
        baseIncludes: { documents: 500, aiBudget: '50' },
        bands: [
          { upTo: '25000000', bps: '5', includes: { documents: 1000, aiBudget: '100' } },
          { upTo: null, bps: '1', includes: { documents: 5000, aiBudget: '500' } },
        ],
        variableCap: '50000',
        pilotFlat: '5000',
        rounding: '0.01',
        plans: [],
      },
    });
  });

  it('reads Team and Firm (T-215); a plan with no fixed-fee discount is left out, and a plan’s problem is named by the plan', () => {
    const team = { 'plan-TEAM-fixedDiscountPct': '20', 'plan-TEAM-variableDiscountPct': '20', 'plan-TEAM-includedPacts': '10', 'plan-TEAM-prepaidAmount': '40,000' };
    expect(draftFromForm(form({ ...usd, ...team, 'plan-FIRM-fixedDiscountPct': '' }), 'US')).toMatchObject({ ok: true, book: { plans: [{ plan: 'TEAM', fixedDiscountPct: '20', variableDiscountPct: '20', includedPacts: 10, prepaidAmount: '40000' }] } });
    const firm = { 'plan-FIRM-fixedDiscountPct': '30', 'plan-FIRM-variableDiscountPct': '30', 'plan-FIRM-includedPacts': '', 'plan-FIRM-prepaidAmount': '105000' };
    expect(draftFromForm(form({ ...usd, ...firm }), 'US')).toEqual({ ok: false, field: 'plans.FIRM.includedPacts' });
    expect(fieldLabel('plans.FIRM.includedPacts')).toBe('Firm: pacts a year');
    expect(fieldLabel('plans.TEAM.prepaidAmount')).toBe('Team: prepaid amount');
    expect(fieldLabel('plans.TEAM')).toBe('Team plan');
  });

  it('names the first field the domain refuses', () => {
    expect(draftFromForm(form({ ...usd, 'band-1-upTo': '1000' }), 'US')).toEqual({ ok: false, field: 'bands.1.upTo' });
    expect(draftFromForm(form({ ...usd, fixedFee: '5000.5.5' }), 'US')).toEqual({ ok: false, field: 'fixedFee' });
    expect(draftFromForm(form({ ...usd, 'band-0-bps': '', 'band-1-bps': '' }), 'US')).toEqual({ ok: false, field: 'bands' });
    // France's book is in euros: the market names its currency.
    expect(draftFromForm(form(usd), 'FR')).toMatchObject({ ok: true, book: { market: 'FR', currency: 'EUR' } });
  });
});

describe('fieldLabel', () => {
  it('names fields for people', () => {
    expect(fieldLabel('fixedFee')).toBe('Fixed fee');
    expect(fieldLabel('bands.1.bps')).toBe('Band 2 basis points');
    expect(fieldLabel('bands.0.includes.aiBudget')).toBe('Band 1 AI budget');
    expect(fieldLabel('bands.2')).toBe('Band 3');
  });
});

describe('effectiveFromInput', () => {
  it('reads the time in the operator’s own zone, and blank as now', () => {
    expect(effectiveFromInput('')).toEqual({ ok: true, at: null });
    expect(effectiveFromInput('2027-01-01T09:30')).toEqual({ ok: true, at: '2027-01-01T09:30:00.000Z' });
    expect(effectiveFromInput('2027-01-01T09:30', 'Europe/Berlin')).toEqual({ ok: true, at: '2027-01-01T08:30:00.000Z' });
    expect(effectiveFromInput('2027-02-30T09:30x')).toEqual({ ok: false });
    expect(effectiveFromInput('tomorrow')).toEqual({ ok: false });
  });
});
