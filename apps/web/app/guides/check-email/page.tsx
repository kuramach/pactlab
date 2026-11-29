import { Card, CardDescription, CardHeader, CardTitle, PactlabLockup } from '@pactlab/ui';
import type { Metadata } from 'next';
import { getI18n } from '../../../lib/i18n/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Check your email — Pactlab', robots: { index: false, follow: false } };

const SITE = /^https:\/\/([a-z0-9-]+\.)*pactlab\.ai\/for\/[a-z-]+\/?$|^http:\/\/localhost:\d{2,5}\/for\/[a-z-]+\/?$/;

/** Where the website's guide form lands (T-088). The same answer whether or not the address was known. */
export default async function CheckEmailPage({ searchParams }: { searchParams: Promise<{ state?: string; back?: string }> }) {
  const { state, back } = await searchParams;
  const words = (await getI18n()).m.marketing.checkEmail;
  const copy = state === 'closed' || state === 'retry' || state === 'invalid' ? words[state] : words.sent;
  return (
    <main className="flex min-h-screen flex-col items-center gap-6 bg-muted/40 px-4 py-12">
      <PactlabLockup withTagline={false} />
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{copy.title}</CardTitle>
          <CardDescription>{copy.body}</CardDescription>
          {back && SITE.test(back) ? (
            <a href={back} className="pt-2 text-sm font-semibold text-indigo-ink underline-offset-4 hover:underline">
              {words.back}
            </a>
          ) : null}
        </CardHeader>
      </Card>
    </main>
  );
}
