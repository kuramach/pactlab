import type { FeatureRequestSummaryView, Page } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent } from '@pactlab/ui';
import Link from 'next/link';
import { apiGet } from '../(app)/deals/_lib/api';
import { ApiState } from '../(app)/deals/_lib/states';
import { keepParams, Pager, pageApiQuery, pagerLinks, readPage } from '../_components/pager';
import { queue, STATUS_LABELS } from './feature-request-copy';

type Search = Record<string, string | string[] | undefined>;
const cell = 'px-3 py-2 align-top';

/** The triage queue for feature requests from the help chat (T-176): demand, source and context at a glance. */
export async function FeatureRequests({ status, q, search }: { status: string; q: string; search: Search }) {
  const query = new URLSearchParams(Object.entries({ status, q }).filter((entry) => Boolean(entry[1])));
  const position = pageApiQuery(readPage(search));
  const result = await apiGet<Page<FeatureRequestSummaryView>>(`/v1/admin/feature-requests?${[query.toString(), position].filter(Boolean).join('&')}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  return (
    <div className="flex flex-col gap-3">
      <form method="get" className="flex flex-wrap gap-2 text-sm">
        <input type="hidden" name="tab" value="requests" />
        <select name="status" defaultValue={status} aria-label={queue.statusLabel} className="rounded-md border border-border px-2 py-1.5">
          <option value="">{queue.anyStatus}</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input name="q" defaultValue={q} aria-label={queue.searchLabel} placeholder={queue.searchPlaceholder} className="w-72 rounded-md border border-border px-2 py-1.5" />
        <Button variant="outline" size="sm" type="submit">{queue.filter}</Button>
      </form>
      <Card>
        <CardContent className="p-0">
          <table className="w-full text-left text-sm" aria-label={queue.table}>
            <thead className="text-xs uppercase text-muted-foreground"><tr>{queue.columns.map((column) => <th key={column} className={cell}>{column}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">
              {result.data.items.map((request) => (
                <tr key={request.id}>
                  <td className={`${cell} font-mono text-xs`}><Link href={`/admin/feature-requests/${request.id}`} className="text-indigo-ink underline">{request.reference}</Link></td>
                  <td className={cell}>
                    {request.title}
                    <span className="block text-xs text-muted-foreground">{request.surface === 'SITE' ? queue.site : queue.app} · {request.page} · {request.locale}</span>
                    {request.similar ? <span className="block text-xs text-amber-800">{queue.looksLike} {request.similar.reference} ({STATUS_LABELS[request.similar.status] ?? request.similar.status}){request.similar.reason ? `: ${request.similar.reason}` : ''}</span> : null}
                  </td>
                  <td className={cell}><Badge variant={request.status === 'DECLINED' ? 'neutral' : 'draft'}>{STATUS_LABELS[request.status] ?? request.status}</Badge>{request.taskId ? <span className="ml-1 font-mono text-xs">{request.taskId}</span> : null}</td>
                  <td className={cell}>{request.supporters}</td>
                  <td className={cell}>{request.createdAt.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.data.items.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{queue.empty}</p> : null}
          <Pager label={queue.pages} base="/admin" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, readPage(search), keepParams(search))} />
        </CardContent>
      </Card>
    </div>
  );
}
