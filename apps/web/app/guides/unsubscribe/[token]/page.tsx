import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PactlabLockup } from '@pactlab/ui';
import type { Metadata } from 'next';
import { getI18n } from '../../../../lib/i18n/server';
import { unsubscribeGuide } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Unsubscribe — Pactlab', robots: { index: false, follow: false } };

/**
 * Unsubscribe from the guide emails (T-088): one button, no sign-in, no questions. Mail apps that support
 * one-click unsubscribe (RFC 8058) do it without this page.
 */
export default async function UnsubscribePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ result?: string }> }) {
  const { token } = await params;
  const { result } = await searchParams;
  const words = (await getI18n()).m.marketing.unsubscribe;
  return (
    <main className="flex min-h-screen flex-col items-center gap-6 bg-muted/40 px-4 py-12">
      <PactlabLockup withTagline={false} />
      <Card className="w-full max-w-md">
        {result === 'ok' ? (
          <CardHeader>
            <CardTitle>{words.doneTitle}</CardTitle>
            <CardDescription>{words.doneBody}</CardDescription>
          </CardHeader>
        ) : result === 'invalid' ? (
          <CardHeader>
            <CardTitle>{words.invalidTitle}</CardTitle>
            <CardDescription>{words.invalidBody}</CardDescription>
          </CardHeader>
        ) : (
          <>
            <CardHeader>
              <CardTitle>{words.title}</CardTitle>
              <CardDescription>{words.body}</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={unsubscribeGuide.bind(null, token)}>
                <Button type="submit">{words.submit}</Button>
              </form>
            </CardContent>
          </>
        )}
      </Card>
    </main>
  );
}
