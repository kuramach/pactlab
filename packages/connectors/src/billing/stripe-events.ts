import type Stripe from 'stripe';
import { currencyMinorUnits } from '@pactlab/domain/money';
import { BillingSignatureError, type BillingEvent, type MirroredStatus, type SubscriptionSnapshot } from './types';

/** Stripe's subscription states, folded into the three Pactlab mirrors. */
export function mirroredStatus(status: string): MirroredStatus {
  if (status === 'active' || status === 'trialing') return 'ACTIVE';
  if (status === 'canceled' || status === 'incomplete_expired') return 'CANCELED';
  return 'PAST_DUE';
}

const idOf = (value: unknown): string | null => (typeof value === 'string' ? value : value && typeof value === 'object' && 'id' in value ? String((value as { id: unknown }).id) : null);
const at = (seconds: unknown) => (typeof seconds === 'number' ? new Date(seconds * 1000) : null);

/** Stripe's integer minor units as a decimal string, at the currency's own minor unit (JPY none). */
export function fromMinorUnits(value: number, currency: string): string {
  const digits = currencyMinorUnits(currency);
  const negative = value < 0;
  const text = String(Math.abs(Math.trunc(value))).padStart(digits + 1, '0');
  const shown = digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`;
  return negative ? `-${shown}` : shown;
}

function collected(amount: number | null | undefined, currency: string | null | undefined, paymentIntent: unknown, when: Date | null): { paymentIntentId: string | null; amount: string; currency: string; at: Date } | null {
  if (typeof amount !== 'number' || amount <= 0 || !currency) return null;
  const code = currency.toUpperCase();
  return { paymentIntentId: idOf(paymentIntent), amount: fromMinorUnits(amount, code), currency: code, at: when ?? new Date() };
}

/** A subscription as Stripe returns it (periods live on its items since API 2025-03). */
export function snapshotOf(subscription: Stripe.Subscription): SubscriptionSnapshot {
  const item = subscription.items?.data?.[0];
  return {
    subscriptionId: subscription.id,
    customerId: idOf(subscription.customer) ?? '',
    status: mirroredStatus(subscription.status),
    priceId: item?.price?.id ?? null,
    periodStart: at(item?.current_period_start),
    periodEnd: at(item?.current_period_end),
    organizationId: subscription.metadata?.['organizationId'] ?? null,
  };
}

/** Verify a webhook with Stripe's own signature check (offline), then normalize it. */
export function verifyStripeEvent(stripe: Stripe, rawBody: string, signature: string, secret: string): BillingEvent {
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch {
    throw new BillingSignatureError();
  }
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      return {
        id: event.id,
        type: 'checkout.completed',
        mode: session.mode === 'subscription' ? 'subscription' : 'payment',
        paid: session.payment_status === 'paid' || session.payment_status === 'no_payment_required',
        organizationId: session.client_reference_id ?? session.metadata?.['organizationId'] ?? null,
        planKey: session.metadata?.['planKey'] ?? null,
        customerId: idOf(session.customer),
        subscriptionId: idOf(session.subscription),
        // A subscription's money arrives with its invoice; a one-time purchase is collected here.
        collected: session.mode === 'payment' && session.payment_status === 'paid' ? collected(session.amount_total, session.currency, session.payment_intent, at(event.created)) : null,
        // A pact quote's checkout (T-177c) names the quote and the pact it buys.
        quoteId: session.metadata?.['quoteId'] ?? null,
        dealId: session.metadata?.['dealId'] ?? null,
      };
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const invoice = event.data.object;
      return {
        id: event.id,
        type: event.type === 'invoice.paid' ? 'invoice.paid' : 'invoice.failed',
        customerId: idOf(invoice.customer),
        subscriptionId: idOf(invoice.parent?.subscription_details?.subscription),
        collected: event.type === 'invoice.paid' ? collected(invoice.amount_paid, invoice.currency, invoice.payments?.data?.[0]?.payment?.payment_intent, at(invoice.status_transitions?.paid_at) ?? at(event.created)) : null,
      };
    }
    case 'charge.refunded': {
      const charge = event.data.object;
      const currency = charge.currency.toUpperCase();
      return { id: event.id, type: 'charge.refunded', customerId: idOf(charge.customer), paymentIntentId: idOf(charge.payment_intent), refunded: fromMinorUnits(charge.amount_refunded, currency), currency, fullyRefunded: charge.refunded === true, at: at(event.created) ?? new Date() };
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return { id: event.id, type: 'subscription.changed', subscription: snapshotOf(event.data.object) };
    default:
      return { id: event.id, type: 'ignored', stripeType: event.type };
  }
}

/**
 * A decimal amount to Stripe's integer minor units at the currency's own minor unit (JPY none, so "12500"
 * is 12500), without floating point. Trailing zeros past the minor unit are accepted ("12500.000000");
 * any other digit there is refused, never rounded away.
 */
export function toMinorUnits(amount: string, currency: string): number {
  const digits = currencyMinorUnits(currency);
  const match = /^(\d{1,15})(?:\.(\d{1,12}))?$/.exec(amount);
  if (!match) throw new Error('Amount must be a non-negative decimal');
  const fraction = match[2] ?? '';
  if (/[1-9]/.test(fraction.slice(digits))) throw new Error(`${currency.toUpperCase()} has ${digits} minor digits; ${amount} has more`);
  const minor = BigInt(match[1] ?? '0') * 10n ** BigInt(digits) + BigInt(fraction.slice(0, digits).padEnd(digits, '0') || '0');
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Amount is too large');
  return Number(minor);
}

/** "12.50" → 1250 without floating point (two-decimal currencies, as Pactlab prices). */
export function minorUnits(amount: string): number {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(amount);
  if (!match) throw new Error('Amount must be a decimal with at most two places');
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
