import { Badge, buttonVariants, Card, EmptyState, Glossed, PageHeader, DataTable, THead, Tr, Th, TBody, Td } from '@pactlab/ui';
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
            <DataTable label={c.title}>
              <THead>
                <Tr>
                  <Th className="whitespace-nowrap">{c.columns.when}</Th>
                  <Th>{c.columns.who}</Th>
                  <Th>{c.columns.what}</Th>
                  <Th>{c.columns.deal}</Th>
                  <Th>{c.columns.outcome}</Th>
                </Tr>
              </THead>
              <TBody>
                {result.data.items.map((item) => (
                  <Tr key={item.id}>
                    <Td className="whitespace-nowrap text-muted-foreground" data-numeric>
                      {when.format(new Date(item.occurredAt))}
                    </Td>
                    <Td>{item.actorName ?? c.system}</Td>
                    <Td>
                      <span className="block">{describeAction(item.action)}</span>
                      <span className="font-mono text-xs text-muted-foreground">{item.action}</span>
                    </Td>
                    <Td>
                      {item.dealId && item.dealName ? (
                        <Link href={`/deals/${item.dealId}`} className="text-indigo-ink hover:underline">
                          {item.dealName}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">{c.organization}</span>
                      )}
                    </Td>
                    <Td>
                      <Badge variant={OUTCOME_VARIANT[item.outcome] ?? 'neutral'}>{(c.outcomes as Record<string, string>)[item.outcome] ?? item.outcome.toLowerCase()}</Badge>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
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
