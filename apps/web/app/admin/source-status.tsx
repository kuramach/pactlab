import { Badge, Button, Card, CardContent } from '@pactlab/ui';
import { EN, type I18n } from '../../lib/i18n';
import { checkSourcesNow } from './actions';

const cell = 'px-3 py-2 align-top';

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
          <table className="w-full text-left text-sm" aria-label={c.title}>
            <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.columns.source}</th><th className={cell}>{c.columns.status}</th><th className={cell}>{c.columns.lastChecked}</th><th className={cell}>{c.columns.since}</th><th className={cell}>{c.columns.cameBack}</th></tr></thead>
            <tbody className="divide-y divide-border">
              {items.map((item) => (
                <tr key={item.source}>
                  <td className={cell}>{item.label}</td>
                  <td className={cell}>{item.status === 'OK' ? <Badge variant="calculation">{c.reachable}</Badge> : item.status === 'FAILING' ? <Badge variant="danger">{c.failing}</Badge> : c.notCheckedShort}</td>
                  <td className={cell}>{when(item.checkedAt)}</td>
                  <td className={cell}>{item.status === 'FAILING' ? t.fill(c.failingSince, { when: when(item.failingSince) }) : item.lastOkAt ? t.fill(c.okSince, { when: when(item.lastOkAt) }) : '—'}</td>
                  <td className={cell}>{item.detail ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

