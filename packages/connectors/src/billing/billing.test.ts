import { describe, expect, it } from 'vitest';
import type Stripe from 'stripe';
import { BillingSignatureError, FixtureBillingProvider, minorUnits, mirroredStatus, StripeBillingProvider, toMinorUnits } from './index';

describe('billing adapter (T-087)', () => {
  const provider = new FixtureBillingProvider('whsec_test_fixture', 'http://localhost:3000/billing/fixture-checkout');

  it('a fixture one-time checkout yields one signed, verifiable checkout.completed', async () => {
    const { url } = await provider.createCheckout({ organizationId: 'org-1', planKey: 'PACT', priceId: 'price_pact', mode: 'payment', customerId: null, email: 'a@example.test', promotionCodeId: null, successUrl: 'http://x/ok', cancelUrl: 'http://x/no', automaticTax: false });
    const session = new URL(url).searchParams.get('session')!;
    const [delivery] = provider.complete(session);
    expect(provider.verifyEvent(delivery!.payload, delivery!.signature)).toMatchObject({ type: 'checkout.completed', mode: 'payment', paid: true, organizationId: 'org-1', planKey: 'PACT' });
    expect(() => provider.complete(session)).toThrow();
  });

  it('a subscription checkout also yields the subscription and its first paid invoice', async () => {
    const { url } = await provider.createCheckout({ organizationId: 'org-2', planKey: 'TEAM_ANNUAL', priceId: 'price_team', mode: 'subscription', customerId: 'cus_x', email: null, promotionCodeId: null, successUrl: 'http://x/ok', cancelUrl: 'http://x/no', automaticTax: false });
    const events = provider.complete(new URL(url).searchParams.get('session')!).map((delivery) => provider.verifyEvent(delivery.payload, delivery.signature));
    expect(events.map((event) => event.type)).toEqual(['checkout.completed', 'subscription.changed', 'invoice.paid']);
    const changed = events[1] as Extract<(typeof events)[number], { type: 'subscription.changed' }>;
    expect(changed.subscription).toMatchObject({ status: 'ACTIVE', priceId: 'price_team', organizationId: 'org-2' });
    expect(changed.subscription.periodEnd!.getTime()).toBeGreaterThan(Date.now());
  });

  it('a tampered or wrongly signed event is refused', () => {
    const delivery = provider.sign('checkout.session.completed', { id: 'cs_1', mode: 'payment', payment_status: 'paid' });
    expect(() => provider.verifyEvent(delivery.payload.replace('paid', 'unpaid'), delivery.signature)).toThrow(BillingSignatureError);
    const other = new FixtureBillingProvider('whsec_other', 'http://x');
    expect(() => other.verifyEvent(delivery.payload, delivery.signature)).toThrow(BillingSignatureError);
  });

  it('amounts to minor units without floats; Stripe statuses fold to three', () => {
    expect(minorUnits('2500')).toBe(250000);
    expect(minorUnits('12.5')).toBe(1250);
    expect(minorUnits('0.07')).toBe(7);
    expect(() => minorUnits('1.234')).toThrow();
    expect(['active', 'trialing', 'past_due', 'unpaid', 'canceled', 'incomplete_expired'].map(mirroredStatus)).toEqual(['ACTIVE', 'ACTIVE', 'PAST_DUE', 'PAST_DUE', 'CANCELED', 'CANCELED']);
  });
});

describe('collected money and refunds (T-093)', () => {
  const provider = new FixtureBillingProvider('whsec_test_fixture', 'http://localhost:3000/billing/fixture-checkout');

  it('reads what Stripe collected, at the currency minor unit, and the cumulative refund', async () => {
    const { url } = await provider.createCheckout({ organizationId: 'org-3', planKey: 'PACT', priceId: 'price_pact', mode: 'payment', customerId: 'cus_3', email: null, promotionCodeId: null, successUrl: 'http://x/ok', cancelUrl: 'http://x/no', automaticTax: false, expected: { amount: '675000', currency: 'JPY' } });
    const [delivery] = provider.complete(new URL(url).searchParams.get('session')!);
    const event = provider.verifyEvent(delivery!.payload, delivery!.signature);
    expect(event).toMatchObject({ type: 'checkout.completed', collected: { amount: '675000', currency: 'JPY' } });
    const intent = (event as { collected: { paymentIntentId: string } }).collected.paymentIntentId;
    const refund = provider.refund('cus_3', intent, '675000', 'JPY');
    expect(provider.verifyEvent(refund.payload, refund.signature)).toMatchObject({ type: 'charge.refunded', paymentIntentId: intent, refunded: '675000', currency: 'JPY', fullyRefunded: true });
    const partial = provider.refund('cus_3', intent, '1000', 'JPY', false);
    expect(provider.verifyEvent(partial.payload, partial.signature)).toMatchObject({ type: 'charge.refunded', fullyRefunded: false });
    const renewal = provider.renewal('cus_3', 'sub_x', '16200.00', 'USD', new Date('2027-03-15T00:00:00Z'));
    expect(provider.verifyEvent(renewal.payload, renewal.signature)).toMatchObject({ type: 'invoice.paid', collected: { amount: '16200.00', currency: 'USD', at: new Date('2027-03-15T00:00:00Z') } });
  });
});

describe('itemized checkout from a pact quote (T-177c)', () => {
  const lines = [
    { name: 'Pactlab pact: fixed fee', description: null, amount: '5000.00' },
    { name: 'Pactlab pact: variable fee', description: '5 bps on USD 0–25,000,000', amount: '12500.00' },
    { name: 'Pactlab pact: variable fee', description: '2 bps on USD 25,000,000–100,000,000', amount: '15000.00' },
  ];
  const base = { organizationId: 'org-q', planKey: 'PACT', priceId: null, mode: 'payment' as const, customerId: 'cus_q', email: null, promotionCodeId: null, successUrl: 'http://x/ok', cancelUrl: 'http://x/no', automaticTax: false };

  it('minor units follow the currency: whole yen, cents, trailing zeros accepted, extra digits refused', () => {
    expect(toMinorUnits('32500.00', 'USD')).toBe(3250000);
    expect(toMinorUnits('7350000', 'JPY')).toBe(7350000);
    expect(toMinorUnits('7350000.000000', 'JPY')).toBe(7350000);
    expect(() => toMinorUnits('7350000.5', 'JPY')).toThrow();
    expect(() => toMinorUnits('1.005', 'USD')).toThrow();
    expect(() => toMinorUnits('-1', 'USD')).toThrow();
  });

  it('Stripe receives price_data lines in the quote currency and the discount as one single-use coupon', async () => {
    const calls: { coupons: unknown[]; sessions: Record<string, unknown>[] } = { coupons: [], sessions: [] };
    const client = {
      coupons: { create: async (params: unknown) => (calls.coupons.push(params), { id: 'coupon_q' }) },
      checkout: { sessions: { create: async (params: Record<string, unknown>) => (calls.sessions.push(params), { url: 'https://checkout.stripe.test/c', customer: 'cus_q' }) } },
    } as unknown as Stripe;
    const stripe = new StripeBillingProvider('sk_test_unused', 'whsec_unused', client);
    await stripe.createCheckout({ ...base, itemized: { currency: 'USD', lines, discount: { name: 'Promo code SPRING20', amount: '6500.00' } }, metadata: { quoteId: 'q-1', dealId: 'd-1' } });
    expect(calls.coupons).toEqual([{ name: 'Promo code SPRING20', duration: 'once', amount_off: 650000, currency: 'usd', max_redemptions: 1 }]);
    const session = calls.sessions[0]!;
    expect(session['line_items']).toEqual([
      { quantity: 1, price_data: { currency: 'usd', unit_amount: 500000, product_data: { name: 'Pactlab pact: fixed fee' } } },
      { quantity: 1, price_data: { currency: 'usd', unit_amount: 1250000, product_data: { name: 'Pactlab pact: variable fee', description: '5 bps on USD 0–25,000,000' } } },
      { quantity: 1, price_data: { currency: 'usd', unit_amount: 1500000, product_data: { name: 'Pactlab pact: variable fee', description: '2 bps on USD 25,000,000–100,000,000' } } },
    ]);
    expect(session['discounts']).toEqual([{ coupon: 'coupon_q' }]);
    expect(session['metadata']).toEqual({ quoteId: 'q-1', dealId: 'd-1', organizationId: 'org-q', planKey: 'PACT' });
  });

  it('the fixture charges the lines less the coupon and names the quote on its completed event', async () => {
    const provider = new FixtureBillingProvider('whsec_test_fixture', 'http://localhost:3000/billing/fixture-checkout');
    const { url } = await provider.createCheckout({ ...base, itemized: { currency: 'JPY', lines: [{ name: 'Fixed', description: null, amount: '750000' }, { name: 'Variable', description: null, amount: '6600000' }], discount: null }, metadata: { quoteId: 'q-2', dealId: 'd-2' } });
    const [delivery] = provider.complete(new URL(url).searchParams.get('session')!);
    expect(provider.verifyEvent(delivery!.payload, delivery!.signature)).toMatchObject({ type: 'checkout.completed', quoteId: 'q-2', dealId: 'd-2', collected: { amount: '7350000', currency: 'JPY' } });
    await expect(provider.createCheckout({ ...base, itemized: { currency: 'JPY', lines: [{ name: 'Fixed', description: null, amount: '1.5' }], discount: null } })).rejects.toThrow();
    await expect(provider.createCheckout(base)).rejects.toThrow();
  });
});
