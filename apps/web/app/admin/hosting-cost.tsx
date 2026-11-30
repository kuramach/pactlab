import type { EnvironmentPower, Page } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent } from '@pactlab/ui';
import { Suspense } from 'react';
import { type I18n } from '../../lib/i18n';
import { getI18n } from '../../lib/i18n/server';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../_components/pager';
import { apiGet } from '../(app)/deals/_lib/api';
import { ApiState } from '../(app)/deals/_lib/states';
import { deleteCostRate, refreshHostingCost, setCostRate } from './cost-actions';
import { formatAmount } from '@pactlab/domain';

interface Row { key: string; label: string; amount: string }
interface MeteredRow { key: string; label: string; detail?: string | null; ai: string; storage: string; total: string; runs: number; inputTokens: number; outputTokens: number; gbMonths: string }
interface Rate { id: string; kind: 'BEDROCK_INPUT_PER_MTOK' | 'BEDROCK_OUTPUT_PER_MTOK' | 'S3_STORAGE_GB_MONTH'; key: string; unitPrice: string; currency: string; effectiveFrom: string; sourceNote: string }
interface CostView {
  period: { from: string; to: string; granularity: 'DAILY' | 'MONTHLY'; environment: string | null };
  source: { configured: boolean; environment: string; refreshing: boolean; lastAttemptAt: string | null; lastStatus: string | null; lastError: string | null; lastSuccessAt: string | null };
  environments: string[];
  actual: { total: string; currency: string; environments: string[]; byMonth: { month: string; total: string; byEnvironment: Record<string, string>; estimated: boolean }[]; byEnvironment: Row[]; byService: Row[] };
  metered: { total: string; ai: string; storage: string; missingRates: string[] };
  shared: { environment: string; actual: string; metered: string; unallocated: string } | null;
  bedrockCheck: { actual: string; metered: string } | null;
  rates: Rate[];
  /** Awake, paused or hibernated per environment (ADR 0063); null where no state is readable. */
  environmentPower: EnvironmentPower[] | null;
}

const cell = 'px-3 py-2 align-top';
/** AWS bills in US dollars: `$1,234.50`, through the shared formatter (T-170). */
const usd = (amount: string) => formatAmount(amount, 'USD', { display: 'symbol', fraction: 'minor' });
const iso = (date: Date) => date.toISOString().slice(0, 10);
const month = (date: Date, offset: number) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
const field = 'rounded-md border border-border bg-background px-2 py-1 text-sm';
/** A model ID as a field's placeholder: an identifier, not copy. */
const MODEL_ID_EXAMPLE = 'us.anthropic.claude-sonnet-5-5';
const RATE_KINDS: Rate['kind'][] = ['BEDROCK_INPUT_PER_MTOK', 'BEDROCK_OUTPUT_PER_MTOK', 'S3_STORAGE_GB_MONTH'];
const envLabel = (t: I18n, environment: string) => (t.m.admin.cost.environmentNames as Record<string, string>)[environment] ?? environment;

export const PERIODS = ['this-month', 'last-month', '3m', '6m', '12m', 'custom'] as const;

/** [from, to) for a preset, or the custom dates; whole months, UTC. */
export function periodOf(preset: string, from: string, to: string, now = new Date()): { from: string; to: string } {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (preset === 'custom' && day.test(from) && day.test(to) && from < to) return { from, to };
  const months = preset === 'last-month' ? -1 : preset === '3m' ? -2 : preset === '6m' ? -5 : preset === '12m' ? -11 : 0;
  return preset === 'last-month' ? { from: iso(month(now, -1)), to: iso(month(now, 0)) } : { from: iso(month(now, months)), to: iso(month(now, 1)) };
}

/** A bar for a share of the largest row: the table carries the numbers. */
function Bar({ amount, max }: { amount: string; max: number }) {
  const width = max > 0 ? Math.max(1, Math.round((Number(amount) / max) * 100)) : 0;
  return (
    <div aria-hidden className="h-2 w-full rounded bg-muted">
      <div className="h-2 rounded bg-indigo" style={{ width: `${width}%` }} />
    </div>
  );
}

function SpendTable({ label, rows, environments, t }: { label: string; rows: Row[]; environments?: boolean; t: I18n }) {
  const max = Math.max(0, ...rows.map((row) => Number(row.amount)));
  return (
    <table className="w-full text-left text-sm" aria-label={label}>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t border-border">
            <td className={`${cell} w-1/3`}>{environments ? envLabel(t, row.label) : row.label}</td>
            <td className={`${cell} w-1/2`}>
              <Bar amount={row.amount} max={max} />
            </td>
            <td className={`${cell} text-right font-mono`}>{usd(row.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Each environment's state and its cost while hibernated (ADR 0063): live is always on. */
function EnvironmentPowerTable({ rows, t }: { rows: EnvironmentPower[]; t: I18n }) {
  const c = t.m.admin.cost;
  return (
    <table className="w-full text-left text-sm" aria-label={c.environmentStates}>
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th className={cell}>{c.environment}</th>
          <th className={cell}>{c.state}</th>
          <th className={cell}>{c.since}</th>
          <th className={`${cell} text-right`}>{c.hibernatedCost}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.environment} className="border-t border-border">
            <td className={cell}>{envLabel(t, row.environment)}</td>
            <td className={cell}>
              {row.alwaysOn ? (
                <span className="font-medium">{c.alwaysOn}</span>
              ) : row.power ? (
                <span className="font-medium">{c.power[row.power]}</span>
              ) : (
                <span className="text-muted-foreground">{row.unreadable === 'NOT_CONFIGURED' ? c.notReadable : c.couldNotRead}</span>
              )}
              {row.hibernation ? <div className="text-xs text-muted-foreground">{t.fill(c.snapshot, { snapshot: row.hibernation.snapshot })}</div> : null}
            </td>
            <td className={cell}>{row.since ? t.dateTime(row.since) : '—'}</td>
            <td className={`${cell} text-right font-mono`}>
              {row.alwaysOn ? (
                <span className="text-muted-foreground">{c.neverHibernates}</span>
              ) : row.costWhileHibernated ? (
                <span title={row.costWhileHibernated.lines.map((line) => `${line.item}: ${usd(line.low)}–${usd(line.high)} (${line.basis})`).join('\n')}>
                  {usd(row.costWhileHibernated.low)}–{usd(row.costWhileHibernated.high)}
                </span>
              ) : (
                '—'
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MeteredTable({ label, rows, show, t }: { label: string; rows: MeteredRow[]; show: 'all' | 'ai'; t: I18n }) {
  const c = t.m.admin.cost;
  if (rows.length === 0) return <p className="px-4 py-3 text-sm text-muted-foreground">{c.noMetered}</p>;
  return (
    <table className="w-full text-left text-sm" aria-label={label}>
      <thead className="text-xs uppercase tracking-wide text-muted-foreground">
        <tr>
          <th className={cell}>{label}</th>
          <th className={`${cell} text-right`}>{c.aiRuns}</th>
          <th className={`${cell} text-right`}>{c.tokens}</th>
          {show === 'all' ? <th className={`${cell} text-right`}>{c.storageGb}</th> : null}
          <th className={`${cell} text-right`}>{c.aiEst}</th>
          {show === 'all' ? <th className={`${cell} text-right`}>{c.storageEst}</th> : null}
          <th className={`${cell} text-right`}>{c.totalEst}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t border-border">
            <td className={cell}>
              {row.label}
              {row.detail ? <div className="text-xs text-muted-foreground">{row.detail}</div> : null}
            </td>
            <td className={`${cell} text-right font-mono`}>{t.number(row.runs)}</td>
            <td className={`${cell} text-right font-mono`}>
              {t.number(row.inputTokens)} / {t.number(row.outputTokens)}
            </td>
            {show === 'all' ? <td className={`${cell} text-right font-mono`}>{row.gbMonths}</td> : null}
            <td className={`${cell} text-right font-mono`}>{usd(row.ai)}</td>
            {show === 'all' ? <td className={`${cell} text-right font-mono`}>{usd(row.storage)}</td> : null}
            <td className={`${cell} text-right font-mono font-semibold`}>{usd(row.total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * One metered breakdown, priced and summed in the database, most expensive first, with its own
 * pager (T-126). Each section loads on its own (Suspense), after the summary above it.
 */
function MeteredSection(props: { dimension: 'organization' | 'pact' | 'person' | 'auth' | 'model' | 'job' | 'pact_job'; show: 'all' | 'ai'; period: { from: string; to: string }; search: Record<string, string | string[] | undefined>; t: I18n }) {
  const label = props.t.m.admin.cost.dimensions[props.dimension];
  return (
    <Suspense fallback={<p className="px-4 py-3 text-sm text-muted-foreground">{props.t.fill(props.t.m.admin.cost.loading, { label: props.t.inText(label) })}</p>}>
      <MeteredRows {...props} label={label} />
    </Suspense>
  );
}

async function MeteredRows({ dimension, label, show, period, search, t }: { dimension: string; label: string; show: 'all' | 'ai'; period: { from: string; to: string }; search: Record<string, string | string[] | undefined>; t: I18n }) {
  const position = readPage(search, dimension);
  const result = await apiGet<Page<MeteredRow>>(`/v1/admin/cost/metered/${dimension}?from=${period.from}&to=${period.to}${position.cursor ? `&${pageApiQuery(position)}` : ''}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  return (
    <>
      <MeteredTable label={label} rows={result.data.items} show={show} t={t} />
      <Pager label={t.fill(t.m.admin.cost.pages, { label })} base="/admin" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, position, keepParams(search), dimension)} />
    </>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-2 p-0">
        <div className="px-4 pt-4">
          <h3 className="text-sm font-semibold">{title}</h3>
          {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
        </div>
        <div className="overflow-x-auto pb-2">{children}</div>
      </CardContent>
    </Card>
  );
}

/**
 * Hosting cost (operator console): what AWS billed (Cost Explorer, every environment), what this
 * environment's own records meter (AI and storage, priced with the rates below, estimates), and the
 * shared rest, never spread.
 */
export async function HostingCost({ preset: asked, from, to, environment, search }: { preset: string; from: string; to: string; environment: string; search: Record<string, string | string[] | undefined> }) {
  const t = await getI18n();
  const c = t.m.admin.cost;
  const preset = PERIODS.some((key) => key === asked) ? asked : 'this-month';
  const period = periodOf(preset, from, to);
  const query = `&period=${preset}${preset === 'custom' ? `&from=${period.from}&to=${period.to}` : ''}${environment ? `&env=${environment}` : ''}`;
  const result = await apiGet<CostView>(`/v1/admin/cost?from=${period.from}&to=${period.to}${environment ? `&environment=${encodeURIComponent(environment)}` : ''}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const months = view.actual.byMonth;
  const maxMonth = Math.max(0, ...months.map((row) => Number(row.total)));

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 text-sm">
          <form className="flex flex-wrap items-end gap-3" aria-label={c.periodAndEnvironment}>
            <input type="hidden" name="tab" value="cost" />
            <label className="flex flex-col gap-1 font-medium">
              {c.period}
              <select name="period" defaultValue={preset} className={field}>
                {PERIODS.map((key) => (
                  <option key={key} value={key}>
                    {c.periods[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {c.fromCustom}
              <input type="date" name="from" defaultValue={period.from} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {c.toCustom}
              <input type="date" name="to" defaultValue={period.to} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {c.environment}
              <select name="env" defaultValue={environment} className={field}>
                <option value="">{c.all}</option>
                {view.environments.map((entry) => (
                  <option key={entry} value={entry}>
                    {envLabel(t, entry)}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" size="sm" variant="outline">
              {c.show}
            </Button>
          </form>
          <SourceStatus source={view.source} query={query} t={t} />
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{view.period.environment ? t.fill(c.awsBilledIn, { environment: envLabel(t, view.period.environment) }) : c.awsBilled}</p>
            <p className="font-mono text-2xl font-semibold">{usd(view.actual.total)}</p>
            <p className="text-xs text-muted-foreground">
              {t.fill(c.rangeBy, { from: view.period.from, to: view.period.to, by: view.period.granularity === 'DAILY' ? c.byDay : c.byWholeMonth })}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{c.meteredHere}</p>
            <p className="font-mono text-2xl font-semibold">{usd(view.metered.total)}</p>
            <p className="text-xs text-muted-foreground">
              {t.fill(c.meteredDetail, { ai: usd(view.metered.ai), storage: usd(view.metered.storage), environment: envLabel(t, view.source.environment) })}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{c.shared}</p>
            <p className="font-mono text-2xl font-semibold">{view.shared ? usd(view.shared.unallocated) : '—'}</p>
            <p className="text-xs text-muted-foreground">
              {view.shared
                ? t.fill(c.sharedDetail, { environment: envLabel(t, view.shared.environment), billed: usd(view.shared.actual), metered: usd(view.shared.metered) })
                : t.fill(c.sharedPending, { environment: envLabel(t, view.source.environment) })}
            </p>
          </CardContent>
        </Card>
      </div>

      {view.metered.missingRates.length > 0 ? (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {t.fill(c.missingRates, { rates: view.metered.missingRates.join(', ') })}
        </p>
      ) : null}
      {view.bedrockCheck ? (
        <p className="text-sm text-muted-foreground">
          {t.fill(c.bedrockCheck, { billed: usd(view.bedrockCheck.actual), environment: envLabel(t, view.source.environment), metered: usd(view.bedrockCheck.metered) })}
        </p>
      ) : null}

      {view.environmentPower ? (
        <Section title={c.environments} note={c.environmentsNote}>
          <EnvironmentPowerTable rows={view.environmentPower} t={t} />
        </Section>
      ) : null}
      <Section title={c.byMonth} note={c.byMonthNote}>
        {months.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">{c.noSpend}</p>
        ) : (
          <table className="w-full text-left text-sm" aria-label={c.spendByMonth}>
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className={cell}>{c.month}</th>
                {view.actual.environments.map((entry) => (
                  <th key={entry} className={`${cell} text-right`}>
                    {envLabel(t, entry)}
                  </th>
                ))}
                <th className={`${cell} w-1/4`} />
                <th className={`${cell} text-right`}>{c.total}</th>
              </tr>
            </thead>
            <tbody>
              {months.map((row) => (
                <tr key={row.month} className="border-t border-border">
                  <td className={cell}>
                    {row.month} {row.estimated ? <Badge variant="draft">{c.estimate}</Badge> : null}
                  </td>
                  {view.actual.environments.map((entry) => (
                    <td key={entry} className={`${cell} text-right font-mono`}>
                      {usd(row.byEnvironment[entry] ?? '0')}
                    </td>
                  ))}
                  <td className={cell}>
                    <Bar amount={row.total} max={maxMonth} />
                  </td>
                  <td className={`${cell} text-right font-mono font-semibold`}>{usd(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={c.byEnvironment} note={c.byEnvironmentNote}>
          <SpendTable label={c.spendByEnvironment} rows={view.actual.byEnvironment} environments t={t} />
        </Section>
        <Section title={c.byProduct} note={c.byProductNote}>
          <SpendTable label={c.spendByProduct} rows={view.actual.byService} t={t} />
        </Section>
      </div>

      <Section title={c.byOrganization} note={t.fill(c.byOrganizationNote, { environment: envLabel(t, view.source.environment) })}>
        <MeteredSection dimension="organization" show="all" period={period} search={search} t={t} />
      </Section>
      <Section title={c.byAuth} note={c.byAuthNote}>
        <MeteredSection dimension="auth" show="all" period={period} search={search} t={t} />
      </Section>
      <Section title={c.byPact}>
        <MeteredSection dimension="pact" show="all" period={period} search={search} t={t} />
      </Section>
      <Section title={c.byPerson} note={c.byPersonNote}>
        <MeteredSection dimension="person" show="all" period={period} search={search} t={t} />
      </Section>
      <Section title={c.byModel}>
        <MeteredSection dimension="model" show="ai" period={period} search={search} t={t} />
      </Section>
      <Section title={c.byJob} note={c.byJobNote}>
        <MeteredSection dimension="job" show="ai" period={period} search={search} t={t} />
      </Section>
      <Section title={c.byPactJob} note={c.byPactJobNote}>
        <MeteredSection dimension="pact_job" show="ai" period={period} search={search} t={t} />
      </Section>

      <Section title={c.rates} note={c.ratesNote}>
        <table className="w-full text-left text-sm" aria-label={c.rates}>
          <thead className="text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className={cell}>{c.what}</th>
              <th className={cell}>{c.modelOrClass}</th>
              <th className={`${cell} text-right`}>{c.price}</th>
              <th className={cell}>{c.from}</th>
              <th className={cell}>{c.source}</th>
              <th className={cell} />
            </tr>
          </thead>
          <tbody>
            {view.rates.map((rate) => (
              <tr key={rate.id} className="border-t border-border">
                <td className={cell}>{c.rateKinds[rate.kind]}</td>
                <td className={`${cell} font-mono text-xs`}>{rate.key}</td>
                <td className={`${cell} text-right font-mono`}>{rate.unitPrice}</td>
                <td className={cell}>{rate.effectiveFrom}</td>
                <td className={`${cell} text-xs text-muted-foreground`}>{rate.sourceNote || '—'}</td>
                <td className={cell}>
                  <form action={deleteCostRate.bind(null, rate.id)}>
                    <Button type="submit" size="sm" variant="ghost">
                      {c.delete}
                    </Button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={setCostRate} className="flex flex-wrap items-end gap-3 px-4 py-3 text-sm" aria-label={c.addRate}>
          <label className="flex flex-col gap-1 font-medium">
            {c.what}
            <select name="kind" className={field}>
              {RATE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {c.rateKinds[kind]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 font-medium">
            {c.modelId}
            <input name="key" list="cost-models" maxLength={200} placeholder={MODEL_ID_EXAMPLE} className={`${field} w-72 font-mono text-xs`} />
            <datalist id="cost-models">
              {[...new Set([...view.metered.missingRates.filter((entry) => entry.startsWith('BEDROCK')).map((entry) => entry.split(' ')[1] ?? ''), ...view.rates.filter((rate) => rate.kind !== 'S3_STORAGE_GB_MONTH').map((rate) => rate.key)])]
                .filter(Boolean)
                .map((key) => (
                  <option key={key} value={key} />
                ))}
            </datalist>
          </label>
          <label className="flex flex-col gap-1 font-medium">
            {c.price}
            <input name="unitPrice" required inputMode="decimal" pattern="\d{1,10}(\.\d{1,8})?" className={`${field} w-28 font-mono`} />
          </label>
          <label className="flex flex-col gap-1 font-medium">
            {c.from}
            <input type="date" name="effectiveFrom" required defaultValue={iso(new Date())} className={field} />
          </label>
          <label className="flex flex-col gap-1 font-medium">
            {c.source}
            <input name="sourceNote" maxLength={500} placeholder={c.sourcePlaceholder} className={`${field} w-72`} />
          </label>
          <Button type="submit" size="sm">
            {c.saveRate}
          </Button>
        </form>
      </Section>
    </div>
  );
}

function SourceStatus({ source, query, t }: { source: CostView['source']; query: string; t: I18n }) {
  const c = t.m.admin.cost;
  if (!source.configured) {
    return (
      <p className="text-muted-foreground">
        {c.notConfigured}
      </p>
    );
  }
  const when = (value: string | null) => (value ? new Date(value).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : c.never);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-muted-foreground">
        {t.fill(c.lastRead, { when: when(source.lastSuccessAt) })}
        {source.refreshing ? ` · ${c.reading}` : ''}
        {source.lastStatus === 'FAILED' ? ` · ${t.fill(c.lastFailed, { when: when(source.lastAttemptAt), error: source.lastError ?? c.unknownError })}` : ''}
      </span>
      <form action={refreshHostingCost.bind(null, query)}>
        <Button type="submit" size="sm" variant="outline">
          {c.refreshNow}
        </Button>
      </form>
    </div>
  );
}
