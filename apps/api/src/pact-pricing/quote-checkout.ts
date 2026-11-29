import { fromMinorUnits, toMinorUnits, type CheckoutLine, type ItemizedCheckout } from '@pactlab/connectors';
import type { StoredQuote } from '@pactlab/db';
import { formatAmount } from '@pactlab/domain';

/** Stripe allows 500 characters on a product description and 40 on a coupon name. */
const DISCOUNT_NAME_MAX = 40;

function bandDescription(line: StoredQuote['lines'][number], currency: string): string {
  const from = formatAmount(line.from ?? '0', currency, { fraction: 'trim' });
  const to = line.upTo === null ? 'and above' : `to ${formatAmount(line.upTo, currency, { fraction: 'trim' })}`;
  return `${line.bps ?? '0'} bps of enterprise value from ${from} ${to}`;
}

function discountName(stored: StoredQuote): string {
  const promo = stored.lines.find((line) => line.kind === 'PROMO' && line.applied);
  const reseller = stored.lines.find((line) => line.kind === 'RESELLER' && line.applied);
  const partner = reseller ? `Partner discount (${reseller.percent ?? '0'}%)` : null;
  const name = promo && partner ? `Promo ${stored.promoCode ?? ''} + partner discount` : promo ? `Promo code ${stored.promoCode ?? ''}` : (partner ?? 'Discount');
  return name.slice(0, DISCOUNT_NAME_MAX);
}

/**
 * A stored quote's lines as an itemized Stripe Checkout (T-177c), in the quote's own currency at its own
 * minor unit: the fixed fee, each band of the variable (or the variable once, at its cap, when the cap
 * bit), and the applied discount as one amount. Nothing is recomputed: every amount is a stored line,
 * and the result must foot to the quote's stored total or it is refused.
 */
export function itemizedCheckout(stored: StoredQuote): ItemizedCheckout {
  const { currency } = stored;
  const minor = (amount: string) => toMinorUnits(amount, currency);
  const fixed = stored.lines.find((line) => line.kind === 'FIXED');
  if (!fixed) throw new Error('A quote without its fixed line');
  const bands = stored.lines.filter((line) => line.kind === 'BAND');
  const variable = minor(stored.subtotal) - minor(fixed.amount);
  const uncapped = bands.reduce((sum, band) => sum + minor(band.amount), 0);

  const lines: CheckoutLine[] = [{ name: stored.pilot ? 'Pactlab pact: pilot fee' : 'Pactlab pact: fixed fee', description: null, amount: fixed.amount }];
  if (uncapped === variable) {
    for (const band of bands) if (minor(band.amount) > 0) lines.push({ name: 'Pactlab pact: variable fee', description: bandDescription(band, currency), amount: band.amount });
  } else if (variable > 0) {
    lines.push({ name: 'Pactlab pact: variable fee (capped)', description: `Capped at ${formatAmount(stored.variableCap, currency, { fraction: 'trim' })}`, amount: fromMinorUnits(variable, currency) });
  }

  const off = stored.lines.filter((line) => (line.kind === 'PROMO' || line.kind === 'RESELLER') && line.applied).reduce((sum, line) => sum + minor(line.amount), 0);
  const gross = lines.reduce((sum, line) => sum + minor(line.amount), 0);
  if (gross !== minor(stored.subtotal) || gross - off !== minor(stored.total)) throw new Error('The quote does not foot to its stored total');
  return { currency, lines, discount: off > 0 ? { name: discountName(stored), amount: fromMinorUnits(off, currency) } : null };
}
