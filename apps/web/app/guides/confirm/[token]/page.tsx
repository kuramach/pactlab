import { Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, PactlabLockup } from '@pactlab/ui';
import type { Metadata } from 'next';
import { getI18n } from '../../../../lib/i18n/server';
import { confirmGuide } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Download your guide — Pactlab', robots: { index: false, follow: false } };

const SITE = /^https:\/\/([a-z0-9-]+\.)*pactlab\.ai$|^http:\/\/localhost:\d{2,5}$/;
const FILE = /^\/downloads\/[a-z-]+\.pdf$/;

/**
 * The emailed guide link (T-088). A button, not a confirmation on load, so mail scanners that open links
 * cannot confirm on someone's behalf. Confirmed: the download and the one next step, "Run a pact".
 */
export default async function ConfirmGuidePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ result?: string; file?: string; site?: string }> }) {
  const { token } = await params;
  const { result, file, site } = await searchParams;
  const words = (await getI18n()).m.marketing.confirm;
  const ready = result === 'ok' && file && FILE.test(file) && site && SITE.test(site);
  return (
    <main className="flex min-h-screen flex-col items-center gap-6 bg-muted/40 px-4 py-12">
      <PactlabLockup withTagline={false} />
      <Card className="w-full max-w-md">
        {ready ? (
          <>
            <CardHeader>
              <CardTitle>{words.readyTitle}</CardTitle>
              <CardDescription>{words.readyBody}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <a href={new URL(file, site).toString()} download className={buttonVariants()}>
                {words.download}
              </a>
              <a href={new URL('/try/', site).toString()} className={buttonVariants({ variant: 'outline' })}>
                {words.runAPact}
              </a>
            </CardContent>
          </>
        ) : result === 'invalid' || result === 'ok' ? (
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
              <form action={confirmGuide.bind(null, token)}>
                <Button type="submit">{words.submit}</Button>
              </form>
            </CardContent>
          </>
        )}
      </Card>
    </main>
  );
}
