import { currencyMinorUnits } from '../money/currencies';
import { FACTOR, SCALE, divideHalfEven, fromScaled, toScaled } from '../pricing/decimal';

/** Exact money helpers for the commission ledger (rule 3): scaled integers, half-even at the minor unit. */

export function scaled(amount: string): bigint {
  const value = toScaled(amount);
  if (value === null) throw new RangeError(`Not a decimal amount: ${amount}`);
  return value;
}

const unitOf = (currency: string): bigint => 10n ** BigInt(SCALE - currencyMinorUnits(currency));

/** A scaled amount as a decimal string at the currency's minor unit. */
export const show = (value: bigint, currency: string): string => fromScaled(value, currencyMinorUnits(currency));

function signedRound(product: bigint, divisor: bigint, unit: bigint): bigint {
  const negative = product < 0n;
  const rounded = divideHalfEven(negative ? -product : product, divisor * unit * FACTOR) * unit;
  return negative ? -rounded : rounded;
}

/** `percent` % of a scaled amount, rounded half-even at the currency's minor unit. */
export function percentOf(amount: bigint, percent: string, currency: string): bigint {
  return signedRound(amount * scaled(percent), 100n, unitOf(currency));
}

/** A scaled amount × a rate, rounded half-even at the target currency's minor unit. */
export function convert(amount: bigint, rate: string, toCurrency: string): bigint {
  return signedRound(amount * scaled(rate), 1n, unitOf(toCurrency));
}
