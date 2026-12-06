import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, DataTable, THead, Tr, Th, TBody, Td } from '@pactlab/ui';
import { Button, Glossed, IconTile, Term, type Accent } from '@pactlab/ui';
import { BarChart3, CalendarClock, Gauge, Grid3x3, PieChart, Repeat, ShieldCheck, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { DonutChart, HeatmapChart, LineChart, WaterfallChart } from '../../../_lib/charts';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
import { Slots } from '../../_lib/slots';
import { isUuidParam } from '../../_lib/filters';
import { withReturn } from '../../_lib/return-to';
import { ApiState } from '../../_lib/states';
import { metricsApi, type MetricView, type MetricsSummaryView, type PackMetricsView, type PricingModelView, type SourceRef } from '../../../metrics/_lib/api';
import {
  EXCLUSION_LABELS,
  formatDecimal,
  formatMoney,
  formatRatio,
  parseMonthParam,
  RECONCILIATION_LABELS,
} from '../../../metrics/_lib/format';
import { approveDifference, recordReconciliation, saveHistoryStart } from './actions';
import { DebtAndCashCard } from './debt-and-cash';
import { can, dealViewer } from '../../_lib/viewer';
import { marketRentsOffer, type MarketRentsOffer } from '../../_lib/market-rents';
import { marketRentsStatus } from '../../_lib/market-rents-actions';
import { MarketRentsButton } from '../../_lib/market-rents-button';
import { HistoryTable, MetricSource } from '../../_lib/property-metrics';
import { hasSubscriptionMetrics, type CompanyType } from '@pactlab/domain';
import { apiGet, dealsApi } from '../../_lib/api';
import type { BalanceSheetView } from '@pactlab/contracts';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const HEADLINE = [
  'ARR',
  'MRR',
  'NRR',
  'GRR',
  'LOGO_RETENTION',
  'ARPA',
  'ACTIVE_CUSTOMERS',
  'TOP_CUSTOMER_SHARE',
];


function metricValue(metric: MetricView): string {
  if (metric.value === null) return '—';
  if (metric.unit === 'RATIO') return formatRatio(metric.value);
  if (metric.unit === 'MONEY')
    return formatMoney({ amount: metric.value, currency: metric.currency ?? '' });
  return formatDecimal(metric.value);
}

/**
 * Where a source-record link returns to: this page, at the same month, with the
 * section it was opened from scrolled to and (for collapsible sections) open.
 */
function financesReturn(dealId: string, asOf: string | undefined, section: string): string {
  return `/deals/${dealId}/finances?${asOf ? `asOf=${asOf}&` : ''}open=${section}#${section}`;
}

const SECTION_ID = /^[a-z0-9-]{1,40}$/;

function EvidenceLink({ dealId, source, from }: { dealId: string; source: SourceRef; from: string }) {
  return (
    <Link
      href={withReturn(`/deals/${dealId}/evidence/${source.evidenceId}`, from)}
      className="font-mono hover:underline"
    >
      {source.sourceRecordId}
    </Link>
  );
}

const METRIC_ICONS: Record<string, { icon: typeof TrendingUp; accent: Accent }> = {
  arr: { icon: TrendingUp, accent: 'indigo' },
  mrr: { icon: CalendarClock, accent: 'teal' },
  nrr: { icon: Repeat, accent: 'amber' },
  grr: { icon: ShieldCheck, accent: 'navy' },
};

/** Flip the sign of a decimal string, for amounts shown as reductions. */
function negate(amount: string): string {
  if (/^-?0+(\.0+)?$/.test(amount)) return amount.replace('-', '');
  return amount.startsWith('-') ? amount.slice(1) : `-${amount}`;
}

/** Top five customers' share of ARR, the rest grouped. */
function concentrationSlices(customers: readonly { customerName: string | null; customerId: string; share: string | null }[], others: string) {
  const top = customers.slice(0, 5).map((customer) => ({ name: customer.customerName ?? customer.customerId, value: Number(customer.share ?? 0) }));
  const rest = customers.slice(5).reduce((sum, customer) => sum + Number(customer.share ?? 0), 0);
  return rest > 0 ? [...top, { name: others, value: rest, color: '#cbd5e1' }] : top;
}

function MetricCard({ dealId, metric, asOf, open, t }: { dealId: string; metric: MetricView; asOf: string | undefined; open: string | undefined; t: I18n }) {
  const c = t.m.finances.metric;
  const section = `metric-${metric.key.toLowerCase()}`;
  const look = METRIC_ICONS[metric.key.toLowerCase()] ?? { icon: Gauge, accent: 'indigo' as Accent };
  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex items-start justify-between gap-2">
          <IconTile accent={look.accent}>
            <look.icon />
          </IconTile>
          <Badge variant="calculation">{c.calculated}</Badge>
        </div>
        <CardDescription className="text-xs font-bold uppercase tracking-wide text-slate-text">
          <Glossed text={metric.label} />
        </CardDescription>
        <CardTitle className="text-3xl font-extrabold">{metricValue(metric)}</CardTitle>
        {metric.unavailableReason ? (
          <p className="text-xs text-muted-foreground">{metric.unavailableReason}</p>
        ) : null}
      </CardHeader>
      <CardContent>
        <details id={section} open={open === section} className="scroll-mt-6 text-xs">
          <summary className="cursor-pointer text-muted-foreground">{c.definition}</summary>
          <dl className="mt-2 flex flex-col gap-1">
            <dt className="font-medium">{c.formula}</dt>
            <dd>
              <Glossed text={metric.formula} />
            </dd>
            <dt className="font-medium">{c.timeBasis}</dt>
            <dd>
              <Glossed text={metric.timeBasis} />
            </dd>
            <dt className="font-medium">{c.inclusionPolicy}</dt>
            <dd>
              <Glossed text={metric.inclusionPolicy} />
            </dd>
            <dt className="font-medium">{t.fill(c.sourceRecords, { count: metric.inputs.length })}</dt>
            <dd className="flex flex-wrap gap-x-2">
              {metric.inputs.slice(0, 12).map((input) => (
                <EvidenceLink key={input.evidenceId} dealId={dealId} source={input} from={financesReturn(dealId, asOf, section)} />
              ))}
              {metric.inputs.length > 12 ? <span>{t.fill(c.more, { count: metric.inputs.length - 12 })}</span> : null}
            </dd>
          </dl>
        </details>
      </CardContent>
    </Card>
  );
}

function Reconciliation({ dealId, data, pageAsOf, t }: { dealId: string; data: MetricsSummaryView; pageAsOf: string | undefined; t: I18n }) {
  const c = t.m.finances.reconciliation;
  const { reconciliation, approval } = data;
  const asOf = data.report.asOfMonth;
  const canDecide =
    reconciliation.status === 'RECONCILED' || reconciliation.status === 'DIFFERENCE';
  return (
    <Card id="reconciliation" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {c.title}
          <Badge
            variant={
              reconciliation.status === 'DIFFERENCE'
                ? 'danger'
                : reconciliation.status === 'RECONCILED'
                  ? 'calculation'
                  : 'neutral'
            }
          >
            {RECONCILIATION_LABELS[reconciliation.status] ?? reconciliation.status}
          </Badge>
          {approval.status === 'APPROVED' ? (
            <Badge variant="reviewed">{c.approvedByReviewer}</Badge>
          ) : null}
          {approval.status === 'STALE' ? (
            <Badge variant="draft">{c.stale}</Badge>
          ) : null}
        </CardTitle>
        <CardDescription>
          {t.fill(c.description, { month: asOf, tolerance: formatRatio(reconciliation.tolerance) })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">{c.reported}</dt>
            <dd className="font-medium">{formatMoney(reconciliation.reported?.value)}</dd>
            {reconciliation.reported ? (
              <dd className="text-xs">
                <EvidenceLink dealId={dealId} source={reconciliation.reported.ref} from={financesReturn(dealId, pageAsOf, 'reconciliation')} />
                {reconciliation.reported.period ? ` · ${reconciliation.reported.period}` : ''}
              </dd>
            ) : null}
          </div>
          <div>
            <dt className="text-muted-foreground">{c.calculated}</dt>
            <dd className="font-medium">{formatMoney(reconciliation.calculated)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{c.delta}</dt>
            <dd className="font-medium">{formatMoney(reconciliation.delta)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{c.deltaPercent}</dt>
            <dd className="font-medium">{formatRatio(reconciliation.deltaRatio)}</dd>
          </div>
        </dl>

        {reconciliation.explanation.length > 0 ? (
          <DataTable label={t.fill(c.excluded, { month: asOf })}>
            <caption className="text-left text-muted-foreground">
              {t.fill(c.excluded, { month: asOf })}
            </caption>
            <THead>
              <Tr>
                <Th>{c.exclusion}</Th>
                <Th>{c.lines}</Th>
                <Th>{c.amount}</Th>
                <Th>{c.basis}</Th>
              </Tr>
            </THead>
            <TBody>
              {reconciliation.explanation.map((group) => (
                <Tr key={group.reason}>
                  <Td>{EXCLUSION_LABELS[group.reason] ?? group.reason}</Td>
                  <Td>{group.lines}</Td>
                  <Td>
                    {formatMoney(group.amount)}
                    {group.unconvertedLines > 0 ? t.fill(c.unconverted, { count: group.unconvertedLines }) : ''}
                  </Td>
                  <Td>
                    {group.basis === 'ANNUALIZED_MRR' ? c.annualized : c.asBilled}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
        ) : null}

        {approval.status === 'APPROVED' || approval.status === 'STALE' ? (
          <p className="text-muted-foreground">
            {t.fill(approval.status === 'APPROVED' ? c.approved : c.previouslyApproved, { date: (approval.approvedAt ? t.date(approval.approvedAt) : ''), note: approval.note ?? '' })}
          </p>
        ) : null}

        {canDecide ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <form action={recordReconciliation.bind(null, dealId, asOf)}>
              <Button variant="outline" size="sm"
                type="submit"
              >
                {c.record}
              </Button>
            </form>
            {approval.status !== 'APPROVED' ? (
              <form
                action={approveDifference.bind(null, dealId, asOf)}
                className="flex flex-col gap-2"
              >
                <input
                  type="hidden"
                  name="reconciliationId"
                  value={reconciliation.reconciliationId}
                />
                <label className="flex flex-col gap-1">
                  <span className="font-medium">{c.reviewerNote}</span>
                  <textarea
                    name="note"
                    required
                    minLength={3}
                    maxLength={2000}
                    rows={3}
                    className="rounded-md border border-border bg-background px-2 py-1"
                    placeholder={c.notePlaceholder}
                  />
                </label>
                <Button size="sm" className="self-start"
                  type="submit"
                >
                  {c.approveDifference}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {c.onlyReviewer}
                </p>
              </form>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Any year of the five holds a figure (T-184b: a software pact's card is its years alone). */
const hasHistory = (report: PackMetricsView) => Boolean(report.history?.rows.some((row) => row.values.some((value) => value !== null)));

/** The industry pack's figures (e.g. property metrics), each with its formula and source count. */
/**
 * The year the business started (T-185): asked once, here or by the ask of the seller. Prefilled from a pack field that
 * holds it (the year built) until a person saves it; the API checks the role (deal lead or analyst) and audits it.
 */
function HistoryStartForm({ dealId, start, t }: { dealId: string; start: NonNullable<PackMetricsView['historyStart']>; t: I18n }) {
  const c = t.m.finances.historyStart;
  const year = start.year ?? start.suggested?.year;
  return (
    <form action={saveHistoryStart.bind(null, dealId)} className="mt-2 flex flex-wrap items-end gap-3 rounded-xl border border-foreground/10 p-4 text-sm">
      <label className="flex flex-col gap-1 font-medium">
        {c.question}
        <input name="year" type="number" inputMode="numeric" min={1800} max={new Date().getUTCFullYear()} defaultValue={year ?? ''} className="w-32 rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        <span className="text-xs font-normal text-muted-foreground">
          {start.year !== null
            ? t.fill(c.setTo, { year: start.year })
            : start.suggested
              ? t.fill(c.prefilled, { from: t.inText(start.suggested.from) })
              : c.fallback}
        </span>
      </label>
      <Button type="submit" name="intent" value="save" size="sm">{c.save}</Button>
      {start.year !== null ? <Button type="submit" name="intent" value="clear" size="sm" variant="outline">{c.clear}</Button> : null}
    </form>
  );
}

function PackMetricsCard({ dealId, report, marketRents, canWrite, t }: { dealId: string; report: PackMetricsView; marketRents: MarketRentsOffer | null; canWrite: boolean; t: I18n }) {
  const c = t.m.finances.pack;
  const packTitles: Record<string, string> = c.titles;
  const shown = (metric: PackMetricsView['metrics'][number]) =>
    metric.value === null
      ? '—'
      : metric.unit === 'MONEY'
        ? formatMoney({ amount: metric.value, currency: report.currency })
        : metric.unit === 'RATIO'
          ? formatRatio(metric.value)
          : formatDecimal(metric.value);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
        <CardTitle>{packTitles[report.calculator] ?? c.titles.other}</CardTitle>
        <CardDescription>
          {t.fill(c.description, { source: report.calculator === 'saas-metrics' ? c.sourceSaas : c.sourceIndustry, currency: report.currency, version: report.version })}
        </CardDescription>
        </div>
        {marketRents ? <MarketRentsButton dealId={dealId} offer={marketRents} /> : null}
      </CardHeader>
      <CardContent>
        {report.metrics.length === 0 ? null : (
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {report.metrics.map((metric) => (
            <div key={metric.key} className="flex flex-col gap-1 rounded-xl border border-foreground/10 p-4">
              <dt className="text-xs font-bold uppercase tracking-wide text-slate-text">{metric.label}</dt>
              <dd className="text-2xl font-extrabold tracking-tight" data-numeric>
                {shown(metric)}
              </dd>
              <dd className="text-xs text-muted-foreground">
                {metric.value === null ? metric.unavailableReason : t.fill(c.metricHow, { formula: metric.formula, count: metric.sourceCount })}
              </dd>
              {metric.value === null ? null : <MetricSource dealId={dealId} metric={metric} />}
            </div>
          ))}
        </dl>
        )}
        {hasHistory(report) && report.history ? (
          <div className={report.metrics.length === 0 ? 'flex flex-col gap-2' : 'mt-6 flex flex-col gap-2'}>
            <h3 className="text-body font-semibold">{report.history.years.length > 5 ? t.fill(c.everyYear, { count: report.history.years.length }) : c.yearsSideBySide}</h3>
            <HistoryTable history={report.history} currency={report.currency} />
            {canWrite ? <HistoryStartForm dealId={dealId} start={report.historyStart ?? { year: null, suggested: null }} t={t} /> : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

const PRICING_MODELS = ['per_seat', 'usage', 'outcome', 'platform_flat'] as const;
/** Months the decomposition table shows (newest last); the API returns every tagged month. */
const PRICING_MONTHS = 12;

/**
 * The pricing-model lens's ARR decomposition (T-219), beside the ARR reconciliation: shares by model at the latest
 * month, ARR by model per month against billed ARR, and seat trends at the top customers. Shown only with the lens
 * on; the API returns nothing otherwise.
 */
function PricingModelCard({ view, t }: { view: PricingModelView; t: I18n }) {
  const c = t.m.finances.pricingModel;
  const money = (amount: string | null) => (amount === null ? '—' : formatMoney({ amount, currency: view.currency }));
  const months = view.periods.slice(-PRICING_MONTHS);
  return (
    <Card id="pricing-model" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {c.title}
          {view.periods.some((period) => !period.reconciles) ? <Badge variant="danger">{c.unreconciled}</Badge> : <Badge variant="calculation">{c.reconciled}</Badge>}
        </CardTitle>
        <CardDescription>{t.fill(c.description, { month: view.latest })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <dl className="grid gap-2 sm:grid-cols-5">
          {[...PRICING_MODELS, 'untagged' as const].map((model) => (
            <div key={model} className="flex flex-col">
              <dt className="text-muted-foreground">{c.models[model]}</dt>
              <dd className="font-medium">{formatRatio(view.latestShares[model])}</dd>
            </div>
          ))}
        </dl>
        {view.untaggedLines > 0 ? <p className="text-muted-foreground">{t.fill(c.untagged, { count: String(view.untaggedLines) })}</p> : null}
        <DataTable label={c.periodsAria} scroll>
          <THead>
            <Tr>
              <Th>{c.month}</Th>
              {PRICING_MODELS.map((model) => (
                <Th key={model}>{c.models[model]}</Th>
              ))}
              <Th>{c.models.untagged}</Th>
              <Th>{c.composed}</Th>
              <Th>{c.billed}</Th>
              <Th>{c.status}</Th>
            </Tr>
          </THead>
          <TBody>
            {months.map((period) => (
              <Tr key={period.month}>
                <Td>{period.month}</Td>
                {PRICING_MODELS.map((model) => (
                  <Td key={model}>{money(period.byModel[model])}</Td>
                ))}
                <Td>{money(period.untaggedArr)}</Td>
                <Td>{money(period.composedArr)}</Td>
                <Td>{money(period.billedArr)}</Td>
                <Td>{period.reconciles ? <Badge variant="calculation">{c.reconciles}</Badge> : <Badge variant="danger">{c.doesNotReconcile}</Badge>}</Td>
              </Tr>
            ))}
          </TBody>
        </DataTable>
        {view.mismatchedLines.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {view.mismatchedLines.map((line) => (
              <li key={line.lineId}>{t.fill(c.mismatch, { line: line.lineId, customer: line.customer, tagged: money(line.taggedAmount), amount: money(line.lineAmount) })}</li>
            ))}
          </ul>
        ) : null}
        <DataTable label={c.seatsAria}>
          <THead>
            <Tr>
              <Th>{c.customer}</Th>
              <Th>{c.seats}</Th>
              <Th>{c.arr}</Th>
              <Th>{c.pricePerSeat}</Th>
              <Th>{c.status}</Th>
            </Tr>
          </THead>
          <TBody>
            {view.seatTrends.map((trend) => (
              <Tr key={trend.customer}>
                <Td>{trend.customer}</Td>
                <Td>{trend.seatsFirst !== null ? `${trend.seatsFirst} → ${trend.seatsLast ?? '—'}` : '—'}</Td>
                <Td>{trend.arrFirst !== null ? `${money(trend.arrFirst)} → ${money(trend.arrLast)}` : '—'}</Td>
                <Td>{trend.pricePerSeatFirst !== null ? `${money(trend.pricePerSeatFirst)} → ${money(trend.pricePerSeatLast)}` : '—'}</Td>
                <Td>
                  <Badge variant={trend.status === 'ERODING' ? 'danger' : 'neutral'}>{c.seatStatus[trend.status]}</Badge>
                </Td>
              </Tr>
            ))}
          </TBody>
        </DataTable>
        <p className="text-xs text-muted-foreground">{c.note}</p>
      </CardContent>
    </Card>
  );
}

export default async function DealFinancesPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const t = await getI18n();
  const c = t.m.finances;
  const outcomes: Record<string, string> = c.outcomes;
  const search = await searchParams;
  const asOf = parseMonthParam(search['asOf']);
  const open = typeof search['open'] === 'string' && SECTION_ID.test(search['open']) ? search['open'] : undefined;
  const outcome = typeof search['outcome'] === 'string' ? outcomes[search['outcome']] : undefined;
  const [result, cohorts, pack, balanceSheet, parties, pricing] = await Promise.all([
    metricsApi.summary(dealId, asOf),
    metricsApi.cohorts(dealId, asOf),
    metricsApi.pack(dealId),
    apiGet<BalanceSheetView>(`/v1/deals/${encodeURIComponent(dealId)}/balance-sheet-items`),
    dealsApi.parties(dealId),
    metricsApi.pricingModel(dealId),
  ]);
  // The pricing-model lens (T-219): present only when the pact's lens selection has it on.
  const pricingModel = pricing.kind === 'ok' ? pricing.data.pricingModel : null;
  const packMetrics = pack.kind === 'ok' ? pack.data : null;
  // Market rents (T-158): offered on a multifamily pact's metrics to the buyer team's writers; the API re-checks.
  const viewerRole = packMetrics ? (await dealViewer(dealId)).role : null;
  const marketStatus = can.draft(viewerRole) && packMetrics?.metrics.some((metric) => metric.key === 'market_rent_annual') ? await marketRentsStatus(dealId) : null;
  const marketRents = marketStatus?.kind === 'ok' ? marketRentsOffer(marketStatus.data) : null;
  // Subscription metrics (ARR, retention, churn) only for subscription businesses (batch 2).
  const companyType = parties.kind === 'ok' ? ((parties.data.items.find((party) => party.role === 'SELLER')?.companyType as CompanyType | null | undefined) ?? null) : null;
  const subscription = hasSubscriptionMetrics(companyType);

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">
          <Glossed text={subscription ? c.descriptionSubscription : c.descriptionPack} />
        </p>
      </div>

      {packMetrics && (packMetrics.metrics.length > 0 || hasHistory(packMetrics)) ? <PackMetricsCard dealId={dealId} report={packMetrics} marketRents={marketRents} canWrite={can.draft(viewerRole)} t={t} /> : null}

      {/* Buyer-side only: the API refuses roles without analysis access, and then nothing shows. */}
      {balanceSheet.kind === 'ok' ? <DebtAndCashCard dealId={dealId} view={balanceSheet.data} t={t} /> : null}

      {subscription ? (
      <form method="get" className="flex items-end gap-3 text-sm" aria-label={c.asOfAria}>
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">{c.asOf}</span>
          <input
            type="month"
            name="asOf"
            defaultValue={result.kind === 'ok' ? result.data.report.asOfMonth : (asOf ?? '')}
            className="rounded-md border border-border bg-background px-2 py-1"
          />
        </label>
        <Button variant="outline" size="sm" type="submit">
          {c.apply}
        </Button>
      </form>
      ) : null}

      {outcome ? (
        <p className="rounded-md border border-border px-3 py-2 text-sm">{outcome}</p>
      ) : null}

      {!subscription ? null : result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : result.data.report.series.length === 0 ? (
        <EmptyState
          title={c.noBilling}
          description={c.noBillingDescription}
        />
      ) : (
        <>
          <section
            className="grid gap-4 md:grid-cols-2 lg:grid-cols-4"
            aria-label={c.headlineAria}
          >
            {HEADLINE.map((key) => result.data.report.metrics.find((metric) => metric.key === key))
              .filter((metric): metric is MetricView => metric !== undefined)
              .map((metric) => (
                <MetricCard key={metric.key} dealId={dealId} metric={metric} asOf={asOf} open={open} t={t} />
              ))}
          </section>

          <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <Card>
              <CardHeader className="flex flex-row items-center gap-3">
                <IconTile accent="indigo">
                  <TrendingUp />
                </IconTile>
                <div>
                  <CardTitle>
                    <Slots text={c.arrOverTime} slots={{ arr: <Term term="ARR" /> }} />
                  </CardTitle>
                  <CardDescription>{c.arrOverTimeDescription}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <LineChart
                  label={c.arrChart}
                  categories={result.data.report.series.map((point) => point.month)}
                  currency={result.data.report.baseCurrency}
                  series={[{ name: c.arrSeries, values: result.data.report.series.map((point) => point.arr.amount) }]}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center gap-3">
                <IconTile accent="amber">
                  <PieChart />
                </IconTile>
                <div>
                  <CardTitle>{c.concentrationChartTitle}</CardTitle>
                  <CardDescription>{c.concentrationChartDescription}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <DonutChart
                  label={c.concentrationChart}
                  slices={concentrationSlices(result.data.report.customers, c.allOthers)}
                />
              </CardContent>
            </Card>
          </div>

          <Reconciliation dealId={dealId} data={result.data} pageAsOf={asOf} t={t} />

          {pricingModel ? <PricingModelCard view={pricingModel} t={t} /> : null}

          {result.data.draftFinding ? (
            <Card id="draft-finding" className="scroll-mt-6">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {result.data.draftFinding.title}
                  <Badge variant="draft">{c.draftFinding.badge}</Badge>
                  <Badge variant="danger">{result.data.draftFinding.severity.toLowerCase()}</Badge>
                </CardTitle>
                <CardDescription>
                  {t.fill(c.draftFinding.proposedBy, { name: result.data.draftFinding.generatedBy })} {c.draftFinding.requires}
                  {result.data.draftFindingRecorded ? c.draftFinding.sent : c.draftFinding.recordToSend}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <p>{result.data.draftFinding.summary}</p>
                <ul className="flex flex-col gap-1">
                  {result.data.draftFinding.evidence.map((cited) => (
                    <li key={cited.evidenceId} className="flex gap-2">
                      <Badge variant="evidence">{c.draftFinding.cited}</Badge>
                      <EvidenceLink dealId={dealId} source={{ ...cited }} from={financesReturn(dealId, asOf, 'draft-finding')} />
                      <span className="text-muted-foreground">{cited.claim}</span>
                    </li>
                  ))}
                </ul>
                {result.data.draftFinding.omittedCitations > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t.fill(c.draftFinding.omitted, { count: result.data.draftFinding.omittedCitations })}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {result.data.report.bridge ? (
            <Card>
              <CardHeader className="flex flex-row items-center gap-3">
                <IconTile accent="teal">
                  <BarChart3 />
                </IconTile>
                <div>
                  <CardTitle>
                    <Slots text={c.bridge.title} slots={{ mrr: <Term term="MRR" /> }} />
                  </CardTitle>
                  <CardDescription>
                    {t.fill(c.bridge.description, { from: result.data.report.bridge.fromMonth, to: result.data.report.bridge.toMonth })}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <WaterfallChart
                  label={c.bridge.chart}
                  currency={result.data.report.bridge.opening.currency}
                  steps={[
                    { name: c.bridge.steps.opening, amount: result.data.report.bridge.opening.amount, kind: 'total' },
                    { name: c.bridge.steps.new, amount: result.data.report.bridge.newMrr.amount, kind: 'step' },
                    { name: c.bridge.steps.expansion, amount: result.data.report.bridge.expansion.amount, kind: 'step' },
                    { name: c.bridge.steps.reactivation, amount: result.data.report.bridge.reactivation.amount, kind: 'step' },
                    { name: c.bridge.steps.contraction, amount: negate(result.data.report.bridge.contraction.amount), kind: 'step' },
                    { name: c.bridge.steps.churn, amount: negate(result.data.report.bridge.churned.amount), kind: 'step' },
                    { name: c.bridge.steps.closing, amount: result.data.report.bridge.closing.amount, kind: 'total' },
                  ]}
                />
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground">{c.bridge.showNumbers}</summary>
                <DataTable label={c.bridge.chart}>
                  <TBody>
                    {(
                      [
                        [c.bridge.rows.opening, result.data.report.bridge.opening],
                        [c.bridge.rows.new, result.data.report.bridge.newMrr],
                        [c.bridge.rows.expansion, result.data.report.bridge.expansion],
                        [c.bridge.rows.reactivation, result.data.report.bridge.reactivation],
                        [c.bridge.rows.contraction, result.data.report.bridge.contraction],
                        [c.bridge.rows.churn, result.data.report.bridge.churned],
                        [c.bridge.rows.closing, result.data.report.bridge.closing],
                      ] as const
                    ).map(([label, value]) => (
                      <Tr key={label}>
                        <Td>
                          <Glossed text={label} />
                        </Td>
                        <Td numeric className="font-mono">{formatMoney(value)}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </DataTable>
                </details>
              </CardContent>
            </Card>
          ) : null}

          <Card id="concentration" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>{c.concentration.title}</CardTitle>
              <CardDescription>{t.fill(c.concentration.description, { month: result.data.report.asOfMonth })}</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable label={c.concentration.title}>
                <THead>
                  <Tr>
                    <Th>{c.concentration.customer}</Th>
                    <Th>
                      <Term term="ARR" />
                    </Th>
                    <Th>{c.concentration.share}</Th>
                    <Th>{c.concentration.sourceLines}</Th>
                  </Tr>
                </THead>
                <TBody>
                  {result.data.report.customers.slice(0, 10).map((customer) => (
                    <Tr key={customer.customerId}>
                      <Td>
                        {customer.customerName ?? customer.customerId}
                        <span className="ml-2 font-mono text-xs text-muted-foreground">
                          {customer.customerId}
                        </span>
                      </Td>
                      <Td className="font-mono">{formatMoney(customer.arr)}</Td>
                      <Td>{formatRatio(customer.share)}</Td>
                      <Td>
                        {customer.contributions.map((contribution) => (
                          <div key={contribution.ref.evidenceId}>
                            <EvidenceLink dealId={dealId} source={contribution.ref} from={financesReturn(dealId, asOf, 'concentration')} />
                            {contribution.fx
                              ? t.fill(c.concentration.fx, { original: formatMoney(contribution.original), rate: contribution.fx.rate, source: contribution.fx.source, date: contribution.fx.rateDate })
                              : ''}
                          </div>
                        ))}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </DataTable>
            </CardContent>
          </Card>

          {cohorts.kind === 'ok' && cohorts.data.rows.length > 0 ? (
            <Card>
              <CardHeader className="flex flex-row items-center gap-3">
                <IconTile accent="indigo">
                  <Grid3x3 />
                </IconTile>
                <div>
                  <CardTitle>{c.cohorts.title}</CardTitle>
                  <CardDescription>
                    {t.fill(c.cohorts.description, { formula: cohorts.data.formula })}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 overflow-x-auto">
                <HeatmapChart
                  label={c.cohorts.chart}
                  rows={cohorts.data.rows.map((row) => (row.openingBalance ? `≤ ${row.cohort}` : row.cohort))}
                  columns={Array.from({ length: Math.max(...cohorts.data.rows.map((row) => row.cells.length), 0) }, (_, index) => `M${index}`)}
                  cells={cohorts.data.rows.map((row) => row.cells.map((cell) => cell.revenueRetention))}
                  height={Math.max(220, cohorts.data.rows.length * 34 + 70)}
                />
                <details className="text-xs">
                  <summary className="cursor-pointer text-sm text-muted-foreground">{c.cohorts.showTable}</summary>
                <DataTable label={c.cohorts.chart}>
                  <THead>
                    <Tr>
                      <Th>{c.cohorts.cohort}</Th>
                      <Th>{c.cohorts.logos}</Th>
                      <Th>
                        <Slots text={c.cohorts.starting} slots={{ mrr: <Term term="MRR" /> }} />
                      </Th>
                      <Th>{c.cohorts.retention}</Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {cohorts.data.rows.map((row) => (
                      <Tr key={row.cohort}>
                        <Td className="font-mono">
                          {row.openingBalance ? `≤ ${row.cohort}` : row.cohort}
                        </Td>
                        <Td>{row.customers}</Td>
                        <Td className="font-mono">{formatMoney(row.startingMrr)}</Td>
                        <Td className="font-mono">
                          {row.cells.map((cell) => formatRatio(cell.revenueRetention)).join(' · ')}
                        </Td>
                      </Tr>
                    ))}
                  </TBody>
                </DataTable>
                </details>
              </CardContent>
            </Card>
          ) : null}

          <Card id="exclusions" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>{c.exclusions.title}</CardTitle>
              <CardDescription>{result.data.report.inclusionPolicy}</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {result.data.report.exclusions.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-muted-foreground">
                  {c.exclusions.none}
                </p>
              ) : (
                <DataTable label={c.exclusions.title}>
                  <THead>
                    <Tr>
                      <Th>{c.exclusions.sourceRecord}</Th>
                      <Th>{c.exclusions.reason}</Th>
                      <Th>{c.exclusions.detail}</Th>
                      <Th>{c.exclusions.monthlyAmount}</Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {result.data.report.exclusions.slice(0, 100).map((exclusion) => (
                      <Tr key={`${exclusion.ref.evidenceId}-${exclusion.reason}`}>
                        <Td>
                          <EvidenceLink dealId={dealId} source={exclusion.ref} from={financesReturn(dealId, asOf, 'exclusions')} />
                        </Td>
                        <Td>
                          {EXCLUSION_LABELS[exclusion.reason] ?? exclusion.reason}
                        </Td>
                        <Td className="text-muted-foreground">{exclusion.detail}</Td>
                        <Td className="font-mono">
                          {formatMoney(exclusion.monthlyAmount)}
                        </Td>
                      </Tr>
                    ))}
                  </TBody>
                </DataTable>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
