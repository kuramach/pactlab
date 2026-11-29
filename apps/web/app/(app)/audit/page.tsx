import { Badge, buttonVariants, Card, EmptyState, Glossed, PageHeader } from '@pactlab/ui';
import Link from 'next/link';
import { apiGet } from '../deals/_lib/api';
import { ApiState } from '../deals/_lib/states';
import { describeAction } from './_lib/actions';
import { getI18n } from '../../../lib/i18n/server';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

interface AuditItem {
  id: string;
  sequence: string;
  occurredAt: string;
  action: string;
  outcome: string;
  targetType: string;
  targetId: string | null;
  dealId: string | null;
  dealName: string | null;
  actorName: string | null;
}

const OUTCOME_VARIANT: Record<string, 'calculation' | 'danger' | 'draft' | 'neutral'> = {
  SUCCEEDED: 'calculation',
  ALLOWED: 'calculation',
  DENIED: 'danger',
  FAILED: 'draft',
};

/** The organization's tamper-evident audit trail, newest first. Reading it is itself audited. */
export default async function AuditPage({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const { before } = await searchParams;
  const t = await getI18n();
  const c = t.m.audit;
  const when = { format: (value: Date | string) => t.dateTime(value) };
  const cursor = before && /^\d{1,18}$/.test(before) ? before : undefined;
  const result = await apiGet<{ items: AuditItem[]; nextBefore: string | null }>(
    `/v1/audit-events?limit=50${cursor ? `&before=${cursor}` : ''}`,
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ href: '/', label: c.home }, { label: c.title }]}
        title={c.title}
        description={<Glossed text={c.description} />}
      />
      {result.kind === 'forbidden' ? (
        <EmptyState
          title={c.adminsOnly}
          description={c.adminsOnlyDescription}
          action={
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>
              {c.backHome}
            </Link>
          }
        />
      ) : result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : result.data.items.length === 0 ? (
        <EmptyState title={c.emptyTitle} description={c.emptyDescription} />
      ) : (
        <>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{c.columns.when}</th>
                  <th scope="col" className="px-4 py-3 font-medium">{c.columns.who}</th>
                  <th scope="col" className="px-4 py-3 font-medium">{c.columns.what}</th>
                  <th scope="col" className="px-4 py-3 font-medium">{c.columns.deal}</th>
                  <th scope="col" className="px-4 py-3 font-medium">{c.columns.outcome}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.data.items.map((item) => (
                  <tr key={item.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground" data-numeric>
                      {when.format(new Date(item.occurredAt))}
                    </td>
                    <td className="px-4 py-3">{item.actorName ?? c.system}</td>
                    <td className="px-4 py-3">
                      <span className="block">{describeAction(item.action)}</span>
                      <span className="font-mono text-xs text-muted-foreground">{item.action}</span>
                    </td>
                    <td className="px-4 py-3">
                      {item.dealId && item.dealName ? (
                        <Link href={`/deals/${item.dealId}`} className="text-indigo-ink hover:underline">
                          {item.dealName}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">{c.organization}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={OUTCOME_VARIANT[item.outcome] ?? 'neutral'}>{(c.outcomes as Record<string, string>)[item.outcome] ?? item.outcome.toLowerCase()}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="flex justify-between text-sm">
            {cursor ? (
              <Link href="/audit" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {c.newest}
              </Link>
            ) : (
              <span />
            )}
            {result.data.nextBefore ? (
              <Link href={`/audit?before=${result.data.nextBefore}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {c.older}
              </Link>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
