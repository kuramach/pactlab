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
