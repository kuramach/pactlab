import type { MyBugReportDetailView } from '@pactlab/contracts';
import { isUuid } from '@pactlab/domain';
import { Badge, Card, CardContent, CardHeader, CardTitle, PageHeader } from '@pactlab/ui';
import { Check, MessageSquareReply } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '../../../deals/_lib/api';
import { ApiState } from '../../../deals/_lib/states';
import { getI18n } from '../../../../../lib/i18n/server';
import { pagePath, STATUS_TRACK, statusBadge } from '../_lib/status';

export const dynamic = 'force-dynamic';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-2 sm:grid-cols-[10rem_1fr]">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm">{children}</dd>
    </div>
  );
}

/** Where one of your reports stands, Pactlab's reply, and exactly what you sent. */
export default async function BugSubmittedPage({ params }: { params: Promise<{ bugId: string }> }) {
  const { bugId } = await params;
  const t = await getI18n();
  const c = t.m.appSettings.bugReport;
  const status = t.m.appSettings.bugReports.status as Record<string, string>;
  const day = t.date;
  if (!isUuid(bugId)) notFound();
  const result = await apiGet<MyBugReportDetailView>(`/v1/bug-reports/mine/${encodeURIComponent(bugId)}`);
  if (result.kind === 'not-found') notFound();
  const crumbs = [{ href: '/', label: c.home }, { href: '/settings', label: c.settings }, { href: '/settings/bug-reports', label: c.allBugs }, { label: result.kind === 'ok' ? result.data.reference : c.report }];
  if (result.kind !== 'ok') return <div className="flex max-w-4xl flex-col gap-4"><PageHeader breadcrumbs={crumbs} title={c.title} /><ApiState result={result} /></div>;

  const bug = result.data;
  const reached = STATUS_TRACK.indexOf(bug.status as (typeof STATUS_TRACK)[number]);
  const page = pagePath(bug.page);
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <PageHeader breadcrumbs={crumbs} title={bug.title} description={`${bug.reference} · ${t.fill(c.filed, { date: day(bug.filedAt) })}${bug.updatedAt > bug.filedAt ? ` · ${t.fill(c.lastUpdated, { date: day(bug.updatedAt) })}` : ''}`} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            {c.status} <Badge variant={statusBadge(bug.status)}>{status[bug.status] ?? bug.status}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm">{(c.meaning as Record<string, string>)[bug.status] ?? ''}</p>
          {bug.status === 'WONT_FIX' ? null : (
            <ol className="grid grid-cols-4 gap-2 text-xs" aria-label={c.progress}>
              {STATUS_TRACK.map((step, index) => {
                const done = index <= reached;
                return (
                  <li key={step} aria-current={index === reached ? 'step' : undefined} className="flex flex-col gap-1">
                    <span className={`h-1.5 rounded-full ${done ? 'bg-indigo' : 'bg-muted'}`} />
                    <span className={`flex items-center gap-1 ${done ? 'font-semibold' : 'text-muted-foreground'}`}>
                      {done ? <Check aria-hidden className="h-3 w-3" /> : null}
                      {status[step]}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquareReply aria-hidden className="h-4 w-4" /> {c.reply}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {bug.reply ? <p className="whitespace-pre-wrap text-sm">{bug.reply}</p> : <p className="text-sm text-muted-foreground">{c.noReply}</p>}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.reported}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-border">
              <Field label={c.whatHappened}>{bug.whatHappened ?? <span className="text-muted-foreground">—</span>}</Field>
              <Field label={c.expected}>{bug.expected ?? <span className="text-muted-foreground">—</span>}</Field>
              <Field label={c.page}>{page ? <Link href={page} className="font-mono text-indigo-ink underline">{page}</Link> : '—'}</Field>
              {bug.dealId ? <Field label={c.pact}><Link href={`/deals/${bug.dealId}`} className="text-indigo-ink underline">{c.openPact}</Link></Field> : null}
              <Field label={c.severity}>{(t.m.appSettings.bugReports.severity as Record<string, string>)[bug.severity] ?? bug.severity}</Field>
              <Field label={c.howFiled}>{(c.trigger as Record<string, string>)[bug.trigger] ?? bug.trigger}</Field>
              {bug.occurrences > 1 ? <Field label={c.happened}>{t.fill(c.happenedLast, { count: bug.occurrences, date: day(bug.lastSeenAt) })}</Field> : null}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.screenshot}</CardTitle>
          </CardHeader>
          <CardContent>
            {bug.hasScreenshot ? (
              <a href={`/settings/bug-reports/${bug.id}/screenshot`} target="_blank" rel="noreferrer">
                <img src={`/settings/bug-reports/${bug.id}/screenshot`} alt={t.fill(c.screenshotAlt, { reference: bug.reference })} className="w-full rounded border border-border" />
              </a>
            ) : (
              <p className="text-sm text-muted-foreground">{c.noScreenshot}</p>
            )}
          </CardContent>
        </Card>
      </div>
      <Link href="/settings/bug-reports" className="text-sm text-muted-foreground hover:underline">← {c.allBugs}</Link>
    </div>
  );
}
