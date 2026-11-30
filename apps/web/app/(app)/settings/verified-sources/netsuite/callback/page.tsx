import type { NetSuiteConsentResult } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { apiSend } from '../../../../deals/_lib/api';

// Per-user: completes the seller's NetSuite sign-in.
export const dynamic = 'force-dynamic';

/**
 * NetSuite sends the seller back here (T-200k, ADR 0078 §2) with a one-time code, the signed state and
 * `company`, the account id. The API checks the state is this person's and unexpired, exchanges the code
 * with its PKCE verifier and keeps the tokens in the credential store; this page only relays and returns
 * to the pact.
 */
export default async function NetSuiteCallbackPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const text = (name: string) => (typeof query[name] === 'string' ? query[name] : '');
  const code = text('code');
  const state = text('state');
  const company = text('company');
  // Where to come back to: the pact the state names (not secret; the API verifies its signature, not this page).
  const back = dealOf(state);
  const to = (outcome: string) => (back ? `/deals/${back}/sources/verified?outcome=${outcome}` : '/deals');
  if (!code || !state || !/^\d{1,12}(_(SB\d{1,3}|RP))?$/i.test(company)) redirect(to('netSuiteCancelled'));
  const result = await apiSend<NetSuiteConsentResult>('POST', '/v1/verified-source-sign-ins/netsuite/callback', { code, state, company });
  if (result.kind === 'ok') redirect(`/deals/${result.data.dealId}/sources/verified?outcome=ok-connected&source=${result.data.connectionId}`);
  redirect(to(result.kind === 'invalid' && result.code === 'CONSENT_EXPIRED' ? 'netSuiteExpired' : 'netSuiteFailed'));
}

function dealOf(state: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(state.split('.')[0] ?? '', 'base64url').toString('utf8')) as { d?: unknown };
    return typeof payload.d === 'string' && /^[0-9a-f-]{36}$/i.test(payload.d) ? payload.d : null;
  } catch {
    return null;
  }
}
