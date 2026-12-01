import type { CrmConsentResult } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { apiSend } from '../../../../deals/_lib/api';

// Per-user: completes the seller's Salesforce sign-in.
export const dynamic = 'force-dynamic';

/**
 * Salesforce sends the seller back here (T-200l, ADR 0078 §2) with a one-time code and the signed state (the PKCE verifier never leaves the API).
 * The API checks the state is this person's and unexpired, exchanges the code and keeps the tokens in the
 * credential store; this page only relays and returns to the pact.
 */
export default async function SalesforceCallbackPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const text = (name: string) => (typeof query[name] === 'string' ? query[name] : '');
  const code = text('code');
  const state = text('state');
  // Where to come back to: the pact the state names (not secret; the API verifies its signature, not this page).
  const back = dealOf(state);
  const to = (outcome: string) => (back ? `/deals/${back}/sources/verified?outcome=${outcome}` : '/deals');
  if (!code || !state) redirect(to('salesforceCancelled'));
  const result = await apiSend<CrmConsentResult>('POST', '/v1/verified-source-sign-ins/salesforce/callback', { code, state });
  if (result.kind === 'ok') redirect(`/deals/${result.data.dealId}/sources/verified?outcome=ok-connected&source=${result.data.connectionId}`);
  redirect(to(result.kind === 'invalid' && result.code === 'CONSENT_EXPIRED' ? 'salesforceExpired' : 'salesforceFailed'));
}

function dealOf(state: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(state.split('.')[0] ?? '', 'base64url').toString('utf8')) as { d?: unknown };
    return typeof payload.d === 'string' && /^[0-9a-f-]{36}$/i.test(payload.d) ? payload.d : null;
  } catch {
    return null;
  }
}
