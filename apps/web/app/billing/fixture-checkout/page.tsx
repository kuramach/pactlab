import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AuthFrame } from '../../_components/auth-frame';
import { publicEnv } from '../../../lib/env';
import { getI18n } from '../../../lib/i18n/server';
import { payFixture } from './actions';

export const dynamic = 'force-dynamic';

/**
 * The stand-in for Stripe Checkout where no Stripe keys are set (T-087): local runs and tests.
 * Never in production. Paying sends the same signed events Stripe would, through the real webhook path.
 */
export default async function FixtureCheckoutPage({ searchParams }: { searchParams: Promise<{ session?: string }> }) {
  if (publicEnv().NEXT_PUBLIC_APP_ENV === 'production') notFound();
  const { session } = await searchParams;
  const c = (await getI18n()).m.auth.checkout;
  if (!session || !/^cs_fixture_[a-f0-9]{18}$/.test(session)) notFound();
  return (
    <AuthFrame>
      <Card className="w-full shadow-xl shadow-navy/10">
        <CardHeader>
          <CardTitle>{c.title}</CardTitle>
          <CardDescription>{c.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <form action={payFixture.bind(null, session)}>
            <Button type="submit">{c.pay}</Button>
          </form>
          <Link href="/settings#billing" className="rounded-md border border-border px-4 py-2 text-sm">
            {c.cancel}
          </Link>
        </CardContent>
      </Card>
    </AuthFrame>
  );
}
