import type { GuidanceFigureView, SellerSourceView, SellerView } from '@pactlab/contracts';
import { PACK_SECTIONS, SELLER_POSTURES } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from '@pactlab/ui';
import { Scale } from 'lucide-react';
import Link from 'next/link';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { chooseMove, draftPack, editPack, runGuidance, setPosture } from './actions';

export const dynamic = 'force-dynamic';

const SUPPORT_VARIANT = { EVIDENCE: 'calculation', CLAIM: 'draft' } as const satisfies Record<GuidanceFigureView['support'], 'calculation' | 'draft'>;
const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * Seller success (T-196): on a pact the seller holds, the price guidance from the seller's own runs,
 * the posture and its price moves, the proposed terms and the justification pack. Seller-confidential:
 * bidders never see this tab.
 */
export default async function SellerPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const s = t.m.seller;
  const { dealId } = await params;
  const outcome = (await searchParams)['outcome'];
  const result = await apiGet<SellerView>(`/v1/deals/${dealId}/seller`);
  if (result.kind === 'forbidden' || result.kind === 'not-found') return <EmptyState title={s.notAvailable.title} description={s.notAvailable.description} />;
  if (result.kind !== 'ok') return <ApiState result={result} t={t} />;
  const view = result.data;
  const when = (iso: string) => t.fill(s.utc, { when: iso.replace('T', ' ').slice(0, 16) });
  const amount = (figure: GuidanceFigureView) => (figure.unit === 'MONEY' && figure.currency ? t.money({ amount: figure.value, currency: figure.currency }) : t.number(figure.value));
  const sourceLink = (source: SellerSourceView) => (source.documentId ? `/deals/${dealId}/documents` : source.evidenceItemIds[0] ? `/deals/${dealId}/evidence/${source.evidenceItemIds[0]}` : null);
  const sources = (list: readonly SellerSourceView[]) =>
    list.map((source, index) => {
      const href = sourceLink(source);
      return (
        <span key={`${source.label}:${index}`}>
          {index > 0 ? '; ' : ''}
          {href ? (
            <Link className="underline" href={href}>
              {source.label}
            </Link>
          ) : (
            source.label
          )}
        </span>
      );
    });
  const figure = (entry: GuidanceFigureView, all: readonly GuidanceFigureView[]) => (
    <li key={entry.key} className="flex flex-col gap-1 border-b border-border pb-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={SUPPORT_VARIANT[entry.support]}>{s.support[entry.support]}</Badge>
        <span className="font-medium">{entry.label}</span>
        <span className="tabular-nums">{amount(entry)}</span>
      </div>
      <p className="text-muted-foreground">{entry.note}</p>
      {entry.sources.length > 0 ? (
        <p className="text-muted-foreground">
          {s.range.sources}
          {sources(entry.sources)}
        </p>
      ) : null}
      {entry.restsOn.length > 0 ? (
        <p className="text-muted-foreground">
          {s.range.restsOn}
          {entry.restsOn.map((key) => all.find((other) => other.key === key)?.label ?? key).join('; ')}
        </p>
      ) : null}
      {entry.support === 'CLAIM' && entry.sources.length === 0 && entry.restsOn.length === 0 ? <p className="text-muted-foreground">{s.range.noSources}</p> : null}
    </li>
  );
  const guidance = view.guidance;
  const all = guidance ? [...guidance.inputs, guidance.top, guidance.floor, guidance.midpoint] : [];
  const posture = view.posture?.posture ?? null;

  return (
    <div className="flex flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={s.outcomes} t={t} />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start gap-3">
          <Scale aria-hidden className="mt-0.5 h-5 w-5 text-indigo-ink" />
          <div className="mr-auto flex flex-col gap-1">
            <CardTitle>{s.header.title}</CardTitle>
            <CardDescription>
              {s.header.description} {s.header.buyerNever}
            </CardDescription>
          </div>
          {view.canEdit ? (
            <form action={runGuidance.bind(null, dealId)}>
              <Button type="submit">{view.run ? s.header.rerun : s.header.run}</Button>
            </form>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>{view.run ? t.fill(s.header.lastRun, { when: when(view.run.runAt), name: view.run.runByName ?? '', count: t.number(String(view.run.derivedFrom.length)) }) : s.header.never}</p>
          {view.run?.stale ? (
            <p role="status" className="w-fit rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">
              {s.header.stale}
            </p>
          ) : null}
          {view.unavailable && view.unavailable !== 'NOT_RUN' ? <p>{s.unavailable[view.unavailable]}</p> : null}
        </CardContent>
      </Card>

      {guidance ? (
        <Card>
          <CardHeader>
            <CardTitle>{s.range.title}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <ul className="flex flex-col gap-3">{[guidance.recommended, guidance.top, guidance.midpoint, guidance.floor].map((entry) => figure(entry, all))}</ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{s.posture.title}</CardTitle>
          <CardDescription>{s.posture.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>{view.posture ? t.fill(s.posture.current, { name: view.posture.setByName ?? '', when: when(view.posture.setAt) }) : s.posture.none}</p>
          {view.canEdit ? (
            <form action={setPosture.bind(null, dealId)} className="flex flex-col gap-2">
              <fieldset className="flex flex-col gap-2">
                <legend className="font-medium">{s.posture.label}</legend>
                {SELLER_POSTURES.map((option) => (
                  <label key={option} className="flex items-start gap-2">
                    <input type="radio" name="posture" value={option} defaultChecked={(posture ?? 'MAXIMIZE_PRICE') === option} className="mt-1" />
                    <span>
                      <span className="font-medium">{s.posture.labels[option]}</span> <span className="text-muted-foreground">{s.posture.hints[option]}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <Button type="submit" variant="outline" size="sm" className="w-fit">
                {s.posture.save}
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.moves.title}</CardTitle>
          <CardDescription>{s.moves.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {posture !== 'SELL_FAST' ? <p>{s.moves.notFast}</p> : view.moves.length === 0 ? <p>{guidance ? s.moves.empty : s.pack.needsGuidance}</p> : null}
          <ul className="flex flex-col gap-3">
            {view.moves.map((move) => (
              <li key={move.key} className="flex flex-col gap-1 border-b border-border pb-3 last:border-b-0">
                <span className="font-medium">{move.label}</span>
                <p>
                  {s.moves.buys}
                  {move.buys}
                </p>
                <p className="tabular-nums">
                  {s.moves.concession}
                  {amount(move.concession)} · {s.moves.price}
                  {amount(move.price)}
                </p>
                {view.canEdit ? (
                  <form action={chooseMove.bind(null, dealId)}>
                    <input type="hidden" name="moveKey" value={move.key} />
                    <Button type="submit" variant="outline" size="sm">
                      {s.moves.choose}
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          {view.position ? (
            <div className="flex flex-col gap-2 rounded-md border border-border p-3">
              <span className="font-medium">{s.position.title}</span>
              <p className="text-muted-foreground">
                {s.position.description}{' '}
                {t.fill(s.position.stamped, { version: view.position.version, posture: s.posture.labels[view.position.posture], move: view.moves.find((move) => move.key === view.position?.moveKey)?.label ?? view.position.moveKey, name: view.position.createdByName ?? '', when: when(view.position.createdAt) })}
              </p>
              <ul className="flex flex-col gap-1">
                {view.position.terms.map((term) => (
                  <li key={term.lever}>
                    <span className="font-medium">{s.position.levers[term.lever]}</span>
                    {term.lever === 'ASKING_PRICE' && term.value && term.currency ? `: ${t.money({ amount: term.value, currency: term.currency })}` : term.lever === 'EXCLUSIVITY_DAYS' && term.value ? `: ${t.fill(s.position.days, { days: term.value })}` : ''} <span className="text-muted-foreground">{term.note}</span>
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground">
                {s.position.bridge}: {view.position.bridge.map((line) => `${line.label} ${t.money(line.amount)}`).join(' · ')}
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground">{s.position.none}</p>
          )}
        </CardContent>
      </Card>

      {guidance ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{s.pushback.title}</CardTitle>
              <CardDescription>{s.pushback.description}</CardDescription>
            </CardHeader>
            <CardContent className="text-sm">
              {guidance.pushback.length === 0 ? <p>{s.pushback.empty}</p> : null}
              <ul className="flex flex-col gap-3">
                {guidance.pushback.map((point) => (
                  <li key={point.findingId} className="flex flex-col gap-1 border-b border-border pb-3 last:border-b-0">
                    <Link className="w-fit font-medium underline" href={`/deals/${dealId}/findings/${point.findingId}`}>
                      {point.title}
                    </Link>
                    {point.exposure ? (
                      <p className="tabular-nums">
                        {s.pushback.exposure}
                        {amount(point.exposure)} <Badge variant={SUPPORT_VARIANT[point.exposure.support]}>{s.support[point.exposure.support]}</Badge>
                      </p>
                    ) : null}
                    <p>
                      <span className="font-medium">{s.pushback.responses[point.response.kind]}: </span>
                      {point.response.text}
                    </p>
                    {point.response.sources.length > 0 ? (
                      <p className="text-muted-foreground">
                        {s.range.sources}
                        {sources(point.response.sources)}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{s.inputs.title}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              <ul className="flex flex-col gap-3">{guidance.inputs.map((entry) => figure(entry, all))}</ul>
              <div className="flex flex-col gap-1">
                <span className="font-medium">{s.strengths.title}</span>
                {guidance.strengths.length === 0 ? <p>{s.strengths.empty}</p> : null}
                <ul className="flex flex-col gap-1">
                  {guidance.strengths.map((strength) => (
                    <li key={strength.id}>
                      {strength.title} <span className="text-muted-foreground">{sources(strength.sources)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start gap-3">
          <div className="mr-auto flex flex-col gap-1">
            <CardTitle>{s.pack.title}</CardTitle>
            <CardDescription>{s.pack.description}</CardDescription>
          </div>
          {view.canEdit && guidance ? (
            <form action={draftPack.bind(null, dealId)}>
              <Button type="submit" variant="outline">
                {view.pack ? s.pack.redraft : s.pack.draft}
              </Button>
            </form>
          ) : null}
          {view.pack ? (
            <a className="text-sm font-semibold text-indigo-ink underline" href={`/deals/${dealId}/seller/pack`}>
              {s.pack.export}
            </a>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {!view.pack ? <p>{guidance ? s.pack.none : s.pack.needsGuidance}</p> : null}
          {view.pack ? (
            <form action={editPack.bind(null, dealId)} className="flex flex-col gap-4">
              <p className="text-muted-foreground">{t.fill(s.pack.version, { version: view.pack.version, name: view.pack.createdByName ?? '', when: when(view.pack.createdAt) })}</p>
              <input type="hidden" name="expectedVersion" value={view.pack.version} />
              {PACK_SECTIONS.map((section) => {
                const lines = view.pack?.items.filter((item) => item.section === section) ?? [];
                if (lines.length === 0) return null;
                return (
                  <fieldset key={section} className="flex flex-col gap-3">
                    <legend className="font-medium">{s.pack.sections[section]}</legend>
                    {lines.map((item) => (
                      <div key={item.key} className="flex flex-col gap-1">
                        <label className="flex flex-col gap-1">
                          <span className="sr-only">{s.pack.lineLabel}</span>
                          <textarea name={`text:${item.key}`} defaultValue={item.text} rows={2} maxLength={600} className={field} />
                        </label>
                        {item.support === 'EVIDENCE' ? (
                          <p className="text-muted-foreground">
                            {s.pack.source}
                            {sources(item.sources)}
                          </p>
                        ) : (
                          <p className="font-medium text-amber-950">{item.citationRemoved ? s.pack.citationRemoved : s.pack.claim}</p>
                        )}
                        <label className="flex items-center gap-2 text-muted-foreground">
                          <input type="checkbox" name={`remove:${item.key}`} />
                          {s.pack.remove}
                        </label>
                      </div>
                    ))}
                  </fieldset>
                );
              })}
              <label className="flex flex-col gap-1 font-medium">
                {s.pack.addSection}
                <select name="ownSection" className={field} defaultValue="STRENGTH">
                  {PACK_SECTIONS.map((section) => (
                    <option key={section} value={section}>
                      {s.pack.sections[section]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {s.pack.addText}
                <textarea name="ownText" rows={2} maxLength={600} className={field} />
              </label>
              {view.canEdit ? (
                <Button type="submit" variant="outline" size="sm" className="w-fit">
                  {s.pack.save}
                </Button>
              ) : null}
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
