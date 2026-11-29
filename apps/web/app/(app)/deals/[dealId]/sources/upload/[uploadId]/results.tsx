import type { ImportResultsView } from '@pactlab/contracts';
import type { TargetDefinition } from '@pactlab/domain';
import Link from 'next/link';
import { formatDecimal, formatMoney, formatRatio } from '../../../../../metrics/_lib/format';
import type { MetricsSummaryView, PackMetricsView } from '../../../../../metrics/_lib/api';
import { EN, type I18n } from '../../../../../../../lib/i18n';
import { Slots } from '../../../../_lib/slots';
import { AskSellerButton } from '../../../../_lib/ask-seller';
import { missingImports, needsLabel, requestNote } from '../../../../_lib/property-metrics';
import { formatNumber, formatMonth } from '@pactlab/domain';

const count = { format: (value: number | bigint) => formatNumber(value) };
/** A month as "Jan 2026"; a year (a statement by year) as itself. */
const monthName = (period: string) => (/^\d{4}$/.test(period) ? period : formatMonth(period));

/** The subscription figures worth a first look, in order. */
const SUBSCRIPTION_HEADLINE = ['ARR', 'MRR', 'ACTIVE_CUSTOMERS', 'NRR', 'GRR', 'ARPA'];

export interface ShownMetric {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly how: string;
  /** The imports a missing figure needs (industry metrics only). */
  readonly needs?: readonly string[];
}

/** The metrics this data feeds, as figures a person can read, each with how it was worked out. */
export function shownMetrics(results: Pick<ImportResultsView, 'metrics'>, subscription: MetricsSummaryView | null, industry: PackMetricsView | null): ShownMetric[] {
  if (results.metrics === 'SUBSCRIPTION' && subscription) {
    return SUBSCRIPTION_HEADLINE.flatMap((key) => {
      const metric = subscription.report.metrics.find((entry) => entry.key === key);
      if (!metric) return [];
      const value =
        metric.value === null ? '—' : metric.unit === 'MONEY' ? formatMoney({ amount: metric.value, currency: metric.currency ?? subscription.report.baseCurrency }) : metric.unit === 'RATIO' ? formatRatio(metric.value) : formatDecimal(metric.value);
      return [{ key, label: metric.label, value, how: metric.value === null ? (metric.unavailableReason ?? 'Not enough data yet') : metric.formula }];
    });
  }
  if (results.metrics === 'INDUSTRY' && industry) {
    return industry.metrics.map((metric) => ({
      key: metric.key,
      label: metric.label,
      value:
        metric.value === null ? '—' : metric.unit === 'MONEY' ? formatMoney({ amount: metric.value, currency: industry.currency }) : metric.unit === 'RATIO' ? formatRatio(metric.value) : formatDecimal(metric.value),
      how: metric.value === null ? (metric.needs?.length ? `Needs ${needsLabel(metric.needs)}.` : (metric.unavailableReason ?? 'Not enough data yet')) : `${metric.formula} · ${count.format(metric.sourceCount)} records`,
      ...(metric.value === null && metric.needs?.length ? { needs: metric.needs } : {}),
    }));
  }
  return [];
}

/**
 * After an import: what Pactlab picked up, what it worked out from it and where it shows (Kumar, 2026-11-25: "it shd
 * show me what it picked up, what metrics it derived and how it will show"). Figures come from the metric engines
 * and code; nothing here is model text.
 */
export function ImportResults({
  dealId,
  uploadId,
  definition,
  results,
  metrics,
  metricsHidden,
  canDelete,
  justImported,
  checked = false,
  askSeller = false,
  requested = new Set<string>(),
  t = EN,
}: {
  dealId: string;
  uploadId: string;
  definition: Pick<TargetDefinition, 'label'>;
  results: ImportResultsView;
  metrics: readonly ShownMetric[];
  /** The reader cannot see metrics (the seller's side): said, not hidden silently. */
  metricsHidden: boolean;
  canDelete: boolean;
  justImported: boolean;
  /** The pack's industry checks ran on the import (T-060). */
  checked?: boolean;
  /** The buyer team with a seller on the pact: missing figures can be asked of the seller (Kumar, 2026-11-25). */
  askSeller?: boolean;
  /** Import ids already asked for in an open request. */
  requested?: ReadonlySet<string>;
  t?: I18n;
}) {
  const c = t.m.sources.results;
  const stillMissing = missingImports(metrics.map((metric) => ({ label: metric.label, value: metric.needs ? null : metric.value, needs: metric.needs }))).filter((entry) => !requested.has(entry.id));
  const { run } = results;
  const deleted = results.status === 'WITHDRAWN';
  return (
    <section aria-labelledby="picked-up" className="flex flex-col gap-4 rounded-lg border border-emerald-200 bg-emerald-50/40 px-4 py-4 text-sm">
      <div className="flex flex-col gap-1">
        <h3 id="picked-up" className="text-base font-semibold">
          {c.heading}
        </h3>
        {justImported ? (
          <p role="status" className="text-emerald-900">
            {t.fill(c.justImported, { label: definition.label, created: count.format(run.recordsCreated), unchanged: count.format(run.recordsUnchanged) })}
            {checked ? c.checked : ''}
          </p>
        ) : null}
        <p>
          {deleted
            ? t.fill(c.deleted, { count: count.format(run.recordsSeen) })
            : t.fill(c.active, { count: count.format(results.activeRecords), label: t.inText(definition.label) })}
          {run.issuesCount > 0 ? t.fill(c.left, { count: count.format(run.issuesCount) }) : ''}
        </p>
      </div>

      {results.sample && results.sample.rows.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="font-medium">{t.fill(c.firstRecords, { count: results.sample.rows.length })}</span>
          <div className="overflow-x-auto rounded-md border border-border bg-background">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/60">
                <tr>
                  {results.sample.fields.map((field) => (
                    <th key={field.name} scope="col" className="whitespace-nowrap px-2 py-1 font-medium">
                      {field.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {results.sample.rows.map((row, index) => (
                  <tr key={index}>
                    {row.map((cell, at) => (
                      <td key={at} className="whitespace-nowrap px-2 py-1" data-numeric>
                        {cell ?? <span className="text-muted-foreground">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : results.sample === null ? (
        <p className="text-muted-foreground">{c.peopleOnly}</p>
      ) : null}

      {results.pnlMonths && results.pnlMonths.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="font-medium">{c.pnlTitle}</span>
          <span className="text-xs text-muted-foreground">{c.pnlNote}</span>
          <div className="overflow-x-auto rounded-md border border-border bg-background">
            <table className="w-full text-right text-xs" aria-label={c.pnlAria}>
              <thead className="bg-muted/60">
                <tr>
                  <th scope="col" className="px-2 py-1 text-left font-medium">
                    {c.period}
                  </th>
                  {Object.values(c.pnlColumns).map((label) => (
                    <th key={label} scope="col" className="whitespace-nowrap px-2 py-1 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {results.pnlMonths.map((month) => (
                  <tr key={month.month} data-numeric>
                    <th scope="row" className="px-2 py-1 text-left font-medium">
                      {monthName(month.month)}
                    </th>
                    {[month.revenue, month.costOfRevenue, month.grossProfit, month.operatingExpenses, month.operatingIncome, month.netIncome].map((value, at) => (
                      <td key={at} className="px-2 py-1">
                        {formatDecimal(value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {!deleted && results.metrics ? (
        <div className="flex flex-col gap-2">
          <span className="font-medium">{c.metricsTitle}</span>
          {metricsHidden ? (
            <p className="text-muted-foreground">{c.metricsHidden}</p>
          ) : metrics.length > 0 ? (
            <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {metrics.map((metric) => (
                <div key={metric.key} className="flex flex-col gap-0.5 rounded-md border border-border bg-background px-3 py-2">
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{metric.label}</dt>
                  <dd className="text-lg font-semibold" data-numeric>
                    {metric.value}
                  </dd>
                  <dd className="text-xs text-muted-foreground">{metric.how}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground">{c.metricsPending}</p>
          )}
          {!metricsHidden && stillMissing.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-amber/40 bg-amber/5 px-3 py-2">
              <span>
                {t.fill(c.stillNeed, { what: needsLabel(stillMissing.map((entry) => entry.id)) })}
              </span>
              {askSeller ? (
                <AskSellerButton dealId={dealId} items={stillMissing.map((entry) => entry.id)} note={stillMissing.map((entry) => requestNote([entry.id], entry.metrics)).join('\n')} label={c.askSeller} copy={t.m.dealsHub.askSeller} />
              ) : (
                <Link href={`/deals/${dealId}/sources/upload`} className="underline">
                  {c.importIt}
                </Link>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {!deleted ? (
        <div className="flex flex-col gap-1">
          <span className="font-medium">{c.whereShows}</span>
          <ul className="flex list-disc flex-col gap-0.5 pl-5">
            {results.metrics && !metricsHidden ? (
              <li>
                <Slots
                  text={c.financesLine}
                  slots={{
                    link: (
                      <Link href={`/deals/${dealId}/finances`} className="underline">
                        {c.finances}
                      </Link>
                    ),
                  }}
                />
              </li>
            ) : null}
            {results.pnlMonths ? <li>{c.pnlLine}</li> : null}
            <li>
              <Slots
                text={c.evidenceLine}
                slots={{
                  link: (
                    <Link href={`/deals/${dealId}/evidence`} className="underline">
                      {c.evidence}
                    </Link>
                  ),
                }}
              />
            </li>
            {results.findings !== null ? (
              <li>
                <Slots
                  text={t.fill(c.findingsLine, { detail: results.findings === 0 ? c.findingsNone : t.fill(c.findingsCite, { count: count.format(results.findings) }) })}
                  slots={{
                    link: (
                      <Link href={`/deals/${dealId}/findings`} className="underline">
                        {c.findings}
                      </Link>
                    ),
                  }}
                />
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {!deleted && canDelete ? (
        <p className="text-muted-foreground">
          <Slots
            text={c.doesntLookRight}
            slots={{
              link: (
                <Link href={`/deals/${dealId}/sources/upload/${uploadId}?delete=1#delete`} className="font-medium text-foreground underline">
                  {c.deleteAndImport}
                </Link>
              ),
            }}
          />
        </p>
      ) : null}
    </section>
  );
}
