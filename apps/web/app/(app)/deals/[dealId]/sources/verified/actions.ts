'use server';

import type { BankLinkStart, CrmConsentStart, NetSuiteConsentStart, QuickBooksConsentStart, XeroConsentStart } from '@pactlab/contracts';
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
    if (result.code === 'NETSUITE_UNAVAILABLE') return 'netSuiteUnavailable';
    if (result.code === 'XERO_UNAVAILABLE') return 'xeroUnavailable';
    if (result.code === 'HUBSPOT_UNAVAILABLE' || result.code === 'SALESFORCE_UNAVAILABLE' || result.code === 'CRM_UNAVAILABLE') return 'crmUnavailable';
    if (result.code === 'BID_REQUIRED') return 'bidRequired';
    if (result.code === 'BANK_ACCOUNT_CAP') return 'bankCap';
    if (result.code === 'PLAID_UNAVAILABLE') return 'plaidUnavailable';
    if (result.code === 'BANK_LINK_NOT_CONFIGURED') return 'bankNotConfigured';
    if (result.code === 'NO_BANK_FEED') return 'noBankFeed';
    if (result.code === 'CONSENT_REQUIRED') return 'consentRequired';
    if (result.code === 'EMAIL_NOT_CONFIGURED') return 'emailNotConfigured';
    if (result.code === 'SELLER_LED_NOT_YET') return 'sellerLedNotYet';
    if (result.code === 'BUILDIUM_KEY_REFUSED') return 'buildiumKeyRefused';
    if (result.code === 'BUILDIUM_KEY_FORBIDDEN') return 'buildiumKeyForbidden';
    if (result.code === 'BUILDIUM_UNAVAILABLE') return 'buildiumUnavailable';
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

/** The seller's sign-in at NetSuite (T-200k): NetSuite's own page, back to the registered callback. */
export async function startNetSuite(dealId: string): Promise<void> {
  guard(dealId);
  const result = await apiSend<NetSuiteConsentStart>('POST', `${path(dealId)}/netsuite/start`, { via: 'PACT' });
  if (result.kind === 'ok') redirect(result.data.authorizeUrl);
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'error')}`);
}

/** The seller's sign-in at Xero (T-200j): Xero's own page, back to the registered callback. */
export async function startXero(dealId: string): Promise<void> {
  guard(dealId);
  const result = await apiSend<XeroConsentStart>('POST', `${path(dealId)}/xero/start`, { via: 'PACT' });
  if (result.kind === 'ok') redirect(result.data.authorizeUrl);
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'error')}`);
}

/** The seller's sign-in at HubSpot or Salesforce (T-200l): the provider's own page, back to its registered callback. */
export async function startCrm(dealId: string, provider: 'hubspot' | 'salesforce'): Promise<void> {
  guard(dealId);
  if (provider !== 'hubspot' && provider !== 'salesforce') redirect(base(dealId));
  const result = await apiSend<CrmConsentStart>('POST', `${path(dealId)}/${provider}/start`, { via: 'PACT' });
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

/**
 * A seller's own Buildium account (T-201b): the read-only API key goes straight to the API, which checks it at
 * once and keeps it only in the credential store. It is never echoed back, logged or put in the redirect.
 */
export async function connectBuildium(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const key = z.object({ clientId: z.string().trim().min(1).max(200), clientSecret: z.string().trim().min(1).max(200) }).safeParse({ clientId: formData.get('clientId'), clientSecret: formData.get('clientSecret') });
  if (!key.success) redirect(`${base(dealId)}?outcome=buildiumKeyRefused`);
  const result = await apiSend<{ id: string; checked?: { properties: number | null } }>('POST', `${path(dealId)}/buildium`, { mode: 'LIVE', ...key.data, via: 'PACT' });
  if (result.kind === 'ok') {
    const properties = result.data.checked?.properties;
    redirect(`${base(dealId)}?outcome=ok-buildium&source=${result.data.id}${typeof properties === 'number' ? `&properties=${properties}` : ''}`);
  }
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'error')}`);
}

export async function connectSyntheticBuildium(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const account = z.enum(['briarwood-clean', 'briarwood-planted']).safeParse(formData.get('account'));
  if (!account.success) redirect(base(dealId));
  const result = await apiSend<{ id: string }>('POST', `${path(dealId)}/buildium`, { mode: 'FIXTURE', account: account.data, via: 'PACT' });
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

/**
 * Release names to the pact's buyer, or to one bid on a sale; all of them, or one customer. On a buyer-led
 * pact the seller may release to the clean team only (T-200h).
 */
export async function releaseNames(dealId: string, connectionId: string, formData: FormData): Promise<void> {
  guard(dealId, connectionId);
  const bid = formData.get('bidId');
  const customer = formData.get('customerKey');
  const bidId = typeof bid === 'string' && uuid.safeParse(bid).success ? bid : undefined;
  const key = typeof customer === 'string' && /^[0-9a-f]{24}$/.test(customer) ? customer : undefined;
  const audience = formData.get('audience') === 'CLEAN_TEAM' ? 'CLEAN_TEAM' : 'BUYER';
  const body = key ? { scope: 'RECORDS', customerKeys: [key], audience, ...(bidId ? { bidId } : {}) } : { scope: 'ALL', audience, ...(bidId ? { bidId } : {}) };
  const result = await apiSend('POST', `${path(dealId)}/${connectionId}/releases`, body);
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, audience === 'CLEAN_TEAM' ? 'ok-cleanReleased' : 'ok-released')}&source=${connectionId}${bidId ? `&bid=${bidId}` : ''}`);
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

// ---------------------------------------------------------------- the clean team (T-200h)

const cleanTeam = (dealId: string) => `/v1/deals/${encodeURIComponent(dealId)}/clean-team`;

export async function nameCleanTeamMember(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const userId = uuid.safeParse(formData.get('userId'));
  if (!userId.success) redirect(`${base(dealId)}?outcome=error#clean-team`);
  const result = await apiSend('POST', cleanTeam(dealId), { userId: userId.data });
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-named')}#clean-team`);
}

export async function approveCleanTeamMember(dealId: string, memberId: string): Promise<void> {
  guard(dealId, memberId);
  const result = await apiSend('POST', `${cleanTeam(dealId)}/${memberId}/approve`, {});
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-approved')}#clean-team`);
}

export async function endCleanTeamMember(dealId: string, memberId: string): Promise<void> {
  guard(dealId, memberId);
  const result = await apiSend('POST', `${cleanTeam(dealId)}/${memberId}/end`, {});
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-ended')}#clean-team`);
}

// ---------------------------------------------------------------- independent confirmations (T-200h)

const confirmations = (dealId: string) => `/v1/deals/${encodeURIComponent(dealId)}/third-party-confirmations`;
const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

/** The buyer's request; the API validates every field again and refuses the seller. */
export async function proposeConfirmation(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const kind = text(formData, 'kind') === 'CUSTOMER_REVENUE' ? 'CUSTOMER_REVENUE' : 'BANK_BALANCE';
  const common = {
    kind,
    counterpartyName: text(formData, 'counterpartyName'),
    counterpartyEmail: text(formData, 'counterpartyEmail'),
    contactSource: text(formData, 'contactSource'),
    currency: text(formData, 'currency').toUpperCase(),
    statedAmount: text(formData, 'statedAmount').replaceAll(',', ''),
  };
  const body = kind === 'BANK_BALANCE' ? { ...common, asOf: text(formData, 'asOf') } : { ...common, periodStart: text(formData, 'periodStart'), periodEnd: text(formData, 'periodEnd') };
  const result = await apiSend('POST', confirmations(dealId), body);
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-proposed')}#confirmations`);
}

export async function consentConfirmation(dealId: string, confirmationId: string, decision: 'CONSENT' | 'REFUSE'): Promise<void> {
  guard(dealId, confirmationId);
  const result = await apiSend('POST', `${confirmations(dealId)}/${confirmationId}/consent`, { decision: decision === 'REFUSE' ? 'REFUSE' : 'CONSENT' });
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, decision === 'REFUSE' ? 'ok-refused' : 'ok-consented')}#confirmations`);
}

export async function sendConfirmation(dealId: string, confirmationId: string): Promise<void> {
  guard(dealId, confirmationId);
  const result = await apiSend('POST', `${confirmations(dealId)}/${confirmationId}/send`, {});
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-sent')}#confirmations`);
}

export async function withdrawConfirmation(dealId: string, confirmationId: string): Promise<void> {
  guard(dealId, confirmationId);
  const result = await apiSend('POST', `${confirmations(dealId)}/${confirmationId}/withdraw`, {});
  redirect(`${base(dealId)}?outcome=${outcomeOf(result, 'ok-confirmationWithdrawn')}#confirmations`);
}
