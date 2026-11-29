import type { StoredQuote } from '@pactlab/db';
import { describe, expect, it } from 'vitest';
import { itemizedCheckout } from './quote-checkout';

const band = (from: string, upTo: string | null, bps: string, amount: string) => ({ kind: 'BAND' as const, from, upTo, bps, slice: null, percent: null, amount, applied: true });
const base = { currency: 'USD', pilot: false, variableCap: '50000.00', promoCode: null, lines: [] } as unknown as StoredQuote;

describe('a stored quote as Checkout lines (T-177c)', () => {
  it('a capped variable is one line at the cap; the discount is the applied lines, named by who gave it', () => {
    const stored = {
      ...base,
      subtotal: '55000.00',
      total: '49500.00',
      lines: [
        { kind: 'FIXED', from: null, upTo: null, bps: null, slice: null, percent: null, amount: '5000.00', applied: true },
        band('0.00', '25000000.00', '5', '12500.00'),
        band('25000000.00', '100000000.00', '2', '15000.00'),
        band('100000000.00', null, '1', '40000.00'),
        { kind: 'RESELLER', from: null, upTo: null, bps: null, slice: null, percent: '10', amount: '5500.00', applied: true },
      ],
    } as unknown as StoredQuote;
    expect(itemizedCheckout(stored)).toEqual({
      currency: 'USD',
      lines: [
        { name: 'Pactlab pact: fixed fee', description: null, amount: '5000.00' },
        { name: 'Pactlab pact: variable fee (capped)', description: 'Capped at USD 50,000', amount: '50000.00' },
      ],
      discount: { name: 'Partner discount (10%)', amount: '5500.00' },
    });
  });

  it('a quote whose lines do not foot to its total is refused', () => {
    const stored = { ...base, subtotal: '5000.00', total: '4000.00', lines: [{ kind: 'FIXED', from: null, upTo: null, bps: null, slice: null, percent: null, amount: '5000.00', applied: true }] } as unknown as StoredQuote;
    expect(() => itemizedCheckout(stored)).toThrow();
  });
});
