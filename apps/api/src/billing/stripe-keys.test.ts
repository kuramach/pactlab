import { describe, expect, it } from 'vitest';
import { stripeKeys } from './stripe-keys';

describe('stripeKeys (T-087b)', () => {
  it('needs both keys, and a deployed `unset` placeholder is not a key', () => {
    expect(stripeKeys({ STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_WEBHOOK_SECRET: 'whsec_1' })).toEqual({ secretKey: 'sk_test_1', webhookSecret: 'whsec_1' });
    expect(stripeKeys({ STRIPE_SECRET_KEY: 'unset', STRIPE_WEBHOOK_SECRET: 'unset' })).toBeNull();
    expect(stripeKeys({ STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_WEBHOOK_SECRET: 'unset' })).toBeNull();
    expect(stripeKeys({ STRIPE_SECRET_KEY: 'sk_test_1' })).toBeNull();
    expect(stripeKeys({})).toBeNull();
  });
});
