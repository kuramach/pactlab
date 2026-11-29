import type { MyBugReportView } from '@pactlab/contracts';
import { Badge, Card, CardContent, EmptyState, PageHeader } from '@pactlab/ui';
import { ChevronRight, MessageSquareReply } from 'lucide-react';
import Link from 'next/link';
import { apiGet } from '../../deals/_lib/api';
import { ApiState } from '../../deals/_lib/states';
import { getI18n } from '../../../../lib/i18n/server';
import { isOpen, pagePath, statusBadge } from './_lib/status';

export const dynamic = 'force-dynamic';

const TABS = ['all', 'open', 'closed'] as const;

/** The reports you filed, where each one stands, and Pactlab's replies (T-072). */
export default async function BugsSubmittedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const show = (await searchParams)['show'];
  const t = await getI18n();
  const c = t.m.appSettings.bugReports;
  const day = t.date;
  const tab = show === 'open' || show === 'closed' ? show : 'all';
  const result = await apiGet<{ items: MyBugReportView[] }>('/v1/bug-reports/mine');
  const crumbs = [{ href: '/', label: c.home }, { href: '/settings', label: c.settings }, { label: c.title }];
  const header = <PageHeader breadcrumbs={crumbs} title={c.title} description={c.description} />;
  if (result.kind !== 'ok') return <div className="flex max-w-4xl flex-col gap-4">{header}<ApiState result={result} /></div>;

  const all = result.data.items;
  const open = all.filter((bug) => isOpen(bug.status));
  const items = tab === 'open' ? open : tab === 'closed' ? all.filter((bug) => !isOpen(bug.status)) : all;
  const counts: Record<string, number> = { all: all.length, open: open.length, closed: all.length - open.length };
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      {header}
      {all.length === 0 ? (
        <EmptyState title={c.emptyTitle} description={c.emptyDescription} />
      ) : (
        <>
          <nav aria-label={c.filter} className="flex gap-1 text-sm">
            {TABS.map((key) => (
              <Link key={key} href={key === 'all' ? '/settings/bug-reports' : `/settings/bug-reports?show=${key}`} aria-current={tab === key ? 'page' : undefined} className={`rounded-full px-3 py-1 ${tab === key ? 'bg-navy text-white' : 'text-muted-foreground hover:bg-muted'}`}>
                {c.tabs[key]} ({counts[key]})
              </Link>
            ))}
          </nav>
          <Card section="bug-reports">
            <CardContent className="p-0">
              {items.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">{c.nothing}</p>
              ) : (
                <ul className="divide-y divide-border" aria-label={c.title}>
                  {items.map((bug) => (
                    <li key={bug.id}>
                      <Link href={`/settings/bug-reports/${bug.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60">
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-muted-foreground">{bug.reference}</span>
                            <span className="truncate font-medium">{bug.title}</span>
                            <Badge variant={statusBadge(bug.status)}>{(c.status as Record<string, string>)[bug.status] ?? bug.status}</Badge>
                            {bug.hasReply ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-ink">
                                <MessageSquareReply aria-hidden className="h-3.5 w-3.5" /> {c.replied}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {t.fill(c.severityLine, { severity: (c.severity as Record<string, string>)[bug.severity] ?? bug.severity })}
                            {pagePath(bug.page) ? <> · {c.on} <span className="font-mono">{pagePath(bug.page)}</span></> : null}
                            {' · '}{t.fill(c.filed, { date: day(bug.filedAt) })}
                            {bug.updatedAt > bug.filedAt ? ` · ${t.fill(c.updated, { date: day(bug.updatedAt) })}` : ''}
                            {bug.occurrences > 1 ? ` · ${t.fill(c.happenedTimes, { count: bug.occurrences })}` : ''}
                          </p>
                        </div>
                        <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
