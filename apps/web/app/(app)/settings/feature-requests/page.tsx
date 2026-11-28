import type { MyFeatureRequestView, Page } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, EmptyState, PageHeader } from '@pactlab/ui';
import { getI18n } from '../../../../lib/i18n/server';
import { keepParams, Pager, pageApiQuery, pagerLinks, readPage } from '../../../_components/pager';
import { apiGet } from '../../deals/_lib/api';
import { ApiState } from '../../deals/_lib/states';
import { replyToFeatureRequest } from './actions';

export const dynamic = 'force-dynamic';

const BADGES: Record<MyFeatureRequestView['status'], 'neutral' | 'draft' | 'reviewed'> = { SUBMITTED: 'neutral', IN_TRIAGE: 'draft', NEEDS_INFO: 'draft', APPROVED: 'reviewed', DECLINED: 'neutral', SHIPPED: 'reviewed' };

/** The feature requests you asked for in the help chat and where each stands (T-176). "Approved" means a task exists, never a date. */
export default async function FeatureRequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const t = await getI18n();
  const words = t.m.featureRequests;
  const position = readPage(search);
  const result = await apiGet<Page<MyFeatureRequestView>>(`/v1/feature-requests/mine?${pageApiQuery(position)}`);
  const crumbs = [{ href: '/', label: words.breadcrumbs.home }, { href: '/settings', label: words.breadcrumbs.settings }, { label: words.title }];
  const header = <PageHeader breadcrumbs={crumbs} title={words.title} description={words.description} />;
  if (result.kind !== 'ok') return <div className="flex max-w-4xl flex-col gap-4">{header}<ApiState result={result} /></div>;
  const items = result.data.items;
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      {header}
      {items.length === 0 ? (
        <EmptyState title={words.empty.title} description={words.empty.description} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border" aria-label={words.title}>
              {items.map((request) => (
                <li key={request.id} className="flex flex-col gap-2 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">{request.reference}</span>
                    <span className="font-medium">{request.title}</span>
                    <Badge variant={BADGES[request.status]}>{words.status[request.status].label}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {words.status[request.status].detail} · {t.fill(words.askedOn, { date: t.date(request.askedAt) })}
                    {request.updatedAt > request.askedAt ? ` · ${t.fill(words.updatedOn, { date: t.date(request.updatedAt) })}` : ''}
                  </p>
                  {request.reason ? <p><strong>{words.reason}</strong> {request.reason}</p> : null}
                  {request.status === 'APPROVED' && request.taskId ? <p>{t.fill(words.task, { task: request.taskId })}</p> : null}
                  {request.status === 'SHIPPED' && request.whatsNewUrl ? <a href={request.whatsNewUrl} className="w-fit text-indigo-ink underline">{words.whatsNew}</a> : null}
                  {request.question ? (
                    <form action={replyToFeatureRequest.bind(null, request.id)} className="flex flex-wrap items-end gap-2" aria-label={t.fill(words.answerLabel, { reference: request.reference })}>
                      <label className="flex min-w-72 flex-1 flex-col gap-1 font-medium">
                        {t.fill(words.teamAsks, { question: request.question })}
                        <textarea name="message" required maxLength={2000} rows={2} className="rounded-md border border-border px-2 py-1.5 font-normal" />
                      </label>
                      <Button size="sm" type="submit">{words.send}</Button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
            <Pager label={words.pager} base="/settings/feature-requests" links={pagerLinks({ ...result.data, itemCount: items.length }, position, keepParams(search))} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
