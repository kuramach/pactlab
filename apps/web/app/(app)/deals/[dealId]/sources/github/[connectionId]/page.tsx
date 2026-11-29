import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../../../lib/i18n/server';
import { keepParams, Pager, pagerLinks, readPage } from '../../../../../../_components/pager';
import { dealsApi, REPOSITORY_STATES, type RepositoryState } from '../../../../_lib/api';
import { isUuidParam } from '../../../../_lib/filters';
import { OutcomeBanner } from '../../../../_lib/outcome';
import { failureHint } from '../../../../_lib/sources';
import { ApiState } from '../../../../_lib/states';
import { refreshRepositories, syncRepositories } from '../account-actions';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const STATE_VARIANT: Readonly<Record<RepositoryState, 'calculation' | 'draft' | 'danger' | 'neutral'>> = {
  SYNCED: 'calculation',
  ISSUES: 'draft',
  FAILED: 'danger',
  RATE_LIMITED: 'draft',
  RUNNING: 'neutral',
  NEVER: 'neutral',
  REMOVED: 'neutral',
};

/**
 * A GitHub account's repositories (T-056): who chose them, each one's latest
 * sync and source issues (truncation, unreadable pull requests), paged, with
 * sync all, resume and reading the selection again.
 */
export default async function RepositoriesPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string; connectionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { dealId, connectionId } = await params;
  if (!isUuidParam(dealId) || !isUuidParam(connectionId)) notFound();
  const search = await searchParams;
  const t = await getI18n();
  const r = t.m.sources.repositories;
  const stateParam = typeof search['state'] === 'string' ? search['state'] : undefined;
  const state = (REPOSITORY_STATES as readonly string[]).includes(stateParam ?? '') ? (stateParam as RepositoryState) : undefined;
  const at = readPage(search);
  const result = await dealsApi.repositorySet(dealId, connectionId, { cursor: at.cursor, state });
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const base = `/deals/${dealId}/sources/github/${connectionId}`;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href={`/deals/${dealId}/sources`} className="text-sm text-muted-foreground hover:underline">
          {r.back}
        </Link>
        <h2 className="text-lg font-semibold tracking-tight">{t.fill(r.title, { owner: result.kind === 'ok' ? result.data.owner : '' })}</h2>
        <p className="text-sm text-muted-foreground">{r.description}</p>
      </header>
      <OutcomeBanner outcome={outcome} messages={r.outcomes} t={t} />
      {result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{result.data.displayName}</CardTitle>
              <CardDescription>{r.selection[result.data.method]}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              <div className="flex flex-wrap gap-2" data-numeric>
                {REPOSITORY_STATES.filter((entry) => result.data.summary[entry] > 0).map((entry) => (
                  <Badge key={entry} variant={STATE_VARIANT[entry]}>
                    {r.states[entry]} · {t.number(result.data.summary[entry])}
                  </Badge>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <form action={syncRepositories.bind(null, dealId, connectionId, 'ALL')}>
                  <Button type="submit">{r.syncAll}</Button>
                </form>
                <form action={syncRepositories.bind(null, dealId, connectionId, 'UNFINISHED')}>
                  <Button type="submit" variant="outline">
                    {r.resume}
                  </Button>
                </form>
                <form action={refreshRepositories.bind(null, dealId, connectionId)}>
                  <Button type="submit" variant="outline">
                    {r.refresh}
                  </Button>
                </form>
              </div>
              <p className="text-xs text-muted-foreground">{r.refreshHint}</p>
            </CardContent>
          </Card>

          <nav aria-label={r.filterLabel} className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-muted-foreground">{r.filterLabel}</span>
            <Link href={base} className={state ? 'hover:underline' : 'font-semibold text-indigo-ink'}>
              {r.all}
            </Link>
            {REPOSITORY_STATES.filter((entry) => result.data.summary[entry] > 0).map((entry) => (
              <Link key={entry} href={`${base}?state=${entry}`} className={state === entry ? 'font-semibold text-indigo-ink' : 'hover:underline'}>
                {r.states[entry]}
              </Link>
            ))}
          </nav>

          {result.data.repositories.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{r.empty}</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">{r.columns.repository}</th>
                    <th className="px-3 py-2">{r.columns.state}</th>
                    <th className="px-3 py-2">{r.columns.lastSync}</th>
                    <th className="px-3 py-2 text-right">{r.columns.records}</th>
                    <th className="px-3 py-2">{r.columns.issues}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.data.repositories.items.map((entry) => (
                    <tr key={entry.connectionId}>
                      <td className="px-3 py-2 font-mono">{entry.repository}</td>
                      <td className="px-3 py-2">
                        <Badge variant={STATE_VARIANT[entry.state]}>{r.states[entry.state]}</Badge>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{entry.lastRun?.completedAt ? t.dateTime(entry.lastRun.completedAt) : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono" data-numeric>
                        {entry.lastRun ? t.number(entry.lastRun.recordsSeen) : '—'}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {entry.state === 'FAILED' ? <p>{failureHint(entry.lastRun?.errorClass ?? null)}</p> : null}
                        {entry.issues.map((issue) => (
                          <p key={`${issue.code}:${issue.detail}`}>{issue.detail}</p>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager label={r.pagerLabel} base={base} links={pagerLinks({ ...result.data.repositories, itemCount: result.data.repositories.items.length }, at, keepParams(search), '', t)} t={t} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
