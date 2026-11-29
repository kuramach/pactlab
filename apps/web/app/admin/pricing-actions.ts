'use server';

import { createPricingPromoSchema, PRICING_MARKETS, pricingMarketCurrency, updatePricingPromoSchema } from '@pactlab/contracts';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiPost, apiSend, type SendResult } from '../(app)/deals/_lib/api';
import { draftFromForm, effectiveFromInput } from './pricing-form';

/** Console → Pricing (T-177b). A market is a country (T-195); its book prices in the market's currency. The API checks the operator again on every call, and audits every write. */
const uuid = z.uuid();
const isMarket = (market: string) => (PRICING_MARKETS as readonly string[]).includes(market);

const back = (view: 'books' | 'promos', outcome: string, extra: Record<string, string> = {}): never => {
  const query = new URLSearchParams({ tab: 'pricing', view, ...extra, outcome });
  redirect(`/admin?${query.toString()}`);
};
const toBooks = (market: string, outcome: string, extra: Record<string, string> = {}): never => back('books', outcome, { market, ...extra });
/** A refusal the API named (`DRAFT_EXISTS` → `pricing-draft-exists`), else the result's kind. */
const outcomeOf = (result: SendResult<unknown>) => (result.kind === 'invalid' && result.code ? `pricing-${result.code.toLowerCase().replaceAll('_', '-')}` : result.kind);

/** A draft that starts as a copy of a version of the same market. */
export async function startDraft(market: string, fromVersionId: string): Promise<void> {
  if (!isMarket(market) || !uuid.safeParse(fromVersionId).success) return toBooks('US', 'invalid');
  const result = await apiPost('/v1/admin/pricing/books/drafts', { fromVersionId });
  revalidatePath('/admin');
  toBooks(market, result.kind === 'ok' ? 'ok-pricing-drafted' : outcomeOf(result));
}

/** A first draft for a market with no book: another market's version converted at a stated rate, rounded in this currency. */
export async function suggestDraft(market: string, formData: FormData): Promise<void> {
  const fromVersionId = String(formData.get('fromVersionId') ?? '');
  if (!isMarket(market) || !uuid.safeParse(fromVersionId).success) return toBooks(isMarket(market) ? market : 'US', 'invalid');
  const suggest = {
    fromVersionId,
    market,
    currency: pricingMarketCurrency(market),
    rate: String(formData.get('rate') ?? '').trim(),
    rateDate: String(formData.get('rateDate') ?? '').trim(),
    rounding: String(formData.get('rounding') ?? '').trim(),
  };
  const result = await apiPost('/v1/admin/pricing/books/drafts', { suggest });
  revalidatePath('/admin');
  toBooks(market, result.kind === 'ok' ? 'ok-pricing-drafted' : outcomeOf(result));
}

/** Save the draft; "Save and preview" then shows the sample sizes against the draft and the live version. */
export async function saveDraft(market: string, draftId: string, formData: FormData): Promise<void> {
  if (!isMarket(market) || !uuid.safeParse(draftId).success) return toBooks('US', 'invalid');
  const preview = formData.get('intent') === 'preview';
  const read = draftFromForm(formData, market, pricingMarketCurrency(market) ?? '');
  if (!read.ok) return toBooks(market, 'pricing-check', { field: read.field });
  const result = await apiSend('PUT', `/v1/admin/pricing/books/drafts/${draftId}`, { book: read.book });
  revalidatePath('/admin');
  if (result.kind !== 'ok') return toBooks(market, outcomeOf(result));
  toBooks(market, preview ? 'ok-pricing-previewed' : 'ok-pricing-saved', preview ? { preview: '1' } : {});
}

export async function discardDraft(market: string, draftId: string): Promise<void> {
  if (!isMarket(market) || !uuid.safeParse(draftId).success) return toBooks('US', 'invalid');
  const result = await apiSend('DELETE', `/v1/admin/pricing/books/drafts/${draftId}`, {});
  revalidatePath('/admin');
  toBooks(market, result.kind === 'ok' ? 'ok-pricing-discarded' : outcomeOf(result));
}

/** Publish: the version is frozen and prices fresh quotes from its effective time; a quote already made keeps its price. */
export async function publishDraft(market: string, draftId: string, formData: FormData): Promise<void> {
  if (!isMarket(market) || !uuid.safeParse(draftId).success) return toBooks('US', 'invalid');
  const effective = effectiveFromInput(String(formData.get('effectiveFrom') ?? ''));
  if (!effective.ok) return toBooks(market, 'pricing-check', { field: 'effectiveFrom' });
  const result = await apiPost(`/v1/admin/pricing/books/drafts/${draftId}/publish`, { effectiveFrom: effective.at });
  revalidatePath('/admin');
  toBooks(market, result.kind === 'ok' ? 'ok-pricing-published' : outcomeOf(result));
}

const optional = (formData: FormData, name: string) => {
  const value = String(formData.get(name) ?? '').trim();
  return value === '' ? null : value;
};
/** A date (UTC midnight) from the form, or null. */
const day = (formData: FormData, name: string) => {
  const value = optional(formData, name);
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value;
};

export async function createPricingPromo(formData: FormData): Promise<void> {
  const effect = String(formData.get('effect') ?? '');
  const value = optional(formData, 'value');
  const currency = optional(formData, 'currency');
  const money = effect === 'AMOUNT_OFF' || effect === 'PILOT_FLAT';
  const maxRedemptions = optional(formData, 'maxRedemptions');
  const parsed = createPricingPromoSchema.safeParse({
    code: String(formData.get('code') ?? ''),
    description: String(formData.get('description') ?? ''),
    effect,
    percent: effect === 'PERCENT_TOTAL' || effect === 'PERCENT_FIXED' ? value : null,
    amount: effect === 'AMOUNT_OFF' ? value : null,
    pilotFlat: effect === 'PILOT_FLAT' ? value : null,
    currency: money ? currency : null,
    // An amount is in one currency, so its code is valid only in that market.
    markets: money && currency ? [currency] : formData.getAll('markets').map(String),
    stackable: formData.get('stackable') === 'on',
    scope: String(formData.get('scope') ?? 'ANY') === 'PILOT_ONLY' ? 'PILOT_ONLY' : 'ANY',
    validFrom: day(formData, 'validFrom'),
    validUntil: day(formData, 'validUntil'),
    maxRedemptions: maxRedemptions === null ? null : Number(maxRedemptions),
    maxPerOrganization: Number(optional(formData, 'maxPerOrganization') ?? 1),
  });
  if (!parsed.success) return back('promos', 'pricing-check', { field: `promo.${String(parsed.error.issues[0]?.path[0] ?? 'code')}` });
  const result = await apiPost('/v1/admin/pricing/promos', parsed.data);
  revalidatePath('/admin');
  back('promos', result.kind === 'ok' ? 'ok-pricing-promo' : outcomeOf(result));
}

/** Pause, resume or expire a pact promo code. Purchases already made keep their discount. */
export async function setPricingPromoStatus(promoId: string, status: 'ACTIVE' | 'PAUSED' | 'EXPIRED'): Promise<void> {
  const parsed = updatePricingPromoSchema.safeParse({ status });
  if (!uuid.safeParse(promoId).success || !parsed.success) return back('promos', 'invalid');
  const result = await apiSend('PATCH', `/v1/admin/pricing/promos/${promoId}`, parsed.data);
  revalidatePath('/admin');
  back('promos', result.kind === 'ok' ? `ok-pricing-promo-${status.toLowerCase()}` : outcomeOf(result));
}
