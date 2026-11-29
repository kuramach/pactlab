import type { ClosingChecklistItemView, ConfirmationFigureView, ConfirmationSourceView, ConfirmationView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from '@pactlab/ui';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { runConfirmation, waiveItem, withdrawWaiver } from './actions';

export const dynamic = 'force-dynamic';

const STATUS_VARIANT = { CONFIRMED: 'calculation', INCONSISTENT: 'danger', UNCONFIRMED: 'draft' } as const satisfies Record<ConfirmationFigureView['status'], 'calculation' | 'danger' | 'draft'>;
const ITEM_VARIANT = { CONFIRMED: 'calculation', WAIVED: 'reviewed', OPEN: 'draft' } as const satisfies Record<ClosingChecklistItemView['state'], 'calculation' | 'reviewed' | 'draft'>;
const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * Buyer protection at close (T-197): every material figure the valuation and the bridge rely on,
 * confirmed, inconsistent or unconfirmed with the documents compared; the integrity signals; and the
 * closing checklist, where an item completes on its evidence or on the deal lead's recorded waiver.
 * Buyer-confidential: the seller never sees this tab.
 */
export default async function ConfirmationPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.confirmation;
  const { dealId } = await params;
  const outcome = (await searchParams)['outcome'];
  const result = await apiGet<ConfirmationView>(`/v1/deals/${dealId}/confirmation`);
  if (result.kind === 'forbidden') return <EmptyState title={c.notAvailable.title} description={c.notAvailable.description} />;
  if (result.kind !== 'ok') return <ApiState result={result} t={t} />;
  const view = result.data;
  const when = (iso: string) => t.fill(c.utc, { when: iso.replace('T', ' ').slice(0, 16) });
  const sourceText = (source: ConfirmationSourceView) => source.label;
  // The documents library holds each file; the label names the page compared.
  const sourceLink = (source: ConfirmationSourceView) => (source.documentId ? `/deals/${dealId}/documents` : source.evidenceItemIds[0] ? `/deals/${dealId}/evidence/${source.evidenceItemIds[0]}` : null);

  return (
    <div className="flex flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start gap-3">
          <ShieldCheck aria-hidden className="mt-0.5 h-5 w-5 text-indigo-ink" />
          <div className="mr-auto flex flex-col gap-1">
            <CardTitle>{c.header.title}</CardTitle>
            <CardDescription>
              {c.header.description} {c.header.sellerNever}
            </CardDescription>
          </div>
          {view.canRun ? (
            <form action={runConfirmation.bind(null, dealId)}>
              <Button type="submit">{view.run ? c.header.rerun : c.header.run}</Button>
            </form>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>{view.run ? t.fill(c.header.lastRun, { when: when(view.run.runAt), name: view.run.runByName ?? '' }) : c.header.never}</p>
          {view.run?.stale ? (
            <p role="status" className="w-fit rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">
              {c.header.stale}
            </p>
          ) : null}
          {view.run ? (
            <dl className="flex flex-wrap gap-4">
              {(['confirmed', 'inconsistent', 'unconfirmed', 'open', 'waived'] as const).map((key) => (
                <div key={key} className="flex flex-col">
                  <dt className="text-muted-foreground">{c.summary[key]}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{t.number(String(view.summary[key]))}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{c.figures.title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {view.figures.length === 0 ? <p>{c.figures.empty}</p> : null}
          <ul className="flex flex-col gap-3">
            {view.figures.map((figure) => (
              <li key={figure.key} className="flex flex-col gap-1 border-b border-border pb-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={STATUS_VARIANT[figure.status]}>{c.statuses[figure.status]}</Badge>
                  <Badge>{c.kinds[figure.kind]}</Badge>
                  {figure.handSourced ? <Badge variant="draft">{c.figures.handSourced}</Badge> : null}
                  <span className="font-medium">{figure.label}</span>
                  {figure.value && figure.currency ? <span className="tabular-nums">{t.money({ amount: figure.value, currency: figure.currency })}</span> : null}
                </div>
                <p>{figure.reason}</p>
                {figure.footingNote && figure.status === 'INCONSISTENT' ? <p className="text-muted-foreground">{figure.footingNote}</p> : null}
                <p className="text-muted-foreground">
                  {figure.sources.length === 0 ? c.figures.noSources : c.figures.compared}
                  {figure.sources.map((source, index) => {
                    const href = sourceLink(source);
                    return (
                      <span key={`${source.label}:${index}`}>
                        {index > 0 ? '; ' : ''}
                        {href ? (
                          <Link className="underline" href={href}>
                            {sourceText(source)}
                          </Link>
                        ) : (
                          sourceText(source)
                        )}
                      </span>
                    );
                  })}
                </p>
                {figure.integrity.length > 0 ? <p className="text-muted-foreground">{figure.integrity.map((signal) => c.signals[signal]).join('; ')}</p> : null}
                {figure.findingId ? (
                  <Link className="w-fit text-indigo-ink underline" href={`/deals/${dealId}/findings/${figure.findingId}`}>
                    {c.figures.finding}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{c.integrity.title}</CardTitle>
          <CardDescription>{c.integrity.description}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {view.integrity.length === 0 ? (
            <p>{c.integrity.empty}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {view.integrity.map((signal, index) => (
                <li key={`${signal.signal}:${signal.documentId}:${index}`} className="flex flex-col">
                  <span className="font-medium">
                    {c.signals[signal.signal]}:{' '}
                    <Link className="underline" href={`/deals/${dealId}/documents`}>
                      {signal.documentName}
                      {signal.pageNumber ? `, ${t.fill(c.figures.pageOf, { page: signal.pageNumber })}` : ''}
                    </Link>
                    {signal.otherDocumentName ? ` ${t.fill(c.integrity.with, { name: signal.otherDocumentName })}` : ''}
                  </span>
                  <span className="text-muted-foreground">{signal.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{c.checklist.title}</CardTitle>
          <CardDescription>{c.checklist.description}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {view.checklist.length === 0 ? <p>{c.checklist.empty}</p> : null}
          <ul className="flex flex-col gap-3">
            {view.checklist.map((item) => (
              <li key={item.key} className="flex flex-col gap-2 border-b border-border pb-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={ITEM_VARIANT[item.state]}>{c.itemStates[item.state]}</Badge>
                  <Badge>{c.itemKinds[item.kind]}</Badge>
                  <span className="font-medium">{item.title}</span>
                </div>
                <p className="text-muted-foreground">
                  {item.confirms} {item.reason}
                </p>
                {item.evidence.length > 0 ? (
                  <p className="text-muted-foreground">
                    {c.checklist.evidence}
                    {item.evidence.map((source) => source.label).join('; ')}
                  </p>
                ) : null}
                {item.waiver ? <p>{t.fill(c.checklist.waivedBy, { name: item.waiver.byName, when: when(item.waiver.at), reason: item.waiver.reason })}</p> : null}
                {item.canWaive && item.state === 'OPEN' ? (
                  <form action={waiveItem.bind(null, dealId)} className="flex flex-col gap-2">
                    <input type="hidden" name="itemKey" value={item.key} />
                    <label className="flex flex-col gap-1 font-medium">
                      {c.checklist.waiveLabel}
                      <textarea name="reason" required minLength={10} maxLength={1000} rows={2} className={field} />
                    </label>
                    <Button type="submit" variant="outline" size="sm" className="w-fit">
                      {c.checklist.waive}
                    </Button>
                  </form>
                ) : null}
                {item.canWaive && item.state === 'WAIVED' ? (
                  <form action={withdrawWaiver.bind(null, dealId)}>
                    <input type="hidden" name="itemKey" value={item.key} />
                    <Button type="submit" variant="ghost" size="sm">
                      {c.checklist.withdraw}
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
