import { Badge, Button, Card, CardContent, DataTable, TBody, Td, Th, THead, Tr } from '@pactlab/ui';
import { EN, type I18n } from '../../lib/i18n';
import { checkSourcesNow } from './actions';


export interface SourceStatus {
  source: string;
  label: string;
  status: 'OK' | 'FAILING' | null;
  checkedAt: string | null;
  lastOkAt: string | null;
  failingSince: string | null;
  detail: string | null;
}

const when = (value: string | null) => (value ? `${value.slice(0, 16).replace('T', ' ')} UTC` : '—');

/** Whether this environment can reach the public data it uses (T-137 follow-up): checked from here, every few hours. */
export function SourceStatusTable({ items, t = EN }: { items: readonly SourceStatus[]; t?: I18n }) {
  const c = t.m.admin.sources;
  return (
    <Card>
      <CardContent className="flex flex-col gap-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{c.title}</h2>
          <form action={checkSourcesNow}>
            <Button type="submit" size="sm" variant="outline">{c.checkNow}</Button>
          </form>
        </div>
        <p className="text-xs text-muted-foreground">{c.note}</p>
        {items.length === 0 ? (
          <p className="text-sm">{c.notChecked}</p>
        ) : (
          <DataTable label={c.title}>
            <THead><Tr><Th>{c.columns.source}</Th><Th>{c.columns.status}</Th><Th>{c.columns.lastChecked}</Th><Th>{c.columns.since}</Th><Th>{c.columns.cameBack}</Th></Tr></THead>
            <TBody>
              {items.map((item) => (
                <Tr key={item.source}>
                  <Td>{item.label}</Td>
                  <Td>{item.status === 'OK' ? <Badge variant="calculation">{c.reachable}</Badge> : item.status === 'FAILING' ? <Badge variant="danger">{c.failing}</Badge> : c.notCheckedShort}</Td>
                  <Td>{when(item.checkedAt)}</Td>
                  <Td>{item.status === 'FAILING' ? t.fill(c.failingSince, { when: when(item.failingSince) }) : item.lastOkAt ? t.fill(c.okSince, { when: when(item.lastOkAt) }) : '—'}</Td>
                  <Td>{item.detail ?? '—'}</Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
        )}
      </CardContent>
    </Card>
  );
}

