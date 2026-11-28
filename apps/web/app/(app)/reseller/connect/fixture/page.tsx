import { Button, Card, CardContent, PageHeader } from '@pactlab/ui';
import { getI18n } from '../../../../../lib/i18n/server';
import { finishFixtureOnboarding } from '../../actions';

export const dynamic = 'force-dynamic';

/** The fixture's stand-in for Stripe Connect onboarding (local runs and tests only; no bank details). */
export default async function FixtureOnboarding() {
  const t = await getI18n();
  const words = t.m.reseller;
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title={words.fixture.title} description={words.fixture.body} />
      <Card>
        <CardContent className="flex flex-col gap-3 pt-6 text-sm">
          <p>{words.payouts.fixture}</p>
          <form action={finishFixtureOnboarding}><Button type="submit">{words.payouts.finish}</Button></form>
        </CardContent>
      </Card>
    </div>
  );
}
