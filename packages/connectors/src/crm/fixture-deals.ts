import { quickBooksFixtureInvoices } from '../ledger/quickbooks.fixture';

/**
 * The synthetic pipelines both CRM fixtures replay (T-200g), each in its provider's own response shape.
 * They pair with the QuickBooks company `northwind-clean`: its customers, by name, with each customer's
 * first invoice. Every name ends "(synthetic)"; no real business is modelled.
 *
 * - **clean:** every customer was won shortly before its first invoice (0–20 days), for exactly what that
 *   invoice billed; a third of them expanded later (a second won deal, which has no first invoice to meet);
 *   prospects lost, and a few deals still open. Closed-won matches the ledger in every quarter.
 * - **cooked:** the same pipeline, but every third customer's first deal is booked 40% above what was
 *   invoiced, and twelve "Prospect" customers were won through 2024 and 2025 with no invoice ever sent.
 *   Their deals were created and their close dates set in one fortnight of September 2026, which the HubSpot
 *   history shows. The history also shows the edits (T-200l): each inflated deal was won at what was invoiced
 *   and raised 45 days later, and each Prospect's close date was first set to the day it was entered, then
 *   moved back to 2024–2025 two hours later.
 */
export type CrmFixtureVariant = 'clean' | 'cooked';
export const CRM_FIXTURE_LEDGER = 'northwind-clean' as const;

export interface FixtureDeal {
  readonly id: number;
  readonly customer: string;
  readonly customerIndex: number;
  readonly closeDate: string;
  /** Integer cents, so the fixture never builds money in floating point. */
  readonly cents: number;
  readonly stage: 'won' | 'lost' | 'open';
  readonly createdAt: Date;
  readonly updatedAt: Date;
  /** When the amount, close date and stage were set, for HubSpot's history. */
  readonly setAt: Date;
  /** An edit after `setAt` (cooked only): what the amount or close date was before, and when it changed to today's value. */
  readonly edited?: { readonly cents?: number; readonly closeDate?: string; readonly at: Date };
}

function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const day = (at: Date) => at.toISOString().slice(0, 10);
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000);
export const centsText = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;

/** Each ledger customer's first invoice date and what was invoiced on it, in cents. */
function firstInvoices(): { customer: string; date: string; cents: number }[] {
  const first = new Map<string, { date: string; cents: number }>();
  for (const invoice of quickBooksFixtureInvoices(CRM_FIXTURE_LEDGER)) {
    const cents = Math.round(invoice.amount * 100);
    const seen = first.get(invoice.customer);
    if (!seen || invoice.txnDate < seen.date) first.set(invoice.customer, { date: invoice.txnDate, cents });
    else if (invoice.txnDate === seen.date) first.set(invoice.customer, { date: seen.date, cents: seen.cents + cents });
  }
  return [...first].map(([customer, f]) => ({ customer, ...f })).sort((a, b) => (a.customer < b.customer ? -1 : 1));
}

const cache = new Map<CrmFixtureVariant, FixtureDeal[]>();

export function fixtureDeals(variant: CrmFixtureVariant): readonly FixtureDeal[] {
  const cached = cache.get(variant);
  if (cached) return cached;
  const rand = prng(variant === 'clean' ? 4242 : 9191);
  const deals: FixtureDeal[] = [];
  let id = 1;
  const push = (row: Omit<FixtureDeal, 'id'>) => deals.push({ ...row, id: id++ });
  for (const [index, first] of firstInvoices().entries()) {
    const close = addDays(first.date, -Math.floor(rand() * 21));
    const created = new Date(close.getTime() - (20 + Math.floor(rand() * 60)) * 86_400_000);
    const inflated = variant === 'cooked' && index % 3 === 0;
    const raised = inflated ? { cents: first.cents, at: new Date(close.getTime() + 45 * 86_400_000) } : null;
    push({ customer: first.customer, customerIndex: index, closeDate: day(close), cents: inflated ? Math.round(first.cents * 1.4) : first.cents, stage: 'won', createdAt: created, updatedAt: raised?.at ?? close, setAt: close, ...(raised ? { edited: raised } : {}) });
    if (index % 3 === 1) {
      // An expansion a year on: won, but not the customer's first deal.
      const later = addDays(first.date, 380 + Math.floor(rand() * 60));
      push({ customer: first.customer, customerIndex: index, closeDate: day(later), cents: 50_000 + Math.floor(rand() * 400_000), stage: 'won', createdAt: addDays(day(later), -30), updatedAt: later, setAt: later });
    }
  }
  for (let n = 0; n < 15; n += 1) {
    const close = new Date(Date.UTC(2024, 0, 15) + Math.floor(rand() * 900) * 86_400_000);
    push({ customer: `Lost Prospect ${String(n + 1).padStart(2, '0')} (synthetic)`, customerIndex: 100 + n, closeDate: day(close), cents: 100_000 + Math.floor(rand() * 900_000), stage: 'lost', createdAt: addDays(day(close), -45), updatedAt: close, setAt: close });
  }
  for (let n = 0; n < 5; n += 1) {
    const close = new Date(Date.UTC(2026, 11, 10 + n));
    push({ customer: `Open Prospect ${String(n + 1).padStart(2, '0')} (synthetic)`, customerIndex: 200 + n, closeDate: day(close), cents: 250_000 + n * 10_000, stage: 'open', createdAt: new Date(Date.UTC(2026, 9, 1 + n)), updatedAt: new Date(Date.UTC(2026, 10, 1 + n)), setAt: new Date(Date.UTC(2026, 9, 1 + n)) });
  }
  if (variant === 'cooked')
    for (let n = 0; n < 12; n += 1) {
      // Won across 2024-Q2 to 2025-Q4 on paper; created in September 2026; never invoiced.
      const close = new Date(Date.UTC(2024, 3 + Math.floor((n * 21) / 12), 10 + n));
      const entered = new Date(Date.UTC(2026, 8, 16 + Math.floor(n / 2), 10 + n));
      const backdated = new Date(entered.getTime() + 2 * 3_600_000);
      push({ customer: `Prospect ${String(n + 1).padStart(2, '0')} (synthetic)`, customerIndex: 300 + n, closeDate: day(close), cents: 2_400_000, stage: 'won', createdAt: entered, updatedAt: backdated, setAt: entered, edited: { closeDate: day(entered), at: backdated } });
    }
  cache.set(variant, deals);
  return deals;
}
