import type { ForesightForecastsView, ForesightMetricView } from '@pactlab/contracts';
import { AiBadge, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, HumanMark } from '@pactlab/ui';
import { LineChart } from '../../../_lib/charts';
import { formatMoney } from '../../../metrics/_lib/format';
import { EN, type I18n } from '../../../../../lib/i18n';
import { archiveMetric, defineMetric, forecastMetric, refreshForecasts, saveUserForecast } from './actions';
import { ForecastLineEditor } from './forecast-line-editor';
import { Pending } from '../../../../_components/pending';

const pct = (value: string) => `${value}%`;
const cell = 'py-1.5 pr-3 font-mono text-xs tabular-nums';

function StatusLine({ forecasts, t }: { forecasts: ForesightForecastsView; t: I18n }) {
  const c = t.m.foresight.forecasts;
  if (forecasts.status === 'NONE' || forecasts.status === 'RUNNING') {
    return <Pending label={c.pendingLabel} slow={c.pendingSlow} everyMs={4_000} slowAfterMs={120_000} />;
  }
  // T-125: a failed run says so and what happens next, never a page that looks merely stale.
  if (forecasts.status === 'FAILED') {
    return (
      <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
        {c.failed}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <span>{t.fill(c.refreshed, { date: (forecasts.refreshedAt ? t.date(forecasts.refreshedAt) : ''), area: forecasts.area ? t.fill(c.area, { area: forecasts.area === 'EURO' ? c.euroArea : forecasts.area }) : '' })}</span>
      {forecasts.notes.map((note) => (
        <span key={note} className="text-amber-800">
          {note}
        </span>
      ))}
    </div>
  );
}

/** Why a metric has no AI forecast, in words (batch 2): never a silent empty row. */
export function aiMissingReason(forecasts: ForesightForecastsView, aiEnabled: boolean, t: I18n = EN): string {
  const c = t.m.foresight.forecasts;
  if (!aiEnabled) return c.aiOff;
  if (forecasts.status === 'RUNNING' || forecasts.status === 'NONE') return c.preparing;
  const note = forecasts.notes.find((entry) => /\bAI\b/.test(entry));
  const when = forecasts.refreshedAt ? t.fill(c.lastTried, { date: t.date(forecasts.refreshedAt) }) : '';
  if (note?.startsWith('AI is off')) return t.fill(c.wasOff, { when });
  if (note) return t.fill(c.unreachable, { when });
  return c.noAi;
}

const EFFECT_KEYS = ['GROWTH', 'RISK', 'TRACK'] as const;
const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm';

/** One metric (batch 1): your line dragged into shape over the published and AI lines, their values below. */
function MetricBlock({ dealId, metric, years, canEdit, aiEnabled, aiMissingReason, t }: { dealId: string; metric: ForesightMetricView; years: number[]; canEdit: boolean; aiEnabled: boolean; aiMissingReason: string; t: I18n }) {
  const c = t.m.foresight.forecasts;
  const yours = metric.user?.values ?? metric.ai?.values ?? metric.external?.values ?? years.map(() => metric.neutral);
  const formId = `yours-${metric.key}`;
  const row = (values: string[]) => values.map((value, index) => `${years[index]} ${pct(value)}`).join(' · ');
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="mr-auto flex flex-col gap-0.5">
          <span className="flex items-center gap-2 font-semibold">
            {metric.label}
            {metric.custom ? <Badge variant="neutral">{c.yourMetric}</Badge> : null}
          </span>
          <span className="text-xs text-muted-foreground">
            {t.fill(c.helpLine, { help: metric.help, level: pct(metric.neutral), effect: metric.custom ? ` ${c.effects[metric.custom.effect as keyof typeof c.effects] ?? ''}.` : '' })}
          </span>
        </div>
        {metric.custom && canEdit ? (
          <form action={archiveMetric.bind(null, dealId, metric.key)}>
            <Button type="submit" size="sm" variant="ghost">
              {c.remove}
            </Button>
          </form>
        ) : null}
      </div>

      {/* Yours and the AI's side by side on a wide screen, one above the other on a narrow one (Kumar, 2026-11-25). */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div aria-label={t.fill(c.yoursGroup, { label: metric.label })} role="group" className="flex min-w-0 flex-col gap-3 rounded-lg border border-teal/30 bg-teal/5 p-3">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <HumanMark className="h-4 w-4" /> {c.yours}
          </span>
          {canEdit ? (
            <ForecastLineEditor formId={formId} label={metric.label} years={years} neutral={metric.neutral} published={metric.external?.values ?? null} ai={metric.ai?.values ?? null} initial={yours} copy={t.m.foresight.editor} />
          ) : metric.user ? (
            <p className={cell}>{row(metric.user.values)}</p>
          ) : (
            <p className="text-xs text-muted-foreground">{c.noOwn}</p>
          )}
          {canEdit ? (
            <form id={formId} action={saveUserForecast.bind(null, dealId, metric.key)} className="flex flex-wrap items-center gap-3">
              <Button type="submit" size="sm">
                {metric.user ? t.fill(c.saveVersion, { version: metric.user.version + 1 }) : c.save}
              </Button>
              {metric.user ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <HumanMark className="h-3.5 w-3.5" /> {t.fill(c.versionBy, { version: metric.user.version, name: metric.user.createdByName ?? c.teamMember })}
                </span>
              ) : null}
            </form>
          ) : null}
        </div>

        <div aria-label={t.fill(c.aiGroup, { label: metric.label })} role="group" className="flex min-w-0 flex-col gap-3 rounded-lg border border-indigo/30 bg-indigo/5 p-3">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <AiBadge /> {c.ai}
          </span>
          <div className="text-xs text-muted-foreground">
            {metric.ai ? (
              <div className="flex flex-col gap-1.5">
                <ul className="flex flex-col gap-0.5 font-mono tabular-nums text-foreground">
                  {metric.ai.values.map((value, index) => (
                    <li key={years[index]} className="flex justify-between gap-3 border-b border-border/60 py-0.5 last:border-b-0">
                      <span>{years[index]}</span>
                      <span>{pct(value)}</span>
                    </li>
                  ))}
                </ul>
                <details>
                  <summary className="cursor-pointer underline">{c.why}</summary>{t.fill(c.rationale, { rationale: metric.ai.rationale ?? '', model: metric.ai.modelId ?? '' })}
                </details>
              </div>
            ) : metric.custom && canEdit && aiEnabled ? (
              <form action={forecastMetric.bind(null, dealId, metric.key)} className="inline">
                <Button type="submit" size="sm" variant="outline">
                  {c.askAi}
                </Button>
              </form>
            ) : (
              aiMissingReason
            )}
          </div>
          <div className="flex flex-col gap-1 border-t border-indigo/20 pt-2 text-xs">
            <span>
              <Badge>{c.published}</Badge>
            </span>
            <span className="text-muted-foreground">
              {metric.external ? (
                <>
                  <span className="font-mono">{row(metric.external.values)}</span> ·{' '}
                  <a href={metric.external.sourceUrl ?? undefined} target="_blank" rel="noreferrer" className="underline">
                    {metric.external.sourceName}
                  </a>
                </>
              ) : (
                c.noPublished
              )}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Add a metric of the team's own (batch 1): defined here, forecast by AI if it can, then your line. */
function AddMetric({ dealId, t }: { dealId: string; t: I18n }) {
  const c = t.m.foresight.forecasts;
  return (
    <details className="rounded-lg border border-dashed border-border p-4">
      <summary className="cursor-pointer font-semibold">{c.addMetric}</summary>
      <form action={defineMetric.bind(null, dealId)} className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {c.name}
          <input name="label" required minLength={2} maxLength={80} placeholder={c.namePlaceholder} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {c.neutral}
          <input name="neutral" required inputMode="decimal" placeholder="3" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
          {c.measures}
          <input name="definition" required minLength={3} maxLength={300} placeholder={c.measuresPlaceholder} className={inputClass} />
        </label>
        <fieldset className="flex flex-col gap-1 text-sm sm:col-span-2">
          <legend className="mb-1 font-medium">{c.howMoves}</legend>
          {EFFECT_KEYS.map((effect, index) => (
            <label key={effect} className="flex items-center gap-2">
              <input type="radio" name="effect" value={effect} defaultChecked={index === 0} className="h-4 w-4 accent-navy" />
              {c.effects[effect]}
            </label>
          ))}
        </fieldset>
        <div className="sm:col-span-2">
          <Button type="submit">{c.add}</Button>
        </div>
      </form>
    </details>
  );
}

/**
 * Foresight key metrics (T-094 B10): published, AI and your own five-year
 * forecasts per metric, and the value of the business under the published +
 * AI set against yours — side by side, assumptions visible.
 */
export function ForecastsSection({ dealId, forecasts, canEdit, aiEnabled = true, t = EN }: { dealId: string; forecasts: ForesightForecastsView; canEdit: boolean; aiEnabled?: boolean; t?: I18n }) {
  const c = t.m.foresight.forecasts;
  const outcomes = forecasts.outcomes;
  const currency = outcomes?.currency ?? 'USD';
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{c.keyTitle}</CardTitle>
          <CardDescription>{c.keyDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <StatusLine forecasts={forecasts} t={t} />
            {canEdit && aiEnabled && forecasts.status !== 'RUNNING' && forecasts.metrics.some((metric) => !metric.ai && !metric.custom) ? (
              <form action={refreshForecasts.bind(null, dealId)}>
                <Button type="submit" size="sm" variant="outline">
                  {c.refresh}
                </Button>
              </form>
            ) : null}
          </div>
          {forecasts.metrics.map((metric) => (
            <MetricBlock key={metric.key} dealId={dealId} metric={metric} years={forecasts.years} canEdit={canEdit} aiEnabled={aiEnabled} aiMissingReason={aiMissingReason(forecasts, aiEnabled, t)} t={t} />
          ))}
          {canEdit ? <AddMetric dealId={dealId} t={t} /> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{c.valueTitle}</CardTitle>
          <CardDescription>
            {outcomes ? t.fill(c.valueDescription, { source: outcomes.startValueSource, growth: (Number(outcomes.baseGrowth) * 100).toFixed(1), version: outcomes.engineVersion }) : c.valueEmpty}
          </CardDescription>
        </CardHeader>
        {outcomes ? (
          <CardContent className="flex flex-col gap-4">
            <LineChart
              label={c.chart}
              currency={currency}
              categories={outcomes.reference.path.map((point) => (point.year === 0 ? c.today : String(point.calendarYear)))}
              series={[
                { name: c.publishedAi, values: outcomes.reference.path.map((point) => point.value) },
                { name: c.yours, values: outcomes.user.path.map((point) => point.value) },
              ]}
            />
            <table className="w-full text-left text-sm" aria-label={c.tableAria} data-numeric>
              <thead className="text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3">{c.set}</th>
                  {outcomes.reference.path.slice(1).map((point) => (
                    <th key={point.year} className="py-1 pr-3">
                      {point.calendarYear}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {[
                  { name: c.publishedAi, set: outcomes.reference },
                  { name: c.yours, set: outcomes.user },
                ].map((row) => (
                  <tr key={row.name}>
                    <th scope="row" className="py-1.5 pr-3 font-medium">
                      {row.name}
                    </th>
                    {row.set.path.slice(1).map((point) => (
                      <td key={point.year} className={cell}>
                        {formatMoney({ amount: point.value, currency })}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="grid gap-4 text-xs sm:grid-cols-2">
              {[
                { name: c.publishedAi, set: outcomes.reference },
                { name: c.yours, set: outcomes.user },
              ].map((row) => (
                <div key={row.name} className="flex flex-col gap-1">
                  <span className="font-semibold">{t.fill(c.moves, { name: row.name })}</span>
                  {row.set.drivers.map((driver) => (
                    <span key={driver.key}>
                      {t.fill(c.driver, { label: driver.label, change: formatMoney({ amount: driver.year5Change, currency }), used: c.used[row.set.basis.find((entry) => entry.key === driver.key)?.used ?? 'NEUTRAL'] })}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </CardContent>
        ) : null}
      </Card>
    </>
  );
}
