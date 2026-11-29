import { DEAL_PHASE_LABELS, DEAL_PHASES, type DealPhase } from '@pactlab/domain';
import { Badge, Button, buttonVariants, Card, EmptyState, IconTile, PageHeader } from '@pactlab/ui';
import { ArrowRight, Building2, Plus } from 'lucide-react';
import Link from 'next/link';
import { keepParams, Pager, pagerLinks, readPage } from '../../_components/pager';
import { DeleteDealButton } from './delete-deal-button';
import { dealsApi, type DealListItem } from './_lib/api';
import { DEAL_TYPE_LABELS, partyLabel, STAGE_LABELS } from './_lib/labels';
import { EmptyMarkIcon } from './_lib/empty-marks';
import { ApiState } from './_lib/states';
import { getI18n } from '../../../lib/i18n/server';
import { getSessionContext } from '../../../lib/session';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

function StartPactLink({ label }: { label: string }) {
  return (
    <Link href="/pacts/new" className={buttonVariants()}>
      <Plus aria-hidden className="h-4 w-4" />
      {label}
    </Link>
  );
}

/** "Buyer → Seller" when the deal was started as a Pact; otherwise the target name. */
function partiesLine(deal: DealListItem): string {
  const buyer = deal.parties?.find((party) => party.role === 'BUYER');
  const seller = deal.parties?.find((party) => party.role === 'SELLER');
  return buyer && seller ? `${partyLabel(buyer)} → ${partyLabel(seller)}` : deal.targetName;
}

export default async function DealsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Guests on another organization's pacts never start one there (ADR 0014; the API refuses too).
  const t = await getI18n();
  const c = t.m.dealsHub.list;
  const session = await getSessionContext();
  const guest = session.kind === 'signed-in' && session.guest;
  const params = await searchParams;
  const phaseParam = params['phase'];
  const phase = typeof phaseParam === 'string' && (DEAL_PHASES as readonly string[]).includes(phaseParam) ? (phaseParam as DealPhase) : null;
  // Search by pact name or target (batch 2); kept in the address so it can be bookmarked.
  const query = typeof params['q'] === 'string' ? params['q'].trim().slice(0, 200) : '';
  const position = readPage(params);
  const listed = await dealsApi.list({ ...(query ? { q: query } : {}), ...(phase ? { phase } : {}), ...(position.cursor ? { cursor: position.cursor } : {}) });
  const href = (next: { phase?: DealPhase | null; q?: string }) => {
    const search = new URLSearchParams();
    const nextPhase = next.phase === undefined ? phase : next.phase;
    const nextQuery = next.q === undefined ? query : next.q;
    if (nextPhase) search.set('phase', nextPhase);
    if (nextQuery) search.set('q', nextQuery);
    return search.size ? `/deals?${search}` : '/deals';
  };
  // The phase filter and search run in the database, across every page (T-126).
  const result = listed;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        tone="navy"
        breadcrumbs={[{ href: '/', label: c.home }, { label: c.title }]}
        title={c.title}
        description={c.description}
        actions={guest ? undefined : <StartPactLink label={c.startPact} />}
      />
      <form action="/deals" role="search" className="flex flex-wrap items-center gap-2">
        {phase ? <input type="hidden" name="phase" value={phase} /> : null}
        <label className="sr-only" htmlFor="deal-search">
          {c.searchLabel}
        </label>
        <input
          id="deal-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder={c.searchLabel}
          maxLength={200}
          className="w-full max-w-sm rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <Button type="submit" size="sm" variant="outline">
          {c.search}
        </Button>
        {query ? (
          <Link href={href({ q: '' })} className="text-sm font-semibold text-indigo-ink underline-offset-4 hover:underline">
            {c.clear}
          </Link>
        ) : null}
      </form>
      <nav aria-label={c.filterByPhase} className="flex flex-wrap gap-2 text-sm">
        {[null, ...DEAL_PHASES].map((option) => (
          <Link
            key={option ?? 'all'}
            href={href({ phase: option })}
            aria-current={option === phase ? 'page' : undefined}
            className={`rounded-full border px-3 py-1 ${option === phase ? 'border-indigo-ink bg-muted font-semibold' : 'border-border text-muted-foreground'}`}
          >
            {option ? DEAL_PHASE_LABELS[option] : c.allPhases}
          </Link>
        ))}
      </nav>
      {result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : result.data.items.length === 0 && (query || phase) ? (
        <EmptyState
          title={query ? t.fill(c.noMatch, { query }) : c.noInPhase}
          description={c.tryAnother}
          action={
            <Link href="/deals" className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
              {c.clear}
            </Link>
          }
        />
      ) : result.data.items.length === 0 ? (
        <EmptyState
          icon={<EmptyMarkIcon name="deals" />}
          title={c.noDeals}
          description={c.noDealsDescription}
          action={guest ? undefined : <StartPactLink label={c.startPact} />}
        />
      ) : (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">{c.columns.deal}</th>
                <th scope="col" className="hidden px-4 py-3 text-right font-medium lg:table-cell">{c.columns.askingPrice}</th>
                <th scope="col" className="hidden px-4 py-3 font-medium md:table-cell">{c.columns.type}</th>
                <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">{c.columns.phaseStage}</th>
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">{c.columns.open}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {result.data.items.map((deal) => (
                <tr key={deal.id} className="group hover:bg-muted/60">
                  <td className="px-4 py-3">
                    <Link href={`/deals/${deal.id}`} className="flex items-center gap-3">
                      <IconTile accent="navy" className="h-10 w-10">
                        <Building2 />
                      </IconTile>
                      <span className="flex flex-col">
                        <span className="font-bold group-hover:text-indigo-ink">{deal.name}</span>
                        <span className="text-muted-foreground">{partiesLine(deal)}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="hidden px-4 py-3 text-right font-mono lg:table-cell" data-numeric>
                    {deal.askingPrice ? t.money({ amount: deal.askingPrice.amount, currency: deal.askingPrice.currency }) : '—'}
                  </td>
                  <td className="hidden px-4 py-3 md:table-cell">
                    <Badge>{DEAL_TYPE_LABELS[deal.transactionType] ?? deal.transactionType}</Badge>
                  </td>
                  <td className="hidden px-4 py-3 sm:table-cell">
                    <span className="font-medium">{DEAL_PHASE_LABELS[deal.phase]}</span>
                    <span className="block text-xs text-muted-foreground">
                      {STAGE_LABELS[deal.stage] ?? deal.stage}
                      {deal.status === 'ARCHIVED' ? ` · ${c.archived}` : ''}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="inline-flex items-center gap-3">
                      {deal.myRole === 'DEAL_LEAD' ? <DeleteDealButton dealId={deal.id} dealName={deal.name} copy={t.m.dealsHub.delete} /> : null}
                      <Link href={`/deals/${deal.id}`} aria-label={t.fill(c.openDeal, { name: deal.name })} className="inline-flex">
                        <ArrowRight aria-hidden className="h-4 w-4 text-muted-foreground group-hover:text-indigo-ink" />
                      </Link>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager label={c.pages} base="/deals" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, position, keepParams(params))} />
        </Card>
      )}
    </div>
  );
}
