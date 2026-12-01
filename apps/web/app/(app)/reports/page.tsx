import type { DealSummary, Page, ReportVersionView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader } from '@pactlab/ui';
import { Download, FileText } from 'lucide-react';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../_components/pager';
import { Pending } from '../../_components/pending';
import { apiGet } from '../deals/_lib/api';
import { ApiState } from '../deals/_lib/states';
import { OutcomeBanner } from '../deals/_lib/outcome';
import { getI18n } from '../../../lib/i18n/server';
import { generatePactReport, generateReport } from './actions';

export const dynamic = 'force-dynamic';

const STATUS_VARIANT: Record<ReportVersionView['status'], 'calculation' | 'draft' | 'danger' | 'neutral'> = { GENERATING: 'draft', READY: 'calculation', FAILED: 'danger', PURGED: 'neutral' };
const at = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
/** The file format named on the download link: a format, not copy. */
const PDF = 'PDF';

/**
 * Reports (T-110): an executive report across your pacts, or the complete record of one pact,
 * as PDF. Every generation is a new version; earlier versions never change.
 */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const t = await getI18n();
  const c = t.m.reports;
  const dealId = typeof search['dealId'] === 'string' ? search['dealId'] : '';
  // History and the pact picker are paged (T-126); the picker searches by name when there are more pacts than fit.
  const position = readPage(search);
  const pactQuery = typeof search['pact'] === 'string' ? search['pact'].trim().slice(0, 200) : '';
  const [history, deals] = await Promise.all([
    apiGet<Page<ReportVersionView>>(`/v1/reports?${pageApiQuery(position)}`),
    apiGet<Page<DealSummary>>(`/v1/deals?limit=100${pactQuery ? `&q=${encodeURIComponent(pactQuery)}` : ''}`),
  ]);
  if (history.kind !== 'ok') return <ApiState result={history} />;
  const items = history.data.items;
  const pacts = deals.kind === 'ok' ? deals.data.items : [];
  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <PageHeader title={c.title} description={c.description} />
      <OutcomeBanner outcome={typeof search['outcome'] === 'string' ? search['outcome'] : undefined} messages={c.outcomes} />
      {items.some((item) => item.status === 'GENERATING') ? (
        <Pending label={c.generating} slow={c.generatingSlow} slowAfterMs={90_000} />
      ) : null}
      {/* T-125: a failed version says what happened and offers the way forward, not only a red badge. */}
      {items[0]?.status === 'FAILED' ? (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {c.failed}
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.executive}</CardTitle>
            <CardDescription>{c.executiveDescription}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={generateReport.bind(null, 'EXECUTIVE', null)}>
              <Button type="submit">
                <FileText aria-hidden className="h-4 w-4" /> {c.generateExecutive}
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.pact}</CardTitle>
            <CardDescription>{c.pactDescription}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {/* More pacts than fit in one list: find one by name (the newest 100 show otherwise). */}
            {deals.kind === 'ok' && (deals.data.total > deals.data.items.length || pactQuery) ? (
              <form method="get" role="search" className="flex flex-wrap items-end gap-2 text-sm">
                <label className="flex flex-col gap-1 font-medium">
                  {c.find}
                  <input name="pact" defaultValue={pactQuery} maxLength={200} placeholder={c.findPlaceholder} className="rounded-md border border-border bg-background px-3 py-2" />
                </label>
                <Button type="submit" variant="outline" size="sm">
                  {c.search}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {pactQuery ? t.fill(c.matching, { total: deals.data.total }) : t.fill(c.showingNewest, { shown: deals.data.items.length, total: deals.data.total })}
                </span>
              </form>
            ) : null}
            <form action={generatePactReport} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm font-medium">
                {c.pactLabel}
                <select name="dealId" defaultValue={dealId} required className="min-w-56 rounded-md border border-border bg-background px-3 py-2 text-sm">
                  <option value="" disabled>
                    {c.choose}
                  </option>
                  {pacts.map((pact) => (
                    <option key={pact.id} value={pact.id}>
                      {pact.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" variant="outline">
                {c.generatePact}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.history}</CardTitle>
          <CardDescription>{c.historyDescription}</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {items.length === 0 ? (
            <div className="p-6">
              <EmptyState title={c.emptyTitle} description={c.emptyDescription} />
            </div>
          ) : (
            <table className="w-full text-left text-sm" aria-label={c.historyLabel}>
              <thead className="text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-2">{c.columns.report}</th>
                  <th className="px-4 py-2">{c.columns.version}</th>
                  <th className="px-4 py-2">{c.columns.dataAsOf}</th>
                  <th className="px-4 py-2">{c.columns.generatedBy}</th>
                  <th className="px-4 py-2">{c.columns.status}</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-2 font-medium">{item.scope === 'EXECUTIVE' ? c.executive : t.fill(c.pactReportOf, { name: item.dealName ?? c.aPact })}</td>
                    <td className="px-4 py-2 font-mono">{`v${item.version}`}</td>
                    <td className="px-4 py-2 text-xs">{at(item.dataAsOf)}</td>
                    <td className="px-4 py-2 text-xs">{item.generatedByName ?? '—'}</td>
                    <td className="px-4 py-2">
                      <Badge variant={STATUS_VARIANT[item.status]}>{c.status[item.status]}</Badge>
                    </td>
                    <td className="px-4 py-2">
                      {item.status === 'READY' ? (
                        <a href={`/reports/${item.id}/pdf`} className="inline-flex items-center gap-1 text-sm font-medium text-indigo-ink underline" aria-label={t.fill(c.download, { report: t.inText(item.scope === 'EXECUTIVE' ? c.executive : c.pact), version: item.version })}>
                          <Download aria-hidden className="h-4 w-4" /> {PDF}
                        </a>
                      ) : item.status === 'FAILED' && (item.scope === 'EXECUTIVE' || item.scope === 'PACT') ? (
                        <form action={generateReport.bind(null, item.scope, item.dealId)}>
                          <Button type="submit" size="sm" variant="outline">
                            {c.tryAgain}
                          </Button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pager label={c.pages} base="/reports" links={pagerLinks({ ...history.data, itemCount: items.length }, position, keepParams(search))} />
        </CardContent>
      </Card>
    </div>
  );
}
