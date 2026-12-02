import type { DemoRequestView, Page } from '@pactlab/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import { apiGet } from '../(app)/deals/_lib/api';
import { ApiState } from '../(app)/deals/_lib/states';
import { keepParams, Pager, pageApiQuery, pagerLinks, readPage } from '../_components/pager';
import { getI18n } from '../../lib/i18n/server';

type Search = Record<string, string | string[] | undefined>;
const cell = 'px-3 py-2 align-top';

/** Book a demo requests from the website (T-214g), newest first: who asked, and whether the team was emailed. */
export async function DemoRequests({ search }: { search: Search }) {
  const t = await getI18n();
  const c = t.m.marketing.demoRequests;
  const result = await apiGet<Page<DemoRequestView>>(`/v1/admin/demo-requests?${pageApiQuery(readPage(search))}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <p className="text-sm text-muted-foreground">{c.intro}</p>
      </CardHeader>
      <CardContent className="p-0">
        <table className="w-full text-left text-sm" aria-label={c.table}>
          <thead className="text-xs uppercase text-muted-foreground"><tr>{Object.values(c.columns).map((column) => <th key={column} className={cell}>{column}</th>)}</tr></thead>
          <tbody className="divide-y divide-border">
            {result.data.items.map((request) => (
              <tr key={request.id}>
                <td className={cell}>{t.dateTime(request.createdAt)}</td>
                <td className={cell}>{request.name}<a href={`mailto:${request.email}`} className="block text-xs text-indigo-ink underline">{request.email}</a></td>
                <td className={cell}>{request.company}</td>
                <td className={cell}>{c.roles[request.role]}</td>
                <td className={cell}>{request.industry ?? c.notSaid}</td>
                <td className={`${cell} max-w-xs whitespace-pre-wrap`}>{request.note ?? c.notSaid}</td>
                <td className={cell}><Badge variant={request.notifiedAt ? 'reviewed' : 'neutral'}>{request.notifiedAt ? c.emailed : c.notEmailed}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.data.items.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{c.none}</p> : null}
        <Pager label={c.pages} base="/admin" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, readPage(search), keepParams(search))} />
      </CardContent>
    </Card>
  );
}
