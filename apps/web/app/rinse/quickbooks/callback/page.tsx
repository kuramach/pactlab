import type { RinseQuickBooksConsentResult } from '@pactlab/contracts';
import { Card, CardDescription, CardHeader, PactlabLockup } from '@pactlab/ui';
import type { Metadata } from 'next';
import { publicEnv } from '../../../../lib/env';
import { getI18n } from '../../../../lib/i18n/server';

// Per-request: finishes one QuickBooks sign-in started in Pactlab Rinse.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Pactlab', robots: { index: false, follow: false } };

type Outcome = 'connected' | 'already' | 'cancelled' | 'expired' | 'failed';

/**
 * Intuit sends the preparer's system browser back here (T-200i, ADR 0078 §2) with a one-time code, the signed
 * state and the company's realm id. The preparer holds no Pactlab session in this browser, so this page is
 * signed out: it only relays to the API, where the signed state is the authentication. It shows nothing of the pact.
 */
async function finish(query: Record<string, string | string[] | undefined>): Promise<Outcome> {
  const text = (name: string) => (typeof query[name] === 'string' ? query[name] : '');
  const code = text('code');
  const state = text('state');
  const realmId = text('realmId');
  if (!code || !state || !/^\d{1,30}$/.test(realmId)) return 'cancelled';
  try {
    const response = await fetch(new URL('/v1/rinse/verified-sources/quickbooks/callback', publicEnv().NEXT_PUBLIC_API_ORIGIN), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, state, realmId }),
      cache: 'no-store',
    });
    if (response.ok) return ((await response.json()) as RinseQuickBooksConsentResult).outcome === 'ALREADY_CONNECTED' ? 'already' : 'connected';
    const problem = (await response.json().catch(() => ({}))) as { code?: string };
    return problem.code === 'CONSENT_EXPIRED' ? 'expired' : 'failed';
  } catch {
    return 'failed';
  }
}

export default async function RinseQuickBooksCallbackPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const outcome = await finish(await searchParams);
  const t = await getI18n();
  return (
    <main lang={t.locale} className="flex min-h-screen flex-col items-center gap-6 bg-muted/40 px-4 py-12">
      <PactlabLockup withTagline={false} />
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardDescription role="status">{t.m.verifiedSources.rinseCallback[outcome]}</CardDescription>
        </CardHeader>
      </Card>
    </main>
  );
}
