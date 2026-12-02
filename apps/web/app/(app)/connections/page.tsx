import type { ConnectionOverviewItem, ConnectionsOverview } from '@pactlab/contracts';
import { Badge, buttonVariants, Card, EmptyState, Glossed, PageHeader } from '@pactlab/ui';
import Link from 'next/link';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../_components/pager';
import { apiGet } from '../deals/_lib/api';
import { ApiState } from '../deals/_lib/states';
import { getI18n } from '../../../lib/i18n/server';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const VERIFIED_PROVIDERS = new Set(['quickbooks', 'xero', 'netsuite', 'plaid', 'hubspot', 'salesforce', 'third-party-confirmation']);

/** Where one click opens the pact at the view that shows what the source is for. */
function viewOf(item: ConnectionOverviewItem): string {
  const pact = `/deals/${item.dealId}`;
  if (item.kind === 'DOCUMENT_SOURCE') return `${pact}/sources#data-room`;
  if (VERIFIED_PROVIDERS.has(item.provider)) return `${pact}/sources/verified`;
  if (item.provider === 'github' || item.provider === 'github_org' || item.provider === 'jira') return `${pact}/engineering`;
  if (item.provider === 'mcp' || item.provider === 'external-agent' || item.provider === 'billing_upload') return `${pact}/evidence`;
  return `${pact}/sources`;
}

/**
 * The Connections overview (T-202): every source on every pact the reader works on, with its trust level,
 * last sync, what it proves and the pact that uses it. In a demo organization every row is synthetic and
 * the page says so; the API enforces fixture mode, this page only reports it.
 */
export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const t = await getI18n();
  const c = t.m.connectionsOverview;
  const position = readPage(search);
  const result = await apiGet<ConnectionsOverview>(`/v1/connections-overview?${pageApiQuery(position)}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader breadcrumbs={[{ href: '/', label: c.home }, { label: c.title }]} title={c.title} description={<Glossed text={c.description} />} />
      {result.kind === 'forbidden' ? (
        <EmptyState
          title={c.forbidden}
          description={c.forbiddenDescription}
          action={
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>
              {c.home}
            </Link>
          }
        />
      ) : result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : (
        <>
          {result.data.fixtureOnly ? (
            <aside aria-label={c.demoTitle} className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
              <strong>{c.demoTitle}.</strong> {c.demoBody}
            </aside>
          ) : null}
          {result.data.total === 0 ? (
            <EmptyState title={c.emptyTitle} description={c.emptyDescription} />
          ) : (
            <>
              <Card className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium">{c.columns.source}</th>
                      <th scope="col" className="px-4 py-3 font-medium">{c.columns.trust}</th>
                      <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{c.columns.lastSync}</th>
                      <th scope="col" className="px-4 py-3 font-medium">{c.columns.proves}</th>
                      <th scope="col" className="px-4 py-3 font-medium">{c.columns.pact}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {result.data.items.map((item) => (
                      <tr key={item.id} className="align-top">
                        <td className="px-4 py-3">
                          <div className="font-medium text-foreground">{item.label}</div>
                          <div className="text-xs text-muted-foreground">{item.displayName}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <Badge variant="neutral">{c.categories[item.category as keyof typeof c.categories] ?? item.category}</Badge>
                            {item.synthetic ? <Badge variant="draft">{c.synthetic}</Badge> : <Badge variant="neutral">{c.live}</Badge>}
                            {item.verifiedSource ? <Badge variant="reviewed">{c.verified}</Badge> : null}
                            {item.status !== 'CONNECTED' ? <Badge variant="danger">{c.statuses[item.status]}</Badge> : <Badge variant="calculation">{c.statuses.CONNECTED}</Badge>}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <Badge variant="evidence">{c.trust[item.trustLevel]}</Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground" data-numeric>
                          {item.lastSyncAt ? t.dateTime(item.lastSyncAt) : c.never}
                          {item.lastSyncStatus === 'FAILED' ? <div className="text-xs text-red-700">{c.failed}</div> : null}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{c.proves[item.provider] ?? item.proves}</td>
                        <td className="px-4 py-3">
                          <Link href={viewOf(item)} className="text-primary underline-offset-4 hover:underline">
                            {t.fill(c.open, { pact: item.dealName })}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              <p className="text-xs text-muted-foreground">{c.trustNote}</p>
              <Pager label={c.pages} base="/connections" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, position, keepParams(search))} />
            </>
          )}
        </>
      )}
    </div>
  );
}
