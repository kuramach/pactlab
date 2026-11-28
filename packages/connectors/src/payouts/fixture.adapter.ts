import { createHash } from 'node:crypto';
import { currencyMinorUnits } from '@pactlab/domain/money';
import type { ConnectedAccount, PayoutProvider, TransferRequest, TransferResult } from './types';

/**
 * Stripe Connect without Stripe (dev, demos, tests). Onboarding is a local page; completing it marks
 * the account ready. Conversions use a fixed table of synthetic rates with a fixed date, so tests are
 * repeatable; they are not market rates.
 */
const SYNTHETIC_RATES: Readonly<Record<string, string>> = {
  'JPY>EUR': '0.006123',
  'JPY>USD': '0.006650',
  'USD>EUR': '0.920000',
  'USD>GBP': '0.790000',
  'EUR>USD': '1.087000',
  'GBP>USD': '1.266000',
  'USD>INR': '84.000000',
  'USD>AUD': '1.530000',
  'USD>CAD': '1.390000',
  'USD>JPY': '150.000000',
};
export const FIXTURE_FX_DATE = '2026-11-27';

function times(amount: string, rate: string, decimals: number): string {
  const scale = (value: string) => {
    const [whole = '0', fraction = ''] = value.split('.');
    return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0').slice(0, 6));
  };
  const product = scale(amount) * scale(rate); // ×10^12
  const unit = 10n ** BigInt(12 - decimals);
  const quotient = product / unit;
  const twice = (product % unit) * 2n;
  const rounded = twice > unit || (twice === unit && quotient % 2n === 1n) ? quotient + 1n : quotient;
  const text = rounded.toString().padStart(decimals + 1, '0');
  return decimals === 0 ? text : `${text.slice(0, -decimals)}.${text.slice(-decimals)}`;
}

export class FixturePayoutProvider implements PayoutProvider {
  readonly name = 'FIXTURE' as const;
  private readonly accounts = new Map<string, ConnectedAccount>();
  private readonly transfers = new Map<string, TransferResult>();

  constructor(private readonly onboardingPageUrl: string) {}

  async createAccount(input: { resellerId: string; country: string; payoutCurrency: string }): Promise<{ accountId: string }> {
    const accountId = `acct_fixture_${createHash('sha256').update(input.resellerId).digest('hex').slice(0, 16)}`;
    if (!this.accounts.has(accountId)) this.accounts.set(accountId, { accountId, payoutsEnabled: false, detailsSubmitted: false, country: input.country, payoutCurrency: input.payoutCurrency });
    return { accountId };
  }

  async onboardingLink(accountId: string, returnUrl: string, _refreshUrl?: string): Promise<{ url: string }> {
    const url = new URL(this.onboardingPageUrl);
    url.searchParams.set('account', accountId);
    url.searchParams.set('return', returnUrl);
    return { url: url.toString() };
  }

  /** What the fixture's onboarding page does when the reseller finishes it. */
  completeOnboarding(accountId: string): boolean {
    const account = this.accounts.get(accountId);
    if (!account) return false;
    this.accounts.set(accountId, { ...account, payoutsEnabled: true, detailsSubmitted: true });
    return true;
  }

  async account(accountId: string): Promise<ConnectedAccount | null> {
    return this.accounts.get(accountId) ?? null;
  }

  async transfer(request: TransferRequest): Promise<TransferResult> {
    const replay = this.transfers.get(request.idempotencyKey);
    if (replay) return replay;
    const account = this.accounts.get(request.accountId);
    if (!account?.payoutsEnabled) throw new Error('The connected account cannot receive payouts yet');
    const to = account.payoutCurrency;
    let result: TransferResult;
    if (to === request.currency) {
      result = { transferId: `tr_fixture_${this.transfers.size + 1}`, payoutAmount: request.amount, payoutCurrency: to, fx: null };
    } else {
      const rate = SYNTHETIC_RATES[`${request.currency}>${to}`];
      if (!rate) throw new Error(`The fixture has no ${request.currency} to ${to} rate`);
      result = { transferId: `tr_fixture_${this.transfers.size + 1}`, payoutAmount: times(request.amount, rate, currencyMinorUnits(to)), payoutCurrency: to, fx: { rate, date: FIXTURE_FX_DATE } };
    }
    this.transfers.set(request.idempotencyKey, result);
    return result;
  }
}
