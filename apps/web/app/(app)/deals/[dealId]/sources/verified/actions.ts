'use server';

import type { BankLinkStart, QuickBooksConsentStart } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend, type SendResult } from '../../../_lib/api';

/**
 * Verified sources (T-200b): every action is the API's to authorize and audit; the page only relays.
 * The seller's sign-in at Intuit leaves the app for Intuit's own page and comes back to the registered callback.
 */
const uuid = z.uuid();
const base = (dealId: string) => `/deals/${dealId}/sources/verified`;
const path = (dealId: string) => `/v1/deals/${encodeURIComponent(dealId)}/verified-sources`;

function outcomeOf(result: SendResult<unknown>, ok: string): string {
  if (result.kind === 'ok') return ok;
  if (result.kind === 'invalid' || result.kind === 'unavailable') {
    if (result.code === 'LIVE_CONSENT_NOT_CONFIGURED') return 'notConfigured';
    if (result.code === 'QUICKBOOKS_UNAVAILABLE') return 'unavailable';
    if (result.code === 'BID_REQUIRED') return 'bidRequired';
    if (result.code === 'BANK_ACCOUNT_CAP') return 'bankCap';
    if (result.code === 'PLAID_UNAVAILABLE') return 'plaidUnavailable';
    if (result.code === 'BANK_LINK_NOT_CONFIGURED') return 'bankNotConfigured';
    if (result.code === 'NO_BANK_FEED') return 'noBankFeed';
  }
  return 'error';
}

function guard(dealId: string, ...ids: (string | undefined)[]): void {
  if (!uuid.safeParse(dealId).success || ids.some((id) => id !== undefined && !uuid.safeParse(id).success)) redirect('/deals');
}

export async function startQuickBooks(dealId: string): Promise<void> {
  guard(dealId);
  const result = await apiSend<QuickBooksConsentStart>('POST', `${path(dealId)}/quickbooks/start`, { via: 'PACT' });
  if (result.kind === 'ok') redirect(result.data.authorizeUrl);
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'error')}`);
}

export async function connectSynthetic(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const company = z.enum(['northwind-clean', 'northwind-cooked']).safeParse(formData.get('company'));
  if (!company.success) redirect(base(dealId));
  const result = await apiSend<{ id: string }>('POST', `${path(dealId)}/quickbooks`, { company: company.data, via: 'PACT' });
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-connected')}${result.kind === 'ok' ? `&source=${result.data.id}` : ''}`);
}

export async function pullSource(dealId: string, connectionId: string): Promise<void> {
  guard(dealId, connectionId);
  const result = await apiSend('POST', `${path(dealId)}/${connectionId}/pull`, {});
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-pulled')}&source=${connectionId}`);
}

export async function revokeSource(dealId: string, connectionId: string): Promise<void> {
  guard(dealId, connectionId);
  const result = await apiSend('POST', `${path(dealId)}/${connectionId}/revoke`, {});
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-revoked')}&source=${connectionId}`);
}

export async function recordNda(dealId: string, connectionId: string, formData: FormData): Promise<void> {
  guard(dealId, connectionId);
  const signedOn = z.iso.date().safeParse(formData.get('signedOn'));
  if (!signedOn.success) redirect(`${base(dealId)}?outcome=error&source=${connectionId}`);
  const result = await apiSend('POST', `${path(dealId)}/nda`, { signedOn: signedOn.data });
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-ndaRecorded')}&source=${connectionId}`);
}

/** Release names to the pact's buyer, or to one bid on a sale; all of them, or one customer. */
export async function releaseNames(dealId: string, connectionId: string, formData: FormData): Promise<void> {
  guard(dealId, connectionId);
  const bid = formData.get('bidId');
  const customer = formData.get('customerKey');
  const bidId = typeof bid === 'string' && uuid.safeParse(bid).success ? bid : undefined;
  const key = typeof customer === 'string' && /^[0-9a-f]{24}$/.test(customer) ? customer : undefined;
  const body = key ? { scope: 'RECORDS', customerKeys: [key], ...(bidId ? { bidId } : {}) } : { scope: 'ALL', ...(bidId ? { bidId } : {}) };
  const result = await apiSend('POST', `${path(dealId)}/${connectionId}/releases`, body);
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-released')}&source=${connectionId}${bidId ? `&bid=${bidId}` : ''}`);
}

export async function withdrawRelease(dealId: string, connectionId: string, releaseId: string): Promise<void> {
  guard(dealId, connectionId, releaseId);
  const result = await apiSend('POST', `${path(dealId)}/${connectionId}/releases`, { scope: 'WITHDRAW', withdraws: releaseId });
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-withdrawn')}&source=${connectionId}`);
}

export async function connectSyntheticBank(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const bank = z.enum(['northwind-clean', 'northwind-cooked']).safeParse(formData.get('bank'));
  if (!bank.success) redirect(base(dealId));
  const result = await apiSend<{ id: string }>('POST', `${path(dealId)}/bank`, { bank: bank.data, via: 'PACT' });
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-bankConnected')}${result.kind === 'ok' ? `&source=${result.data.id}` : ''}`);
}

/** Plaid's Link token for the seller's browser; a refusal (the cap, Plaid down) goes back to the page with its outcome. */
export async function startBankLink(dealId: string): Promise<BankLinkStart> {
  guard(dealId);
  const result = await apiSend<BankLinkStart>('POST', `${path(dealId)}/bank/start`, { via: 'PACT' });
  if (result.kind === 'ok') return result.data;
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'error')}`);
}

export async function completeBankLink(dealId: string, publicToken: string): Promise<void> {
  guard(dealId);
  if (typeof publicToken !== 'string' || !/^public-[a-z]+-[0-9A-Za-z-]{8,200}$/.test(publicToken)) redirect(`${base(dealId)}?outcome=error`);
  const result = await apiSend<{ id: string }>('POST', `${path(dealId)}/bank/complete`, { publicToken, via: 'PACT' });
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-bankConnected')}${result.kind === 'ok' ? `&source=${result.data.id}` : ''}`);
}

/** The buyer side compares the bank with the ledger and with Stripe. */
export async function compareWithBank(dealId: string): Promise<void> {
  guard(dealId);
  const result = await apiSend('POST', `${path(dealId)}/triangulate`, {});
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-compared')}#staged`);
}
