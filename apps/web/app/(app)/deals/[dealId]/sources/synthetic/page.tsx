import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../../lib/i18n/server';
import { apiGet } from '../../../_lib/api';
import { isUuidParam } from '../../../_lib/filters';
import { OutcomeBanner } from '../../../_lib/outcome';
import { connectSyntheticAccount } from '../github/account-actions';
import { connectSynthetic } from './actions';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

interface SyntheticSources {
  allowed: boolean;
  repositories: string[];
  /** Synthetic GitHub accounts with many repositories (T-056). */
  organizations?: { owner: string; repositories: number }[];
  jiraSites: { site: string; projectKeys: string[] }[];
}

/** Attach synthetic repositories and Jira sites to a test deal (local and test environments only). */
export default async function SyntheticSourcesPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<{ outcome?: string }>;
}) {
  const { dealId } = await params;
  const t = await getI18n();
  const c = t.m.sources.synthetic;
  const r = t.m.sources.repositories;
  const { outcome } = await searchParams;
  if (!isUuidParam(dealId)) notFound();
  const result = await apiGet<SyntheticSources>('/v1/synthetic-sources');
  const options = result.kind === 'ok' ? result.data : null;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href={`/deals/${dealId}/sources`} className="text-sm text-muted-foreground hover:underline">
          {c.back}
        </Link>
        <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">{c.description}</p>
      </header>
      <OutcomeBanner outcome={outcome} messages={c.outcomes} />
      {!options?.allowed ? (
        <EmptyState title={c.notAvailable} description={c.notAvailableDescription} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{c.pickTitle}</CardTitle>
            <CardDescription>{c.pickDescription}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={connectSynthetic.bind(null, dealId)} className="flex flex-col gap-4 text-sm">
              <label className="flex flex-col gap-1 font-medium">
                {c.repository}
                <select name="repository" defaultValue="" className={inputClass}>
                  <option value="">{c.none}</option>
                  {options.repositories.map((repository) => (
                    <option key={repository} value={repository}>
                      {repository}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {c.jiraSite}
                <select name="jiraSite" defaultValue="" className={inputClass}>
                  <option value="">{c.none}</option>
                  {options.jiraSites.map((site) => (
                    <option key={site.site} value={`${site.site}|${site.projectKeys.join(',')}`}>
                      {site.site} ({site.projectKeys.join(', ')})
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs text-muted-foreground">{c.note}</p>
              <div>
                <Button type="submit">{c.connect}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
      {options?.allowed && (options.organizations ?? []).length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{r.syntheticAccount}</CardTitle>
            <CardDescription>{r.syntheticAccountNote}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={connectSyntheticAccount.bind(null, dealId)} className="flex flex-col gap-4 text-sm">
              <label className="flex flex-col gap-1 font-medium">
                {r.owner}
                <select name="owner" required className={inputClass}>
                  {(options.organizations ?? []).map((organization) => (
                    <option key={organization.owner} value={organization.owner}>
                      {t.fill(r.syntheticRepositories, { owner: organization.owner, count: t.number(organization.repositories) })}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <Button type="submit">{r.syntheticConnect}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
