import type { BenchmarkView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Glossed, IconTile, Term } from '@pactlab/ui';
import { ArrowDownRight, ArrowUpRight, Gavel, Library, Minus, Scale } from 'lucide-react';
import Link from 'next/link';
import {
  DRIVER_LABELS,
  ORIGIN_LABELS,
  VERDICT_LABELS,
  describeDriver,
  describeAskPlacement,
  describePlacement,
  describeSet,
  driverSignal,
  formatMultiple,
  fractionToPercentLabel,
} from '../../comparables/_lib/view';
import { EN, type I18n } from '../../../../lib/i18n';
import { CHART_COLORS, MultipleRangeChart } from '../../_lib/charts';
import { addDealToPrecedents, recordMultipleJudgement } from '../[dealId]/benchmark-actions';
import { Slots } from './slots';

const VERDICT_VARIANT = { IN_RANGE: 'calculation', HIGH: 'danger', LOW: 'evidence' } as const;

/** Messages for the judgement and precedent actions' outcomes. */
export const BENCHMARK_OUTCOMES: Readonly<Record<string, string>> = {
  'ok-judged': 'Judgement recorded against the current comparables.',
  'ok-precedent': 'Added to your firm’s precedents.',
  'precedent-exists': 'This deal is already one of your precedents.',
  'judgement-rationale': 'Choose in range, high or low, and say why in a sentence.',
  invalid: 'Record the asking price first, or approve a valuation before adding this deal to the precedents.',
  forbidden: 'Only the deal lead can do that.',
};

const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/** One line in Step 1 of the Sextant explanation: where the chosen multiple sits. */
export function MultipleContextLine({ benchmark, t = EN }: { benchmark: BenchmarkView; t?: I18n }) {
  const c = t.m.dealsHub.multiple;
  if (!benchmark.stats || !benchmark.chosen) {
    return (
      <p className="mt-1">
        <Slots text={c.noneYet} slots={{ add: <Link href="/comparables" className="font-semibold text-indigo-ink hover:underline">{c.addSome}</Link> }} />
      </p>
    );
  }
  return (
    <p className="mt-1">
      <a href="#multiple-context" className="font-semibold text-indigo-ink hover:underline">
        {describePlacement(benchmark.chosen)}
      </a>{' '}
      {t.fill(c.ofSet, { set: describeSet(benchmark), median: formatMultiple(benchmark.stats.median) })}
      {benchmark.askingImplied ? <> {t.fill(c.askImplies, { multiple: formatMultiple(benchmark.askingImplied.multiple) })}</> : null}
    </p>
  );
}

/**
 * The multiple in context: comparable EV ÷ ARR multiples, where the
 * scenario's multiple and the asking price's implied multiple sit among
 * them, how the target's measured drivers compare, and the deal lead's
 * judgement of the ask. Figures come from the deterministic benchmark;
 * the verdict is a person's.
 */
export function MultipleContext({ dealId, benchmark, returnTo, t = EN }: { dealId: string; benchmark: BenchmarkView; returnTo: string; t?: I18n }) {
  const c = t.m.dealsHub.multiple;
  const { stats, chosen, askingImplied, judgement } = benchmark;
  const signal = driverSignal(benchmark.drivers);
  const origins = (Object.keys(benchmark.byOrigin) as (keyof typeof benchmark.byOrigin)[]).filter((origin) => benchmark.byOrigin[origin] > 0);
  const marks = [
    ...(chosen ? [{ name: c.markSextant, multiple: chosen.multiple, color: CHART_COLORS.indigoInk }] : []),
    ...(askingImplied ? [{ name: c.markAsk, multiple: askingImplied.multiple, color: CHART_COLORS.rose }] : []),
  ];
  const filterFields = (
    <>
      {benchmark.scenario ? <input type="hidden" name="scenarioId" value={benchmark.scenario.id} /> : null}
      <input type="hidden" name="companyType" value={benchmark.filter.companyType} />
      <input type="hidden" name="years" value={benchmark.filter.years} />
      <input type="hidden" name="synthetic" value={benchmark.filter.synthetic} />
    </>
  );

  return (
    <Card id="multiple-context">
      <CardHeader className="flex flex-row flex-wrap items-start gap-3">
        <IconTile accent="teal">
          <Scale />
        </IconTile>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <CardTitle>{c.title}</CardTitle>
          <CardDescription>
            <Glossed
              text={t.fill(c.description, { set: describeSet(benchmark), scenario: benchmark.scenario ? t.fill(c.against, { name: benchmark.scenario.name }) : '' })}
            />
          </CardDescription>
        </div>
        <Link href="/comparables" className="text-sm font-bold text-indigo-ink hover:underline">
          {c.manage}
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-wrap gap-2">
          {origins.map((origin) => (
            <Badge key={origin} variant={origin === 'SYNTHETIC' ? 'draft' : origin === 'OWN_DEAL' ? 'reviewed' : 'evidence'}>
              {benchmark.byOrigin[origin]} · {ORIGIN_LABELS[origin]}
            </Badge>
          ))}
          {!benchmark.sufficient ? <Badge variant="danger">{c.thin}</Badge> : null}
          {benchmark.syntheticCount > 0 ? (
            <span className="text-xs text-muted-foreground">{c.synthetic}</span>
          ) : null}
        </div>

        {!stats ? (
          <p className="text-sm text-slate-text">
            <Slots text={c.noMatch} slots={{ page: <Link href="/comparables" className="font-semibold text-indigo-ink hover:underline">{c.comparablesPage}</Link> }} />
          </p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-3">
              <MultipleRangeChart
                label={c.chartLabel}
                comparables={benchmark.comparables.map((c) => ({ name: c.name, multiple: c.multiple, origin: c.origin, originLabel: ORIGIN_LABELS[c.origin] }))}
                stats={stats}
                marks={marks}
              />
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4" data-numeric>
                {(
                  [
                    [c.lowest, stats.min],
                    [c.lowerQuarter, stats.p25],
                    [c.median, stats.median],
                    [c.upperQuarter, stats.p75],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-mist p-3">
                    <dt className="text-xs font-bold uppercase tracking-wide text-slate-text">{label}</dt>
                    <dd className="font-mono font-bold">{formatMultiple(value)}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted-foreground">
                {t.fill(c.band, { max: formatMultiple(stats.max) })}
              </p>
            </div>

            <div className="flex flex-col gap-3 text-sm">
              {chosen ? (
                <div className="rounded-xl border border-indigo/20 bg-secondary/60 p-3">
                  <div className="text-xs font-bold uppercase tracking-wide text-indigo-ink">{c.sextantMultiple}</div>
                  <div>{describePlacement(chosen)}.</div>
                </div>
              ) : null}
              {askingImplied ? (
                <div className="rounded-xl border border-rose/25 bg-rose/5 p-3">
                  <div className="text-xs font-bold uppercase tracking-wide text-rose">{c.askingPrice}</div>
                  <div>
                    {describeAskPlacement(askingImplied)}
                    {benchmark.asking?.basis === 'EQUITY_VALUE' ? ` ${c.movedToEv}` : ''}.
                  </div>
                </div>
              ) : benchmark.asking ? null : (
                <p className="text-muted-foreground">{c.recordAsking}</p>
              )}

              <table className="w-full text-left">
                <thead className="text-xs uppercase tracking-wide text-slate-text">
                  <tr>
                    <th className="py-1 font-bold">{c.driver}</th>
                    <th className="py-1 font-bold">{c.target}</th>
                    <th className="py-1 font-bold">{c.peersMedian}</th>
                    <th className="py-1" />
                  </tr>
                </thead>
                <tbody>
                  {benchmark.drivers.map((driver) => (
                    <tr key={driver.key} className="border-t border-foreground/5">
                      <td className="py-1.5 font-semibold">
                        <Glossed text={DRIVER_LABELS[driver.key]} />
                      </td>
                      <td className="py-1.5 font-mono">{fractionToPercentLabel(driver.target)}</td>
                      <td className="py-1.5 font-mono">{fractionToPercentLabel(driver.median)}</td>
                      <td className="py-1.5" title={describeDriver(driver)}>
                        {driver.comparison === 'STRONGER' ? (
                          <ArrowUpRight aria-label={c.stronger} className="h-4 w-4 text-teal" />
                        ) : driver.comparison === 'WEAKER' ? (
                          <ArrowDownRight aria-label={c.weaker} className="h-4 w-4 text-rose" />
                        ) : driver.comparison === 'SIMILAR' ? (
                          <Minus aria-label={c.inLine} className="h-4 w-4 text-slate-text" />
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-muted-foreground">
                {signal ? c.signals[signal] : c.connectBilling}{' '}
                {benchmark.target.asOfMonth ? t.fill(c.measuredAt, { month: benchmark.target.asOfMonth }) : ''}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-2xl border border-foreground/10 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Gavel aria-hidden className="h-4 w-4 text-indigo-ink" />
            <span className="font-bold">{c.judgement}</span>
            {judgement ? <Badge variant={VERDICT_VARIANT[judgement.verdict]}>{VERDICT_LABELS[judgement.verdict]}</Badge> : null}
            {judgement && !judgement.current ? <Badge variant="draft">{c.outOfDate}</Badge> : null}
          </div>
          {judgement ? (
            <p className="text-sm text-slate-text">
              {t.fill(c.judged, {
                rationale: judgement.rationale,
                name: judgement.decidedByName ?? c.theDealLead,
                date: t.date(judgement.decidedAt),
                count: judgement.comparableCount,
                ask: judgement.askingMultiple ? t.fill(c.withAsk, { multiple: formatMultiple(judgement.askingMultiple) }) : '',
              })}
            </p>
          ) : (
            <p className="text-sm text-slate-text">
              {benchmark.canJudge ? c.notJudged : c.waiting}
            </p>
          )}
          {benchmark.canJudge && benchmark.asking ? (
            <form action={recordMultipleJudgement.bind(null, dealId, returnTo)} className="flex flex-col gap-2">
              {filterFields}
              <fieldset className="flex flex-wrap gap-2">
                <legend className="sr-only">{c.verdict}</legend>
                {(['IN_RANGE', 'HIGH', 'LOW'] as const).map((verdict) => (
                  <label key={verdict} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm has-[:checked]:border-indigo has-[:checked]:bg-secondary">
                    <input type="radio" name="verdict" value={verdict} required defaultChecked={judgement?.verdict === verdict} />
                    {VERDICT_LABELS[verdict]}
                  </label>
                ))}
              </fieldset>
              <textarea name="rationale" required minLength={3} maxLength={2000} rows={2} placeholder={c.why} className={inputClass} />
              <div>
                <Button type="submit" size="sm">
                  {judgement ? c.recordNew : c.record}
                </Button>
              </div>
            </form>
          ) : null}
        </div>

        {benchmark.canJudge && benchmark.ownDeal.eligible ? (
          benchmark.ownDeal.added ? (
            <p className="flex items-center gap-2 text-sm text-slate-text">
              <Library aria-hidden className="h-4 w-4 text-indigo-ink" /> {c.isPrecedent}
            </p>
          ) : (
            <form action={addDealToPrecedents.bind(null, dealId, returnTo)} className="flex flex-wrap items-center gap-3 text-sm">
              <Library aria-hidden className="h-4 w-4 text-indigo-ink" />
              <span className="text-slate-text">
                <Slots text={c.addPrecedent} slots={{ ev: <Term term="EV" />, arr: <Term term="ARR" /> }} />
              </span>
              <Button type="submit" size="sm" variant="outline">
                {c.addToPrecedents}
              </Button>
            </form>
          )
        ) : null}
      </CardContent>
    </Card>
  );
}
