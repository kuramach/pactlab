import type { BalanceSheetView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Glossed, IconTile } from '@pactlab/ui';
import { Landmark } from 'lucide-react';
import Link from 'next/link';
import { EN, type I18n } from '../../../../../lib/i18n';
import { Slots } from '../../_lib/slots';
import { citationHref } from '../../../documents/_lib/view';
import { formatMoney } from '../../../metrics/_lib/format';
import { DonutChart, CHART_COLORS } from '../../../_lib/charts';
import { addBalanceSheetItem, reviseBalanceSheetItem, withdrawBalanceSheetItem } from './balance-sheet-actions';
import { BalanceSheetItemForm } from './balance-sheet-form';
import { KIND_LABELS, CATEGORY_LABELS, describeTerms } from './balance-sheet-form-state';
import { BalanceSheetReader } from './balance-sheet-reader';

export const BALANCE_SHEET_OUTCOMES: Readonly<Record<string, string>> = EN.m.valuation.balanceSheet.outcomes;

export { CATEGORY_LABELS, KIND_LABELS } from './balance-sheet-form-state';

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * Cash, debt and debt-like items for the deal, each a person's figure backed
 * by an exact quote from a document page. Scenarios link them in the bridge.
 */
export function BalanceSheetCard({ dealId, view, currency, t = EN }: { dealId: string; view: BalanceSheetView; currency: string; t?: I18n }) {
  const c = t.m.valuation.balanceSheet;
  const debtLike = view.items.filter((item) => item.kind === 'DEBT_LIKE');
  const totals = view.totals;
  return (
    <Card id="balance-sheet">
      <CardHeader className="flex flex-row flex-wrap items-start gap-3">
        <IconTile accent="navy">
          <Landmark />
        </IconTile>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <CardTitle>{c.title}</CardTitle>
          <CardDescription>
            <Glossed text={c.description} />
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {view.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <Slots
              text={c.empty}
              slots={{
                link: (
                  <Link href={`/deals/${dealId}/documents`} className="font-semibold text-indigo-ink hover:underline">
                    {c.documents}
                  </Link>
                ),
              }}
            />
          </p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
            <div className="flex flex-col gap-3">
              {totals ? (
                <dl className="grid grid-cols-3 gap-2 text-sm" data-numeric>
                  {(
                    [
                      [c.cash, totals.cash],
                      [c.debt, totals.debt],
                      [c.debtLike, totals.debtLike],
                    ] as const
                  ).map(([label, amount]) => (
                    <div key={label} className="rounded-xl bg-mist p-3">
                      <dt className="text-xs font-bold uppercase tracking-wide text-slate-text">{label}</dt>
                      <dd className="font-mono text-sm font-bold">{formatMoney({ amount, currency: totals.currency })}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {debtLike.length > 0 ? (
                <DonutChart
                  label={c.debtLikeChart}
                  slices={debtLike.map((item, index) => ({
                    name: item.label,
                    value: Number(item.amount),
                    color: [CHART_COLORS.amber, CHART_COLORS.rose, CHART_COLORS.indigo, CHART_COLORS.teal, CHART_COLORS.navy][index % 5],
                  }))}
                  centerLabel={c.debtLike}
                  height={220}
                />
              ) : null}
            </div>
            <ul className="flex flex-col gap-3">
              {view.items.map((item) => (
                <li key={item.id} className="flex flex-col gap-2 rounded-2xl border border-foreground/10 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={item.kind === 'CASH' ? 'calculation' : item.kind === 'DEBT' ? 'danger' : 'draft'}>{KIND_LABELS[item.kind]}</Badge>
                    <span className="font-bold">{item.label}</span>
                    <span className="text-xs text-muted-foreground">{CATEGORY_LABELS[item.category]}</span>
                    <span className="ml-auto font-mono font-bold">{formatMoney({ amount: item.amount, currency: item.currency })}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Link href={citationHref(dealId, item.citation)}>
                      <Badge variant={item.citationValid ? 'evidence' : 'danger'}>
                        {t.fill(c.page, { name: item.citation.documentName ?? c.document, page: item.citation.pageNumber })}
                        {item.citationValid ? '' : c.sourceUnavailable}
                      </Badge>
                    </Link>
                    <span className="text-muted-foreground">“{item.citation.quote}”</span>
                  </div>
                  {item.kind === 'DEBT' && describeTerms(item.terms) ? (
                    <div className="text-xs">
                      <span className="font-semibold">{c.terms}</span> {describeTerms(item.terms)}
                      {item.terms.covenantNote ? <span className="text-muted-foreground">{t.fill(c.covenants, { note: item.terms.covenantNote })}</span> : null}
                    </div>
                  ) : null}
                  <div className="text-xs text-muted-foreground">
                    {t.fill(c.asOf, { date: item.asOf, version: item.version, name: item.updatedByName ?? c.teamMember })}
                    {item.history.length > 1 ? ` · ${item.history.map((entry) => `v${entry.version}: ${entry.reason}`).join(' · ')}` : ''}
                  </div>
                  {view.canEdit ? (
                    <details className="text-sm">
                      <summary className="cursor-pointer font-semibold text-indigo-ink">{c.reviseOrWithdraw}</summary>
                      <BalanceSheetItemForm
                        action={reviseBalanceSheetItem.bind(null, dealId, item.id)}
                        dealId={dealId}
                        documents={view.documents}
                        currency={currency}
                        item={item}
                        submitLabel={c.saveRevision}
                        copy={t.m.valuation.balanceSheetForm}
                        clock={t.clock}
                      />
                      <form action={withdrawBalanceSheetItem.bind(null, dealId, item.id)} className="mt-3 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="expectedVersion" value={item.version} />
                        <input name="reason" required minLength={3} placeholder={c.withdrawReason} className={`${inputClass} max-w-sm`} />
                        <Button type="submit" size="sm" variant="outline">
                          {c.withdraw}
                        </Button>
                      </form>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}

        {view.canEdit ? (
          view.documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">{c.uploadFirst}</p>
          ) : (
            <>
            <BalanceSheetReader dealId={dealId} documents={view.documents} currency={currency} copy={t.m.valuation.balanceSheetReader} clock={t.clock} />
            {view.documentsTotal > view.documents.length ? (
              <p className="text-xs text-muted-foreground">
                <Slots
                  text={t.fill(c.readerLimit, { others: view.documents.length - view.documents.filter((document) => document.category === 'BALANCE_SHEET').length, total: view.documentsTotal })}
                  slots={{
                    link: (
                      <Link href={`/deals/${dealId}/documents`} className="underline">
                        {c.documents}
                      </Link>
                    ),
                  }}
                />
              </p>
            ) : null}
            <details className="rounded-2xl border border-dashed border-foreground/20 p-4">
              <summary className="cursor-pointer text-sm font-bold text-indigo-ink">{c.addByHand}</summary>
              <BalanceSheetItemForm
                action={addBalanceSheetItem.bind(null, dealId)}
                dealId={dealId}
                documents={view.documents}
                currency={currency}
                submitLabel={c.recordItem}
                copy={t.m.valuation.balanceSheetForm}
                        clock={t.clock}
              />
            </details>
            </>
          )
        ) : null}
      </CardContent>
    </Card>
  );
}
