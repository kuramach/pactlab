import type { DemoRequestView, Page } from '@pactlab/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle, DataTable, TBody, Td, TEmpty, Th, THead, Tr } from '@pactlab/ui';
import { apiGet } from '../(app)/deals/_lib/api';
import { ApiState } from '../(app)/deals/_lib/states';
import { keepParams, Pager, pageApiQuery, pagerLinks, readPage } from '../_components/pager';
import { getI18n } from '../../lib/i18n/server';

type Search = Record<string, string | string[] | undefined>;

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
        <DataTable label={c.table}>
          <THead><Tr>{Object.values(c.columns).map((column) => <Th key={column}>{column}</Th>)}</Tr></THead>
          <TBody>
            {result.data.items.map((request) => (
              <Tr key={request.id}>
                <Td>{t.dateTime(request.createdAt)}</Td>
                <Td>{request.name}<a href={`mailto:${request.email}`} className="block text-xs text-indigo-ink underline">{request.email}</a></Td>
                <Td>{request.company}</Td>
                <Td>{c.roles[request.role]}</Td>
                <Td>{request.industry ?? c.notSaid}</Td>
                <Td className="max-w-xs whitespace-pre-wrap">{request.note ?? c.notSaid}</Td>
                <Td><Badge variant={request.notifiedAt ? 'reviewed' : 'neutral'}>{request.notifiedAt ? c.emailed : c.notEmailed}</Badge></Td>
              </Tr>
            ))}
            {result.data.items.length === 0 ? <TEmpty columns={Object.values(c.columns).length}>{c.none}</TEmpty> : null}
          </TBody>
        </DataTable>
        <Pager label={c.pages} base="/admin" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, readPage(search), keepParams(search))} />
      </CardContent>
    </Card>
  );
}
