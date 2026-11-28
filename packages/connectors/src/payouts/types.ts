/**
 * Reseller payouts (T-093 Part 3) behind one seam. KYC, tax forms and bank details live with the
 * payout provider (Stripe Connect); Pactlab keeps only the connected account's id and status.
 *
 * Only the fixture adapter exists: Stripe Connect is a paid dependency, enabled in no environment until
 * Kumar's approval is recorded in the task file (docs/runbooks/reseller-payouts.md). A live adapter is
 * written then, against the Stripe types installed at that time.
 */
export type PayoutProviderName = 'STRIPE_CONNECT' | 'FIXTURE';

export interface ConnectedAccount {
  readonly accountId: string;
  /** Onboarding (KYC, tax, bank) is finished and the provider pays out to it. */
  readonly payoutsEnabled: boolean;
  readonly detailsSubmitted: boolean;
  readonly country: string;
  /** The currency the provider pays this account in. */
  readonly payoutCurrency: string;
}

export interface TransferRequest {
  readonly accountId: string;
  /** The payable balance, in the accrual currency, as a decimal string. */
  readonly amount: string;
  readonly currency: string;
  /** Replays with the same key return the same transfer. */
  readonly idempotencyKey: string;
}

export interface TransferResult {
  readonly transferId: string;
  readonly payoutAmount: string;
  readonly payoutCurrency: string;
  /** The provider's conversion, when the payout currency differs; null otherwise. */
  readonly fx: { readonly rate: string; readonly date: string } | null;
}

export interface PayoutProvider {
  readonly name: PayoutProviderName;
  createAccount(input: { resellerId: string; country: string; payoutCurrency: string }): Promise<{ accountId: string }>;
  /** A link the reseller follows to onboard with the provider (never a Pactlab form). */
  onboardingLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<{ url: string }>;
  account(accountId: string): Promise<ConnectedAccount | null>;
  transfer(request: TransferRequest): Promise<TransferResult>;
}

/** Payouts not enabled in this environment: refused, never faked. */
export class UnconfiguredPayoutProvider implements PayoutProvider {
  readonly name = 'STRIPE_CONNECT' as const;
  private refuse<T>(): Promise<T> {
    return Promise.reject(new Error('Reseller payouts are not enabled in this environment'));
  }
  createAccount() {
    return this.refuse<{ accountId: string }>();
  }
  onboardingLink() {
    return this.refuse<{ url: string }>();
  }
  account() {
    return this.refuse<ConnectedAccount | null>();
  }
  transfer() {
    return this.refuse<TransferResult>();
  }
}
