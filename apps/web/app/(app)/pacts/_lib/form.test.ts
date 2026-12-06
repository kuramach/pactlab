import { describe, expect, it } from 'vitest';
import { lensesOffered } from '@pactlab/domain';
import { pactFromForm, problemUpTo, stepsFor } from './form';

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const VALID = {
  name: 'Project Harbor',
  baseCurrency: 'USD',
  'buyer.name': 'Alpha Capital',
  'buyer.ownership': 'PRIVATE',
  'seller.name': 'Harbor Software',
  'seller.ownership': 'PUBLIC',
  'seller.ticker': 'hrbr',
  'seller.exchange': 'NASDAQ',
  'seller.companyType': 'SOFTWARE_SAAS',
  'askingPrice.known': 'no',
};

describe('seller-led pacts (T-097)', () => {
  it('names no buyer and skips the buying-entity step', () => {
    const { 'buyer.name': _name, 'buyer.ownership': _ownership, ...rest } = VALID;
    const result = pactFromForm(form({ ...rest, initiatedBy: 'SELLER' }));
    expect(result).toMatchObject({ ok: true, command: { initiatedBy: 'SELLER', buyer: null } });
    expect(stepsFor({ initiatedBy: 'SELLER' })).toEqual(['pact', 'seller', 'asking', 'review']);
    expect(stepsFor({})).toEqual(['pact', 'buyer', 'seller', 'asking', 'review']);
  });

  it('still needs a buyer when the buyer opens the pact', () => {
    const { 'buyer.name': _name, ...rest } = VALID;
    expect(pactFromForm(form(rest))).toMatchObject({ ok: false });
  });
});

describe('pactFromForm', () => {
  it('builds the start-a-Pact command from the wizard fields', () => {
    expect(pactFromForm(form(VALID))).toEqual({
      ok: true,
      command: {
        name: 'Project Harbor',
        baseCurrency: 'USD',
        initiatedBy: 'BUYER',
        buyer: { name: 'Alpha Capital', ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: null },
        seller: {
          name: 'Harbor Software',
          ownership: 'PUBLIC',
          ticker: 'HRBR',
          exchange: 'NASDAQ',
          website: null,
          companyType: 'SOFTWARE_SAAS',
        },
        askingPrice: null,
        linkedSale: null,
        persona: null,
        packModules: [],
        lenses: null,
      },
    });
  });

  it('carries the AI-platform module for a pharma seller, and refuses it for another pack (T-199)', () => {
    const pharma = { ...VALID, 'seller.companyType': 'PHARMA_BIOTECH', packModules: 'AI_PLATFORM' };
    expect(pactFromForm(form(pharma))).toMatchObject({ ok: true, command: { packModules: ['AI_PLATFORM'] } });
    expect(pactFromForm(form({ ...VALID, packModules: 'AI_PLATFORM' }))).toMatchObject({ ok: false, field: 'packModules' });
  });

  it('carries the dental module for a small clinics seller under its own id, never the AI platform (T-210b)', () => {
    const clinics = { ...VALID, 'seller.companyType': 'SMALL_CLINICS' };
    expect(pactFromForm(form({ ...clinics, packModules: 'DENTAL' }))).toMatchObject({ ok: true, command: { packModules: ['DENTAL'] } });
    expect(pactFromForm(form({ ...clinics, packModules: 'AI_PLATFORM' }))).toMatchObject({ ok: false, field: 'packModules', message: 'That module does not apply to this kind of company.' });
    expect(pactFromForm(form({ ...VALID, 'seller.companyType': 'PHARMA_BIOTECH', packModules: 'DENTAL' }))).toMatchObject({ ok: false, field: 'packModules' });
  });

  it('drops a ticker typed for a company later marked private', () => {
    const result = pactFromForm(form({ ...VALID, 'seller.ownership': 'PRIVATE' }));
    expect(result.ok && result.command.seller).toMatchObject({ ticker: null, exchange: null });
  });

  it.each([
    [{ name: '' }, 'Give the Pact a name.'],
    [{ 'buyer.ownership': 'PUBLIC' }, 'A public buyer needs its ticker symbol.'],
    [{ 'seller.companyType': '' }, 'Choose what kind of company the seller is.'],
    [{ 'seller.website': 'harbor' }, 'The seller’s website must be a full http(s) address.'],
  ])('explains what is missing: %o', (override, message) => {
    expect(pactFromForm(form({ ...VALID, ...override }))).toMatchObject({ ok: false, message });
  });
});

describe('problemUpTo', () => {
  it('only blocks a step on fields the user has already reached', () => {
    const pactOnly = { name: 'Project Harbor', baseCurrency: 'USD' };
    expect(problemUpTo('pact', pactOnly)).toBeNull();
    expect(problemUpTo('buyer', pactOnly)).toBe('Name the buying entity.');
    expect(problemUpTo('seller', { ...VALID, 'seller.ticker': '' })).toBe('A public seller needs its ticker symbol.');
    expect(problemUpTo('review', VALID)).toBeNull();
  });
});

describe('asking price in the wizard', () => {
  const PRICED = {
    ...VALID,
    'askingPrice.known': 'yes',
    'askingPrice.amount': '25,000,000',
    'askingPrice.currency': 'USD',
    'askingPrice.basis': 'ENTERPRISE_VALUE',
    'askingPrice.source': 'BANKER',
    'askingPrice.quotedOn': '2026-10-01',
    'askingPrice.earnOutAmount': '',
    'askingPrice.note': '',
  };

  it('adds the asking price to the command, or leaves it out when not known yet', () => {
    const priced = pactFromForm(form(PRICED));
    expect(priced.ok && priced.command.askingPrice).toEqual({
      amount: '25000000',
      currency: 'USD',
      basis: 'ENTERPRISE_VALUE',
      source: 'BANKER',
      quotedOn: '2026-10-01',
      earnOutAmount: null,
      note: null,
    });
    const unknown = pactFromForm(form(VALID));
    expect(unknown.ok && unknown.command.askingPrice).toBeNull();
  });

  it('blocks the asking step until a price is entered or marked unknown', () => {
    expect(problemUpTo('asking', { ...PRICED, 'askingPrice.amount': '' })).toBe('Enter the asking price, or choose “Not known yet”.');
    expect(problemUpTo('asking', { ...PRICED, 'askingPrice.amount': 'lots' })).toBe('Enter the asking price as a number, e.g. 25,000,000.');
    expect(problemUpTo('seller', { ...PRICED, 'askingPrice.amount': '' })).toBeNull();
  });
});

describe('deal-making style (T-105)', () => {
  it('carries the buyer’s persona, and none for a seller-led pact', () => {
    expect(pactFromForm(form({ ...VALID, persona: 'GRAVE_DANCER' }))).toMatchObject({ ok: true, command: { persona: 'GRAVE_DANCER' } });
    expect(pactFromForm(form(VALID))).toMatchObject({ ok: true, command: { persona: null } });
    const { 'buyer.name': _name, 'buyer.ownership': _ownership, ...rest } = VALID;
    expect(pactFromForm(form({ ...rest, initiatedBy: 'SELLER', persona: 'GRAVE_DANCER' }))).toMatchObject({ ok: true, command: { persona: null } });
  });
});

describe('pack lenses at creation (T-218)', () => {
  it('sends the starting selection shown in the lens step, and none when no lens was shown', () => {
    expect(pactFromForm(form({ ...VALID, 'lens.energy.abs': 'on', 'lens.energy.carve-out': 'off' }))).toMatchObject({
      ok: true,
      command: { lenses: [{ id: 'energy.abs', enabled: true }, { id: 'energy.carve-out', enabled: false }] },
    });
    expect(pactFromForm(form(VALID))).toMatchObject({ ok: true, command: { lenses: null } });
  });

  it('adds the lens step only for a company type with lenses to offer (none is offered until its rules ship)', () => {
    expect(stepsFor({ 'seller.companyType': 'HOTELS' })).not.toContain('lenses');
    // The pricing-model lens (T-219) is offered for software.
    expect(stepsFor({ 'seller.companyType': 'SOFTWARE_SAAS' })).toContain('lenses');
    expect(stepsFor({ 'seller.companyType': 'ENERGY_GENERATION' })).toEqual(['pact', 'buyer', 'seller', ...(lensesOffered('ENERGY_GENERATION').length > 0 ? ['lenses'] : []), 'asking', 'review']);
  });
});
