import { Button, Card, CardContent, PageHeader } from '@pactlab/ui';
import { getI18n } from '../../../../lib/i18n/server';
import { claimPortal } from '../actions';

export const dynamic = 'force-dynamic';

/** The approval email's link (T-093): the signed-in person whose address applied claims the portal once. */
export default async function ClaimPortal({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const t = await getI18n();
  const words = t.m.reseller.claim;
  const token = typeof search['token'] === 'string' ? search['token'] : '';
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title={words.title} description={words.body} />
      <Card>
        <CardContent className="flex flex-col gap-3 pt-6 text-sm">
          {search['failed'] ? <p role="alert">{words.failed}</p> : null}
          {token ? (
            <form action={claimPortal}>
              <input type="hidden" name="token" value={token} />
              <Button type="submit">{words.open}</Button>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
