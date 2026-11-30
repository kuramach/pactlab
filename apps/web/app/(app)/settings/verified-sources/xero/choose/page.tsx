import type { XeroOrganisationChoice } from '@pactlab/contracts';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getI18n } from '../../../../../../lib/i18n/server';
import { apiGet } from '../../../../deals/_lib/api';
import { dealOfSigned } from '../signed';
import { cancelChoice, chooseOrganisation } from './actions';

// Per-user: the seller's pending Xero sign-in.
export const dynamic = 'force-dynamic';

/**
 * The organisations a Xero sign-in reaches, when it reaches several (T-200j, ADR 0078 §2): the seller picks
 * the one Pactlab reads, or cancels and the pending grant is destroyed. Which organisations, and whether the
 * choice is still this person's, is the API's to decide; this page shows what it returns.
 */
export default async function XeroChoosePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const choice = typeof query['choice'] === 'string' ? query['choice'] : '';
  const dealId = dealOfSigned(choice);
  if (!choice || !dealId) redirect('/deals');
  const listed = await apiGet<XeroOrganisationChoice>(`/v1/verified-source-sign-ins/xero/choices?choice=${encodeURIComponent(choice)}`);
  if (listed.kind !== 'ok') redirect(`/deals/${dealId}/sources/verified?outcome=xeroExpired`);
  const t = await getI18n();
  const c = t.m.verifiedSources.xeroChoice;
  const { organisations, notListed, expiresAt } = listed.data;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{c.title}</CardTitle>
          <CardDescription>{c.help}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p className="text-muted-foreground">{t.fill(c.expires, { time: t.dateTime(expiresAt) })}</p>
          <ul className="flex flex-col gap-2">
            {organisations.map((organisation) => (
              <li key={organisation.tenantId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
                <span className="font-medium">{organisation.name ?? t.fill(c.unnamed, { id: organisation.tenantId.slice(0, 8) })}</span>
                <form action={chooseOrganisation.bind(null, choice)}>
                  <input type="hidden" name="tenantId" value={organisation.tenantId} />
                  <Button type="submit" size="sm">{c.read}</Button>
                </form>
              </li>
            ))}
          </ul>
          {notListed > 0 ? <p className="text-muted-foreground">{t.fill(c.notListed, { count: t.number(notListed) })}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <form action={cancelChoice.bind(null, choice)}>
              <Button type="submit" variant="outline" size="sm">{c.cancel}</Button>
            </form>
            <Link href={`/deals/${dealId}/sources/verified`} className="text-sm font-medium text-indigo-ink hover:underline">
              {c.back}
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
