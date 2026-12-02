import type { AnchorsView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Glossed, IconTile } from '@pactlab/ui';
import { Anchor, ExternalLink, MessageSquareQuote, Star } from 'lucide-react';
import Link from 'next/link';
import { EN, type I18n } from '../../../../lib/i18n';
import { ANCHOR_FLAG_LABELS, ORIGIN_LABELS, formatMultiple, fractionToPercentLabel } from '../../comparables/_lib/view';
import { BarChart, CHART_COLORS } from '../../_lib/charts';
import { CopyButton } from '../../_lib/copy-button';
import { addAnchor, removeAnchor } from '../[dealId]/benchmark-actions';
import { Slots } from './slots';

/** Messages for the anchor actions' outcomes. */
export const ANCHOR_OUTCOMES: Readonly<Record<string, string>> = {
  'ok-anchor': 'Anchor added. Its counter-price and talking point are below.',
  'ok-anchor-removed': 'Anchor removed.',
  'anchor-exists': 'That comparable is already an anchor.',
  'anchor-choose': 'Choose a comparable to cite.',
  'anchor-refused': 'That comparable can’t be cited — your own deals are confidential, and retired comparables are out of use.',
};

const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * Public deals the deal lead cites against the ask: the target priced at each
 * deal's multiple, the reasons a seller could dismiss it, and talking points
 * to adapt. Buyer side only; Pactlab never sends anything to the seller.
 */
export function NegotiationAnchors({ dealId, view, returnTo, t = EN }: { dealId: string; view: AnchorsView; returnTo: string; t?: I18n }) {
  const c = t.m.dealsHub.anchors;
  const priced = view.items.flatMap((item) => (item.counter ? [{ ...item, counter: item.counter }] : []));
  const points = view.items.map((item) => item.talkingPoint).filter((text): text is string => text !== null);
  const currency = view.asking?.currency ?? 'USD';

  return (
    <Card id="negotiation-anchors">
      <CardHeader className="flex flex-row flex-wrap items-start gap-3">
        <IconTile accent="rose">
          <Anchor />
        </IconTile>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <CardTitle>{c.title}</CardTitle>
          <CardDescription>
            <Glossed
              text={t.fill(c.description, { name: view.target.name })}
            />
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {view.items.length === 0 ? (
          <p className="text-sm text-slate-text">
            {c.none} {view.canEdit ? c.noneEdit : c.noneView}
          </p>
        ) : (
          <>
            {view.asking && priced.length > 0 ? (
              <BarChart
                label={c.chartLabel}
                categories={[c.askingPrice, ...priced.map((item) => item.comparable.targetName)]}
                series={[
                  {
                    name: c.price,
                    values: [view.asking.amount, ...priced.map((item) => item.counter.counterPrice.amount)],
                    colors: [CHART_COLORS.rose, ...priced.map((item) => (item.id === view.strongestId ? CHART_COLORS.teal : CHART_COLORS.indigo))],
                  },
                ]}
                currency={currency}
                height={240}
              />
            ) : null}

            <ul className="flex flex-col gap-3">
              {view.items.map((item) => (
                <li key={item.id} className="flex flex-col gap-2 rounded-2xl border border-foreground/10 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.id === view.strongestId ? <Star aria-label={c.strongest} className="h-4 w-4 fill-teal text-teal" /> : null}
                    <span className="font-bold">{item.comparable.name}</span>
                    <Badge variant={item.comparable.origin === 'SYNTHETIC' ? 'draft' : 'evidence'}>{ORIGIN_LABELS[item.comparable.origin]}</Badge>
                    {item.counter ? <span className="font-mono font-bold">{formatMultiple(item.counter.multiple)}</span> : null}
                    {item.comparable.sourceUrl ? (
                      <a href={item.comparable.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-ink hover:underline">
                        {c.source} <ExternalLink aria-hidden className="h-3 w-3" />
                      </a>
                    ) : null}
                    {view.canEdit ? (
                      <form action={removeAnchor.bind(null, dealId, item.id, returnTo)} className="ml-auto">
                        <Button type="submit" size="sm" variant="outline">
                          {c.remove}
                        </Button>
                      </form>
                    ) : null}
                  </div>
                  {item.counter ? (
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1" data-numeric>
                      <span>
                        {c.counterPrice} <b className="font-mono">{t.money(item.counter.counterPrice)}</b>
                      </span>
                      <span className={item.counter.verdict === 'BELOW' ? 'font-semibold text-teal' : 'font-semibold text-rose'}>
                        {t.fill(item.counter.verdict === 'BELOW' ? c.below : item.counter.verdict === 'ABOVE' ? c.above : c.equal, { gap: fractionToPercentLabel(item.counter.gapRatio.replace('-', '')) })}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {t.fill(c.growthNrr, { growth: fractionToPercentLabel(item.comparable.arrGrowth), nrr: fractionToPercentLabel(item.comparable.nrr) })} · {item.comparable.announcedOn ?? c.dateUnknown}
                      </span>
                    </div>
                  ) : (
                    <p className="text-muted-foreground">{c.unavailable[(item.unavailable ?? 'INVALID') as keyof typeof c.unavailable] ?? c.unavailable.INVALID}</p>
                  )}
                  {item.counter && item.counter.flags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {item.counter.flags.map((flag) => (
                        <Badge key={flag} variant={flag === 'SUPPORTS_ASK' || flag === 'SYNTHETIC' ? 'danger' : 'draft'} title={ANCHOR_FLAG_LABELS[flag]?.why}>
                          {ANCHOR_FLAG_LABELS[flag]?.label ?? flag}
                        </Badge>
                      ))}
                    </div>
                  ) : item.counter ? (
                    <Badge variant="calculation" className="self-start">
                      {c.noObjections}
                    </Badge>
                  ) : null}
                  {item.note ? <p className="text-slate-text">{t.fill(c.note, { note: item.note, name: item.addedByName ?? c.dealLead })}</p> : null}
                </li>
              ))}
            </ul>

            {points.length > 0 ? (
              <div className="flex flex-col gap-2 rounded-2xl bg-mist p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <MessageSquareQuote aria-hidden className="h-4 w-4 text-indigo-ink" />
                  <span className="font-bold">{c.talkingPoints}</span>
                  <span className="text-xs text-muted-foreground">{c.talkingNote}</span>
                  <span className="ml-auto">
                    <CopyButton text={points.map((point) => `• ${point}`).join('\n')} label={c.copyAll} />
                  </span>
                </div>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                  {points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        )}

        {view.canEdit ? (
          view.eligible.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <Slots text={c.noOthers} slots={{ add: <Link href="/comparables" className="font-semibold text-indigo-ink hover:underline">{c.addPublic}</Link> }} />
            </p>
          ) : (
            <form action={addAnchor.bind(null, dealId, returnTo)} className="grid gap-2 sm:grid-cols-[1.2fr_1.5fr_auto]">
              <select name="comparableId" required className={inputClass} defaultValue="">
                <option value="" disabled>
                  {c.choose}
                </option>
                {view.eligible.map((comparable) => (
                  <option key={comparable.id} value={comparable.id}>
                    {comparable.name} — {formatMultiple(comparable.multiple)}
                    {comparable.origin === 'SYNTHETIC' ? ` ${t.m.dealsHub.anchors.demo}` : ''}
                  </option>
                ))}
              </select>
              <input name="note" maxLength={500} placeholder={c.whyThis} className={inputClass} />
              <Button type="submit" size="sm">
                {c.add}
              </Button>
            </form>
          )
        ) : null}
        <p className="text-xs text-muted-foreground">{c.confidential}</p>
      </CardContent>
    </Card>
  );
}
