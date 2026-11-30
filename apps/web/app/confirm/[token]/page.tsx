import type { ConfirmationFormView } from '@pactlab/contracts';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PactlabLockup } from '@pactlab/ui';
import type { Metadata } from 'next';
import { publicEnv } from '../../../lib/env';
import { getI18n } from '../../../lib/i18n/server';
import { answerConfirmation } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Pactlab', robots: { index: false, follow: false } };

async function readForm(token: string): Promise<ConfirmationFormView | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const response = await fetch(new URL(`/v1/public/third-party-confirmations/${token}`, publicEnv().NEXT_PUBLIC_API_ORIGIN), { cache: 'no-store' });
  return response.ok ? ((await response.json()) as ConfirmationFormView) : null;
}

/**
 * An independent confirmation (T-200h, ADR 0078 §3e), answered signed out by a bank or customer. Every word of
 * the request comes from the API in the request's own language, so the counterparty reads one language; only the
 * not-found line is the app's own. The answer is a button press, never sent on load.
 */
export default async function ConfirmationPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ result?: string }> }) {
  const { token } = await params;
  const { result } = await searchParams;
  const form = await readForm(token);
  const t = await getI18n();
  if (!form) {
    return (
      <Frame lang={t.locale}>
        <CardHeader>
          <CardDescription>{t.m.verifiedSources.form.notFound}</CardDescription>
        </CardHeader>
      </Frame>
    );
  }
  const c = form.copy;
  const done = result === 'ok' || form.status === 'ANSWERED';
  return (
    <Frame lang={form.language}>
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.intro}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {done ? (
          <p className="font-medium">{c.thanks}</p>
        ) : form.status !== 'OPEN' || result === 'closed' ? (
          <p className="text-muted-foreground">{c.closed}</p>
        ) : (
          <form action={answerConfirmation.bind(null, token)} className="flex flex-col gap-3">
            <p className="font-medium">{c.question}</p>
            {(
              [
                ['AGREED', c.agree],
                ['DISAGREED', c.disagree],
                ['DECLINED', c.decline],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2">
                <input type="radio" name="answer" value={value} required />
                {label}
              </label>
            ))}
            <label className="flex flex-col gap-1 text-xs font-medium">
              {c.amountLabel}
              <input name="amount" inputMode="decimal" className="rounded-md border border-border px-2 py-1 text-sm" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              {c.noteLabel}
              <textarea name="note" maxLength={1000} rows={3} className="rounded-md border border-border px-2 py-1 text-sm" />
            </label>
            <p className="text-xs text-muted-foreground">{c.expiresOn}</p>
            <div>
              <Button type="submit">{c.submit}</Button>
            </div>
          </form>
        )}
      </CardContent>
    </Frame>
  );
}

function Frame({ lang, children }: { lang: string; children: React.ReactNode }) {
  return (
    <main lang={lang} className="flex min-h-screen flex-col items-center gap-6 bg-muted/40 px-4 py-12">
      <PactlabLockup withTagline={false} />
      <Card className="w-full max-w-md">{children}</Card>
    </main>
  );
}
