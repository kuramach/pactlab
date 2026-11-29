import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from '@pactlab/ui';
import type { Page } from '@pactlab/contracts';
import Link from 'next/link';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../../../_components/pager';
import { notFound } from 'next/navigation';
import { formatMoney } from '../../../metrics/_lib/format';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { isUuidParam } from '../../_lib/filters';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { decideSuggestion } from './actions';
import { STATUS_LOOK, type SuggestionView } from './labels';
import { formatDateTime } from '@pactlab/domain';

export const dynamic = 'force-dynamic';

/** Suggestions from connected AI apps (T-084b): nothing changes until a person here approves one. */
export default async function SuggestionsPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.suggestions;
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const search = await searchParams;
  const outcome = search['outcome'];
  // Newest first, a page at a time (T-126).
  const position = readPage(search);
  const result = await apiGet<Page<SuggestionView> & { connectable: boolean }>(`/v1/deals/${dealId}/agent-proposals?${pageApiQuery(position)}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const open = result.data.items.filter((item) => item.status === 'PENDING' || item.status === 'FAILED');
  const decided = result.data.items.filter((item) => item.status !== 'PENDING' && item.status !== 'FAILED');

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">
          {c.intro}
        </p>
      </div>
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />

      {open.length === 0 ? (
        <EmptyState
          title={c.empty.title}
          description={
            result.data.connectable ? c.empty.connectable : c.empty.off
          }
        />
      ) : (
        <ul className="flex flex-col gap-3" aria-label={c.waitingAria}>
          {open.map((item) => (
            <li key={item.id}>
              <Suggestion dealId={dealId} item={item} t={t} />
            </li>
          ))}
        </ul>
      )}

      {decided.length > 0 ? (
        <section className="flex flex-col gap-2" aria-label={c.decided}>
          <h3 className="text-sm font-semibold">{c.decided}</h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {decided.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>
                  <Summary item={item} t={t} /> <span className="text-xs text-muted-foreground">· {item.clientName}</span>
                  {item.decisionNote ? <span className="block text-xs text-muted-foreground">“{item.decisionNote}”</span> : null}
                </span>
                <Badge variant={STATUS_LOOK[item.status].variant}>{t.m.suggestions.status[item.status]}</Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Pager label={c.pagerLabel} base={`/deals/${dealId}/suggestions`} links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, position, keepParams(search))} />
    </div>
  );
}

function Summary({ item, t }: { item: SuggestionView; t: I18n }) {
  const c = t.m.suggestions.summary;
  const detail = item.detail;
  if (!detail) return <span>{c.unreadable}</span>;
  if (detail.kind === 'TERM') {
    const [before = '', after = ''] = c.term.split('{finding}');
    return (
      <span>
        {t.fill(before, { lever: t.m.suggestions.levers[detail.lever] })}
        <span className="font-medium">{detail.findingTitle}</span>
        {t.fill(after, { lever: t.m.suggestions.levers[detail.lever] })}
      </span>
    );
  }
  return <span>{t.fill(c.request, { items: detail.items.map((entry) => entry.label).join(', ') })}</span>;
}

function Suggestion({ dealId, item, t }: { dealId: string; item: SuggestionView; t: I18n }) {
  const c = t.m.suggestions.card;
  const detail = item.detail;
  const approvable = detail !== null && (detail.kind !== 'TERM' || detail.amount !== null);
  return (
    <Card>
      <CardHeader className="gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">
            <Summary item={item} t={t} />
          </CardTitle>
          <Badge variant={STATUS_LOOK[item.status].variant}>{t.m.suggestions.status[item.status]}</Badge>
        </div>
        <CardDescription>
          {t.fill(c.from, { client: item.clientName, when: formatDateTime(item.createdAt) })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {item.problem ? (
          <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
            {item.problem}
          </p>
        ) : null}
        {detail?.kind === 'TERM' ? (
          <p>
            {c.termLead.split('{lever}')[0]}
            <b>{t.inText(t.m.suggestions.levers[detail.lever])}</b>
            {c.termLead.split('{lever}')[1]?.split('{amount}')[0]}
            <b className="font-mono">{formatMoney(detail.amount)}</b>
            {c.termLead.split('{amount}')[1]?.split('{link}')[0]}
            <Link className="underline" href={`/deals/${dealId}/findings/${detail.findingId}`}>{c.openFinding}</Link>
            {detail.amount === null ? <span className="block text-muted-foreground">{c.notPriced}</span> : null}
          </p>
        ) : detail?.kind === 'DOCUMENT_REQUEST' ? (
          <p>
            {t.fill(c.requestLead, { items: detail.items.map((entry) => entry.label).join(', ') })}
            {detail.note ? <span className="block text-muted-foreground">{t.fill(c.note, { note: detail.note })}</span> : null}
          </p>
        ) : null}
        {item.rationale ? (
          <blockquote className="border-l-2 border-border pl-3 text-muted-foreground">
            <span className="sr-only">{c.reasoning}</span>
            {item.rationale}
          </blockquote>
        ) : null}
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex flex-1 flex-col gap-1 text-xs font-medium">
            {c.noteToApp}
            <input name="note" maxLength={2000} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
          </label>
          <div className="flex gap-2">
            {approvable ? (
              <Button type="submit" size="sm" formAction={decideSuggestion.bind(null, dealId, item.id, 'APPROVE')}>
                {item.status === 'FAILED' ? c.tryAgain : c.approve}
              </Button>
            ) : null}
            <Button type="submit" size="sm" variant="outline" formAction={decideSuggestion.bind(null, dealId, item.id, 'REJECT')}>
              {c.reject}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
