import type { BugReportDetailView } from '@pactlab/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle, Button } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '../../../(app)/deals/_lib/api';
import { CopyButton } from '../../../(app)/_lib/copy-button';
import { serverEnv } from '../../../../lib/env';
import { getI18n } from '../../../../lib/i18n/server';
import { Rich } from '../../../(app)/developers/_lib/code';
import { triageBug } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function BugDetailPage({ params, searchParams }: { params: Promise<{ bugId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { bugId } = await params;
  const outcome = (await searchParams)['outcome'];
  const t = await getI18n();
  const c = t.m.admin.bug;
  const [bug, task] = await Promise.all([
    apiGet<BugReportDetailView>(`/v1/admin/bugs/${encodeURIComponent(bugId)}`),
    apiGet<{ fileName: string; markdown: string }>(`/v1/admin/bugs/${encodeURIComponent(bugId)}/task?consoleUrl=${encodeURIComponent(serverEnv().APP_BASE_URL)}`),
  ]);
  if (bug.kind !== 'ok') notFound();
  const view = bug.data;
  return (
    <div className="flex flex-col gap-4">
      <Link href="/admin?tab=bugs" className="text-sm text-muted-foreground hover:underline">{c.back}</Link>
      <h1 className="text-xl font-bold">
        <span className="font-mono">{view.reference}</span> {view.title}
      </h1>
      {outcome === 'ok-triaged' ? <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{c.saved}</p> : null}
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge>{view.trigger.toLowerCase().replaceAll('_', ' ')}</Badge>
        <Badge variant={view.severity === 'BLOCKER' || view.severity === 'HIGH' ? 'danger' : 'neutral'}>{view.severity.toLowerCase()}</Badge>
        <Badge variant="draft">{view.status.toLowerCase().replace('_', ' ')}</Badge>
        <span className="text-muted-foreground">{t.fill(c.seen, { count: view.occurrences, first: view.firstSeenAt.slice(0, 10), last: view.lastSeenAt.slice(0, 10), organization: view.organizationName })}</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">{c.report}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p><strong>{c.whatHappened}</strong> {view.whatHappened ?? '—'}</p>
            <p><strong>{c.expected}</strong> {view.expected ?? '—'}</p>
            <p className="text-xs text-muted-foreground">{c.fingerprint} <span className="font-mono">{view.fingerprint.slice(0, 120)}</span></p>
            <pre className="max-h-72 overflow-auto rounded-lg bg-muted p-2 text-xs" aria-label={c.context}>{JSON.stringify(view.context, null, 2)}</pre>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">{c.screenshot}</CardTitle></CardHeader>
          <CardContent>
            {view.hasScreenshot ? (
              <img src={`/admin/bugs/${view.id}/screenshot`} alt={t.fill(c.screenshotAlt, { reference: view.reference })} className="w-full rounded border border-border" />
            ) : (
              <p className="text-sm text-muted-foreground">{c.noScreenshot}</p>
            )}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">{c.triage}</CardTitle></CardHeader>
        <CardContent>
          <form action={triageBug.bind(null, view.id)} className="grid gap-3 text-sm sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
            <label className="flex flex-col gap-1 font-medium">{c.status}
              <select name="status" defaultValue={view.status} className="rounded-md border border-border px-2 py-1.5">
                {['NEW', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'WONT_FIX'].map((value) => <option key={value} value={value}>{value.toLowerCase().replace('_', ' ')}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-medium">{c.severity}
              <select name="severity" defaultValue={view.severity} className="rounded-md border border-border px-2 py-1.5">
                {['BLOCKER', 'HIGH', 'MEDIUM', 'LOW'].map((value) => <option key={value} value={value}>{value.toLowerCase()}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-medium">{c.internalNotes}
              <input name="internalNotes" defaultValue={view.internalNotes ?? ''} maxLength={5000} className="rounded-md border border-border px-2 py-1.5" />
            </label>
            <label className="flex flex-col gap-1 font-medium sm:col-span-4">{c.reply}
              <textarea name="reporterNote" defaultValue={view.reporterNote ?? ''} maxLength={5000} rows={3} placeholder={c.replyPlaceholder} className="rounded-md border border-border px-2 py-1.5 font-normal" />
            </label>
            <Button size="sm" type="submit">{c.save}</Button>
          </form>
        </CardContent>
      </Card>
      {task.kind === 'ok' ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">{c.convert}</CardTitle>
            <span className="flex gap-2">
              <CopyButton text={task.data.markdown} label={c.copyTask} />
              <a download={task.data.fileName} href={`data:text/markdown;charset=utf-8,${encodeURIComponent(task.data.markdown)}`} className="rounded-md border border-border px-3 py-1 text-sm">
                {t.fill(c.download, { file: task.data.fileName })}
              </a>
            </span>
          </CardHeader>
          <CardContent>
            <p className="mb-2 text-xs text-muted-foreground"><Rich text={c.dropFile} /></p>
            <pre className="max-h-80 overflow-auto rounded-lg bg-muted p-2 text-xs">{task.data.markdown}</pre>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
