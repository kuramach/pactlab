import type { ForesightLineView, ForesightView } from '@pactlab/contracts';
import { AiBadge, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LineChart } from '../../../_lib/charts';
import { formatMoney } from '../../../metrics/_lib/format';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { isUuidParam } from '../../_lib/filters';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { saveScenario } from './actions';
import { ForecastsSection } from './forecasts';
import { AskForesight } from './ask-foresight';
import { fractionToPercent } from './format';

export const dynamic = 'force-dynamic';

const inputClass = 'rounded-md border border-border bg-background px-2 py-1 text-sm';

type Posture = ForesightView['posture'];

/** The cited posture signals behind the government-posture trend: one record, kept on the Regulatory screen. */
function PostureEvidence({ dealId, posture, t }: { dealId: string; posture: Posture; t: I18n }) {
  const { summary } = posture;
  const c = t.m.foresight.evidence;
  return (
    <span className="mt-1 block text-xs">
      {t.fill(c.summary, { signals: summary.signals, tightening: summary.tightening, holding: summary.holding, loosening: summary.loosening, latest: summary.latest ? t.fill(c.latest, { date: summary.latest }) : '' })}{' '}
      <Link href={`/deals/${dealId}/regulatory#posture`} className="underline">
        {c.link}
      </Link>
    </span>
  );
}

function TrendTable({ line, dealId, posture, t }: { line: ForesightLineView; dealId: string; posture: Posture; t: I18n }) {
  const c = t.m.foresight;
  return (
    <table className="w-full text-left text-sm" aria-label={t.fill(c.trends.aria, { name: line.name })}>
      <thead className="text-xs uppercase text-muted-foreground">
        <tr>
          <th className="py-1 pr-2">{c.trends.trend}</th>
          <th className="py-1 pr-2">{c.trends.direction}</th>
          <th className="py-1 pr-2">{c.trends.confidence}</th>
          <th className="py-1">{c.trends.source}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {line.trends.map((trend) => (
          <tr key={trend.key} className="align-top">
            <td className="py-1.5 pr-2">
              <span className="font-medium">{trend.label}</span>
              <span className="block text-xs text-muted-foreground">{trend.narrative}</span>
              {trend.key === posture.trendKey && posture.signals.length > 0 ? <PostureEvidence dealId={dealId} posture={posture} t={t} /> : null}
            </td>
            <td className="py-1.5 pr-2">
              {c.direction[trend.direction]} · {c.level[trend.magnitude]}
              {trend.weight !== '1' ? t.fill(c.trends.weight, { weight: trend.weight }) : ''}
            </td>
            <td className="py-1.5 pr-2">{c.level[trend.confidence]}</td>
            <td className="py-1.5">
              {trend.provenance === 'AI' ? <AiBadge /> : <Badge variant="calculation">{trend.adjusted ? c.trends.yoursAdjusted : c.trends.yours}</Badge>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ScenarioForm({ dealId, baseline, scenario, t }: { dealId: string; baseline: ForesightLineView; scenario?: ForesightLineView; t: I18n }) {
  const c = t.m.foresight.scenario;
  const source = scenario ?? baseline;
  return (
    <form action={saveScenario.bind(null, dealId, scenario?.id ?? null)} className="flex flex-col gap-3 text-sm">
      {scenario ? <input type="hidden" name="expectedVersion" value={scenario.version ?? 1} /> : null}
      {scenario ? <input type="hidden" name="keepCustomTrends" value={JSON.stringify(scenario.customTrends)} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 font-medium">
          {c.name}
          <input name="name" required maxLength={120} defaultValue={scenario?.name ?? c.defaultName} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 font-medium">
          {c.growth}
          <input name="baseGrowth" inputMode="decimal" defaultValue={fractionToPercent(source.baseGrowth)} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 font-medium">
          {c.margin}
          <input name="baseMargin" inputMode="decimal" defaultValue={fractionToPercent(source.baseMargin)} className={inputClass} />
        </label>
      </div>
      <table className="w-full text-left" aria-label={c.overrideAria}>
        <thead className="text-xs uppercase text-muted-foreground">
          <tr>
            <th className="py-1">{c.trendBaseline}</th>
            <th className="py-1">{c.yourDirection}</th>
            <th className="py-1">{c.yourSize}</th>
            <th className="py-1">{c.weight}</th>
          </tr>
        </thead>
        <tbody>
          {baseline.trends.map((trend) => {
            const override = scenario?.overrides[trend.key];
            return (
              <tr key={trend.key}>
                <td className="py-1 pr-2">
                  <input type="hidden" name="trendKey" value={trend.key} />
                  {trend.label} <span className="text-xs text-muted-foreground">{t.fill(c.ai, { direction: t.m.foresight.direction[trend.direction], magnitude: t.m.foresight.level[trend.magnitude] })}</span>
                </td>
                <td className="py-1 pr-2">
                  <select name={`direction:${trend.key}`} defaultValue={override?.direction ?? ''} aria-label={t.fill(c.directionFor, { trend: trend.label })} className={inputClass}>
                    <option value="">{c.asAi}</option>
                    <option value="UP">{c.rises}</option>
                    <option value="FLAT">{c.holds}</option>
                    <option value="DOWN">{c.falls}</option>
                  </select>
                </td>
                <td className="py-1 pr-2">
                  <select name={`magnitude:${trend.key}`} defaultValue={override?.magnitude ?? ''} aria-label={t.fill(c.sizeFor, { trend: trend.label })} className={inputClass}>
                    <option value="">{c.asAi}</option>
                    <option value="LOW">{c.low}</option>
                    <option value="MEDIUM">{c.medium}</option>
                    <option value="HIGH">{c.high}</option>
                  </select>
                </td>
                <td className="py-1">
                  <input name={`weight:${trend.key}`} defaultValue={override?.weight ?? '1'} aria-label={t.fill(c.weightFor, { trend: trend.label })} className={`${inputClass} w-16`} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <fieldset className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-3">
        <legend className="px-1 font-medium">{c.addOwn}</legend>
        <input name="customLabel" placeholder={c.ownPlaceholder} aria-label={c.ownAria} className={`${inputClass} sm:col-span-3`} />
        <select name="customDirection" aria-label={c.itsDirection} className={inputClass}>
          <option value="UP">{c.rises}</option>
          <option value="DOWN">{c.falls}</option>
        </select>
        <select name="customMagnitude" defaultValue="MEDIUM" aria-label={c.itsSize} className={inputClass}>
          <option value="LOW">{c.low}</option>
          <option value="MEDIUM">{c.medium}</option>
          <option value="HIGH">{c.high}</option>
        </select>
        <select name="customLever" aria-label={c.whatMoves} className={inputClass}>
          <option value="GROWTH">{c.movesGrowth}</option>
          <option value="MARGIN">{c.movesMargin}</option>
          <option value="MULTIPLE">{c.movesMultiple}</option>
          <option value="DISCOUNT_RATE">{c.movesDiscount}</option>
        </select>
        <select name="customSign" aria-label={c.risingIs} className={inputClass}>
          <option value="1">{c.pushUp}</option>
          <option value="-1">{c.pushDown}</option>
        </select>
        <select name="customConfidence" defaultValue="MEDIUM" aria-label={c.confidence} className={inputClass}>
          <option value="LOW">{c.lowConfidence}</option>
          <option value="MEDIUM">{c.mediumConfidence}</option>
          <option value="HIGH">{c.highConfidence}</option>
        </select>
        <input name="customNarrative" placeholder={c.whyPlaceholder} aria-label={c.whyAria} className={inputClass} />
      </fieldset>
      <div>
        <Button type="submit" size="sm">
          {scenario ? c.save : c.create}
        </Button>
      </div>
    </form>
  );
}

/** Foresight: five-year trend lines and the projected value of the business under them. */
export default async function ForesightPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.foresight;
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const outcome = (await searchParams)['outcome'];
  const result = await apiGet<ForesightView>(`/v1/deals/${dealId}/foresight`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const baseline = view.lines.find((line) => line.kind === 'BASELINE');
  const projected = view.lines.filter((line) => line.projection);
  const currency = projected[0]?.projection?.currency ?? 'USD';

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">
          {c.description}
        </p>
      </div>
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} />

      <ForecastsSection dealId={dealId} forecasts={view.forecasts} canEdit={view.canEdit} aiEnabled={view.ai.enabled} t={t} />

      {view.posture.signals.length > 0 ? (
        <Card aria-label={c.posture.aria}>
          <CardHeader>
            <CardTitle className="text-base">{c.posture.title}</CardTitle>
            <CardDescription>
              {c.posture.description}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-1 text-sm">
              {view.posture.signals.map((signal) => (
                <li key={signal.id} className="flex flex-wrap items-center gap-2">
                  <Badge variant={signal.direction === 'TIGHTENING' ? 'danger' : signal.direction === 'LOOSENING' ? 'reviewed' : 'neutral'}>{c.postureDirection[signal.direction]}</Badge>
                  <span>
                    {signal.date} · {signal.authority}: {signal.signal}
                  </span>
                </li>
              ))}
            </ul>
            <PostureEvidence dealId={dealId} posture={view.posture} t={t} />
          </CardContent>
        </Card>
      ) : null}

      {!view.baseline ? (
        <EmptyState
          title={c.noTrends.title}
          description={
            view.ai.enabled
              ? c.noTrends.aiOn
              : c.noTrends.aiOff
          }
        />
      ) : (
        <>
          <div className="text-xs text-muted-foreground">
            {t.fill(c.baseline, { asOf: view.baseline.asOf, model: view.baseline.modelId, prompt: view.baseline.promptVersion })}
          </div>

          {view.projectionUnavailable ? (
            <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">{view.projectionUnavailable}</p>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>{c.projected.title}</CardTitle>
                <CardDescription>{t.fill(c.projected.description, { source: projected[0]?.projection?.assumptions.startValueSource ?? '' })}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <LineChart
                  label={c.projected.chart}
                  currency={currency}
                  categories={[c.projected.today, ...[1, 2, 3, 4, 5].map((n) => t.fill(c.projected.year, { n }))]}
                  series={projected.map((line) => ({ name: line.name, values: line.projection?.path.map((year) => year.base) ?? [] }))}
                />
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm" aria-label={c.projected.rangeAria} data-numeric>
                    <thead className="text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-1 pr-2">{c.projected.line}</th>
                        {[1, 2, 3, 4, 5].map((year) => (
                          <th key={year} className="py-1 pr-2">{t.fill(c.projected.yearRange, { n: year })}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {projected.map((line) => (
                        <tr key={line.id ?? 'baseline'}>
                          <td className="py-1.5 pr-2 font-medium">{line.name}</td>
                          {line.projection?.path.slice(1).map((year) => (
                            <td key={year.year} className="py-1.5 pr-2 font-mono text-xs">
                              {formatMoney({ amount: year.low, currency })} – {formatMoney({ amount: year.high, currency })}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {view.lines.map((line) => (
              <Card key={line.id ?? 'baseline'} aria-label={line.name}>
                <CardHeader>
                  <CardTitle className="text-base">{line.name}</CardTitle>
                  <CardDescription>
                    {t.fill(c.line.growth, { growth: fractionToPercent(line.baseGrowth), margin: fractionToPercent(line.baseMargin) })}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <TrendTable line={line} dealId={dealId} posture={view.posture} t={t} />
                  {line.projection ? (
                    <details className="text-sm">
                      <summary className="cursor-pointer font-semibold text-indigo-ink">{c.line.rests}</summary>
                      <ul className="mt-2 list-disc pl-5">
                        {line.projection.impacts.map((impact, index) => (
                          <li key={index}>
                            {impact.explanation} <span className="text-xs text-muted-foreground">({impact.provenance === 'AI' ? c.line.aiTrend : c.line.yourTrend})</span>
                          </li>
                        ))}
                        {line.projection.impacts.length === 0 ? <li>{c.line.none}</li> : null}
                      </ul>
                      <p className="mt-2 font-semibold">{c.line.moves}</p>
                      <ol className="list-decimal pl-5">
                        {line.projection.sensitivity.slice(0, 5).map((entry) => (
                          <li key={entry.trendKey}>
                            {entry.trendLabel}: {formatMoney({ amount: entry.year5Change, currency })}
                          </li>
                        ))}
                      </ol>
                      <p className="mt-2 text-xs text-muted-foreground">{t.fill(c.line.engine, { version: line.projection.engineVersion, rate: line.projection.assumptions.rateToMultiple })}</p>
                    </details>
                  ) : null}
                  {view.canEdit && line.kind === 'SCENARIO' && baseline ? (
                    <details className="text-sm">
                      <summary className="cursor-pointer font-semibold text-indigo-ink">{c.line.edit}</summary>
                      <div className="mt-2">
                        <ScenarioForm dealId={dealId} baseline={baseline} scenario={line} t={t} />
                      </div>
                    </details>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>

          {view.canEdit && baseline && view.lines.length < 4 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{c.yourView.title}</CardTitle>
                <CardDescription>{c.yourView.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <ScenarioForm dealId={dealId} baseline={baseline} t={t} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{c.ask.title}</CardTitle>
              <CardDescription>{c.ask.description}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {view.canEdit && view.ai.enabled ? (
                <AskForesight dealId={dealId} lines={view.lines.map((line) => ({ id: line.id, name: line.name }))} voice={view.voice} copy={c.ask} />
              ) : (
                <p className="text-sm text-muted-foreground">{view.ai.enabled ? c.ask.readOnly : c.ask.aiOff}</p>
              )}
              {view.questions.length > 0 ? (
                <ul className="flex flex-col gap-2 text-sm" aria-label={c.ask.earlier}>
                  {view.questions.map((question) => (
                    <li key={question.id} className="rounded-lg border border-border p-2">
                      <span className="text-xs text-muted-foreground">
                        {t.fill(c.ask.meta, { via: question.via === 'VOICE' ? c.ask.spoken : c.ask.typed, date: question.askedAt.slice(0, 10) })}
                        {` · ${question.scenarioName ?? c.ask.aiBaseline}`}
                      </span>
                      <p className="font-medium">{question.question}</p>
                      <p>{question.answer}</p>
                      <span className="text-xs text-muted-foreground">{t.fill(c.ask.relies, { items: question.reliesOn.join(', ') })}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
