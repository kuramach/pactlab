import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PactlabLockup } from '@pactlab/ui';
import type { Metadata } from 'next';
import { getI18n } from '../../../../lib/i18n/server';
import { confirmRequest } from './actions';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).m.publicListing.confirm.pageTitle, robots: { index: false, follow: false } };
}

/**
 * Confirm a request for access. A button, not an automatic confirmation on load, so mail
 * scanners that open links cannot confirm on someone's behalf.
 */
export default async function ConfirmRequestPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ result?: string }> }) {
  const { token } = await params;
  const { result } = await searchParams;
  const c = (await getI18n()).m.publicListing.confirm;
  return (
    <main className="flex min-h-screen flex-col items-center gap-6 bg-muted/40 px-4 py-12">
      <PactlabLockup withTagline={false} />
      <Card className="w-full max-w-md">
        {result === 'ok' ? (
          <CardHeader>
            <CardTitle>{c.sentTitle}</CardTitle>
            <CardDescription>{c.sentDescription}</CardDescription>
          </CardHeader>
        ) : result === 'invalid' ? (
          <CardHeader>
            <CardTitle>{c.invalidTitle}</CardTitle>
            <CardDescription>{c.invalidDescription}</CardDescription>
          </CardHeader>
        ) : (
          <>
            <CardHeader>
              <CardTitle>{c.title}</CardTitle>
              <CardDescription>{c.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={confirmRequest.bind(null, token)}>
                <Button type="submit">{c.submit}</Button>
              </form>
            </CardContent>
          </>
        )}
      </Card>
    </main>
  );
}
