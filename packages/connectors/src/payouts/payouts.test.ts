import { describe, expect, it } from 'vitest';
import { FIXTURE_FX_DATE, FixturePayoutProvider, UnconfiguredPayoutProvider } from './index';

describe('fixture payouts', () => {
  it('onboards, then transfers once per key, converting with the rate and date', async () => {
    const provider = new FixturePayoutProvider('http://localhost:3000/reseller/connect/fixture');
    const { accountId } = await provider.createAccount({ resellerId: 'r1', country: 'DE', payoutCurrency: 'EUR' });
    expect((await provider.onboardingLink(accountId, 'http://x/return', 'http://x/refresh')).url).toContain(accountId);
    await expect(provider.transfer({ accountId, amount: '101250', currency: 'JPY', idempotencyKey: 'k1' })).rejects.toThrow(/cannot receive/);
    expect(provider.completeOnboarding(accountId)).toBe(true);
    const first = await provider.transfer({ accountId, amount: '101250', currency: 'JPY', idempotencyKey: 'k1' });
    expect(first).toEqual({ transferId: 'tr_fixture_1', payoutAmount: '619.95', payoutCurrency: 'EUR', fx: { rate: '0.006123', date: FIXTURE_FX_DATE } });
    expect(await provider.transfer({ accountId, amount: '101250', currency: 'JPY', idempotencyKey: 'k1' })).toEqual(first);
  });

  it('refuses everything when payouts are not enabled', async () => {
    await expect(new UnconfiguredPayoutProvider().createAccount()).rejects.toThrow(/not enabled/);
  });
});
