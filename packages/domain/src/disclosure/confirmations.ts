/**
 * Independent confirmations (T-200h, ADR 0078 §3e, decision 6): with the seller's consent, a bank or a key
 * customer answers the buyer directly, bypassing the seller. The buyer proposes and sources the counterparty's
 * address itself; the seller consents per request; Pactlab emails a single-use form valid for 14 days.
 */

export const CONFIRMATION_KINDS = ['BANK_BALANCE', 'CUSTOMER_REVENUE'] as const;
export type ConfirmationKind = (typeof CONFIRMATION_KINDS)[number];

export const CONFIRMATION_STATUSES = ['PROPOSED', 'CONSENTED', 'REFUSED', 'SENT', 'ANSWERED', 'EXPIRED', 'WITHDRAWN'] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];

export const CONFIRMATION_ANSWERS = ['AGREED', 'DISAGREED', 'DECLINED'] as const;
export type ConfirmationAnswer = (typeof CONFIRMATION_ANSWERS)[number];

/** How long the emailed form works. */
export const CONFIRMATION_VALID_DAYS = 14;

/** A sent request past its date reads as expired, whether or not anyone recorded it yet. */
export function confirmationStatus(status: ConfirmationStatus, expiresAt: Date | null, now: Date): ConfirmationStatus {
  return status === 'SENT' && expiresAt !== null && expiresAt <= now ? 'EXPIRED' : status;
}

export function confirmationExpiry(sentAt: Date): Date {
  return new Date(sentAt.getTime() + CONFIRMATION_VALID_DAYS * 24 * 60 * 60 * 1000);
}

/** The evidence an answer becomes: what was asked, of whom, and what they said. Never the address. */
export const THIRD_PARTY_CONFIRMATION_EVIDENCE = 'confirmation.third_party';

/** The signals a confirmation answer drafts under, in `VALUATION_DIRECTION_MAP` (T-200m). */
export const CONFIRMATION_DISAGREED_SIGNAL = 'counterparty-disagreed';
export const CONFIRMATION_DECLINED_SIGNAL = 'counterparty-declined';
export const CONFIRMATION_AGREED_SIGNAL = 'counterparty-agreed';

/**
 * How far the counterparty's figure may sit from the stated one before it is a disagreement worth a person's
 * look: 0.5% of the stated figure. A rounding difference on a bank balance stays an agreement.
 */
export const CONFIRMATION_TOLERANCE = '0.005';

export type ConfirmationOutcome =
  | { readonly kind: 'AGREED' }
  | { readonly kind: 'WITHIN_TOLERANCE'; readonly difference: string }
  | { readonly kind: 'DISAGREED'; readonly difference: string; readonly share: string }
  | { readonly kind: 'DECLINED' };

const SCALE = 6;
const FACTOR = 10n ** BigInt(SCALE);
const DECIMAL = /^-?\d{1,15}(\.\d{1,6})?$/;
function scaled(raw: string): bigint {
  const text = raw.trim();
  if (!DECIMAL.test(text)) throw new Error('Not a plain decimal.');
  const negative = text.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? text.slice(1) : text).split('.');
  const value = BigInt(whole) * FACTOR + BigInt(fraction.padEnd(SCALE, '0'));
  return negative ? -value : value;
}
function plain(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const fraction = (absolute % FACTOR).toString().padStart(SCALE, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${absolute / FACTOR}${fraction ? `.${fraction}` : ''}`;
}

/**
 * Reads an answer against the stated figure, deterministically and in decimals (rule 3). A counterparty that
 * gave its own figure within the tolerance agreed in substance; beyond it, or a decline, is for a person to weigh.
 */
export function confirmationOutcome(input: {
  readonly statedAmount: string;
  readonly answer: ConfirmationAnswer;
  readonly answerAmount: string | null;
}): ConfirmationOutcome {
  if (input.answer === 'AGREED') return { kind: 'AGREED' };
  if (input.answer === 'DECLINED' || input.answerAmount === null) return { kind: 'DECLINED' };
  const stated = scaled(input.statedAmount);
  const given = scaled(input.answerAmount);
  const difference = given - stated;
  const absolute = difference < 0n ? -difference : difference;
  const base = stated < 0n ? -stated : stated;
  // |difference| ≤ tolerance × |stated|, compared in scaled integers.
  if (absolute * FACTOR <= scaled(CONFIRMATION_TOLERANCE) * base) return { kind: 'WITHIN_TOLERANCE', difference: plain(difference) };
  const share = base === 0n ? null : (absolute * FACTOR * 100n) / base;
  return { kind: 'DISAGREED', difference: plain(difference), share: share === null ? '' : plain(share) };
}
