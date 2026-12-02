import type { XeroConsentResult } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { apiSend } from '../../../../deals/_lib/api';
import { dealOfSigned } from '../signed';

// Per-user: completes the seller's Xero sign-in.
export const dynamic = 'force-dynamic';

/**
 * Xero sends the seller back here (T-200j, ADR 0078 §2) with a one-time code and the signed state. The API
 * checks the state is this person's and unexpired, exchanges the code and keeps the tokens in the credential
 * store. One organisation is connected at once; with several the seller picks one on the next page. This page
 * only relays.
 */
export default async function XeroCallbackPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const text = (name: string) => (typeof query[name] === 'string' ? query[name] : '');
  const code = text('code');
  const state = text('state');
  // Where to come back to: the pact the state names (not secret; the API verifies its signature, not this page).
  const back = dealOfSigned(state);
  const to = (outcome: string) => (back ? `/deals/${back}/sources/verified?outcome=${outcome}` : '/deals');
  if (!code || !state) redirect(to('xeroCancelled'));
  const result = await apiSend<XeroConsentResult>('POST', '/v1/verified-source-sign-ins/xero/callback', { code, state });
  if (result.kind === 'ok') {
    if (result.data.kind === 'CHOOSE') redirect(`/settings/verified-sources/xero/choose?choice=${encodeURIComponent(result.data.choice)}`);
    redirect(`/deals/${result.data.dealId}/sources/verified?outcome=ok-xeroConnected&source=${result.data.connectionId}`);
  }
  const refusal = result.kind === 'invalid' || result.kind === 'unavailable' ? result.code : undefined;
  redirect(to(refusal === 'CONSENT_EXPIRED' ? 'xeroExpired' : refusal === 'XERO_UNAVAILABLE' ? 'xeroUnavailable' : refusal === 'NO_XERO_ORGANISATION' ? 'noXeroOrganisation' : 'xeroFailed'));
}
