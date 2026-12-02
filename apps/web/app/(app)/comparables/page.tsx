import type { ComparableView, Page } from '@pactlab/contracts';
import { COMPANY_TYPE_LABELS, COMPANY_TYPES } from '@pactlab/domain';
import { Badge, Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, DateField, EmptyState, Glossed, PageHeader, Stat, type DateFieldClock } from '@pactlab/ui';
import { Building2, Database, FlaskConical, Library, PenLine, Plug, Upload } from 'lucide-react';
import Link from 'next/link';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../_components/pager';
import { ComparablesScatterChart } from '../_lib/charts';
import { apiGet } from '../deals/_lib/api';
import { OutcomeBanner } from '../deals/_lib/outcome';
import { ApiState } from '../deals/_lib/states';
import { formatMoney } from '../metrics/_lib/format';
import { addComparable, retireComparable } from './actions';
import { BatchImport } from './batch-import';
import { getI18n } from '../../../lib/i18n/server';
import { formatMultiple, fractionToPercentLabel } from './_lib/view';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const ORIGIN_ICONS = { OWN_DEAL: Library, ENTERED: PenLine, PROVIDER: Plug, SYNTHETIC: FlaskConical } as const;
const ORIGIN_ACCENTS = { OWN_DEAL: 'indigo', ENTERED: 'teal', PROVIDER: 'navy', SYNTHETIC: 'amber' } as const;
const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

function Field({ label, name, required, placeholder, hint, type = 'text', clock }: { label: string; name: string; required?: boolean; placeholder?: string; hint?: string; type?: string; clock?: DateFieldClock }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      <span>
        <Glossed text={label} />
        {required ? <span className="text-rose"> *</span> : null}
      </span>
      {type === 'date' && clock ? (
        <DateField name={name} required={required} className={inputClass} autoComplete="off" clock={clock} />
      ) : (
        <input name={name} type={type} required={required} placeholder={placeholder} className={inputClass} autoComplete="off" />
      )}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function SourceCell({ comparable, providerLabel }: { comparable: ComparableView; providerLabel: string }) {
  const text = comparable.origin === 'PROVIDER' ? `${comparable.provider ?? providerLabel} · ${comparable.providerVersion ?? ''}` : (comparable.sourceCitation ?? '—');
  return comparable.sourceUrl ? (
    <a href={comparable.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-ink hover:underline">
      {text}
    </a>
  ) : comparable.sourceDealId ? (
    <Link href={`/deals/${comparable.sourceDealId}`} className="text-indigo-ink hover:underline">
      {text}
    </Link>
  ) : (
    <span>{text}</span>
  );
}

/** Examples of a format, not copy: a currency code and a link. */
const CURRENCY_EXAMPLE = 'USD';
const URL_EXAMPLE = 'https://…';

/**
 * The firm's comparables: precedent transactions and public peers entered
 * with a source, its own approved deals, a data provider (later) and a
 * labelled synthetic set for demos. Every benchmark is built from these.
 */
export default async function ComparablesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const t = await getI18n();
  const c = t.m.comparables;
  const ORIGIN_LABELS = c.origins;
  const KIND_LABELS = c.kinds;
  const outcome = search['outcome'];
  // The table pages (T-126); the counts and the chart describe the whole pool.
  const position = readPage(search);
  const result = await apiGet<
    Page<ComparableView> & { canWrite: boolean; provider: 'NOT_CONFIGURED' | 'CONFIGURED'; countsByOrigin: Record<string, number>; chart: { name: string; multiple: string; origin: ComparableView['origin']; growth: string; arr: ComparableView['arr'] }[] }
  >(`/v1/comparables?${pageApiQuery(position)}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ href: '/', label: c.home }, { label: c.title }]}
        title={c.title}
        description={<Glossed text={c.description} />}
      />
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} />

      {result.kind === 'forbidden' ? (
        <EmptyState
          title={c.buyingTeam}
          description={c.buyingTeamDescription}
          action={
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>
              {c.backHome}
            </Link>
          }
        />
      ) : result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(ORIGIN_LABELS) as ComparableView['origin'][]).map((origin) => {
              const Icon = ORIGIN_ICONS[origin];
              const count = result.data.countsByOrigin[origin] ?? 0;
              return (
                <Stat
                  key={origin}
                  label={ORIGIN_LABELS[origin]}
                  value={origin === 'PROVIDER' && result.data.provider === 'NOT_CONFIGURED' ? c.notConnected : String(count)}
                  hint={
                    origin === 'OWN_DEAL' ? c.hints.ownDeal : origin === 'ENTERED' ? c.hints.entered : origin === 'PROVIDER' ? c.hints.provider : c.hints.synthetic
                  }
                  icon={<Icon />}
                  accent={ORIGIN_ACCENTS[origin]}
                />
              );
            })}
          </div>

          {result.data.total === 0 ? (
            <EmptyState title={c.emptyTitle} description={c.emptyDescription} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>{c.chartTitle}</CardTitle>
                <CardDescription>
                  <Glossed text={c.chartDescription} />
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ComparablesScatterChart
                  label={c.chartLabel}
                  points={result.data.chart.map((point) => ({ ...point, originLabel: ORIGIN_LABELS[point.origin] }))}
                />
              </CardContent>
            </Card>
          )}

          {result.data.items.length > 0 ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center gap-3">
                <Database aria-hidden className="h-5 w-5 text-indigo-ink" />
                <CardTitle className="mr-auto">{c.allActive}</CardTitle>
                <span className="text-sm text-muted-foreground">{t.fill(c.inUse, { count: result.data.total })}</span>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full min-w-[56rem] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-slate-text">
                    <tr>
                      <th className="py-2 font-bold">{c.columns.comparable}</th>
                      <th className="py-2 font-bold">{c.columns.origin}</th>
                      <th className="py-2 font-bold">{c.columns.date}</th>
                      <th className="py-2 text-right font-bold">
                        <Glossed text={c.columns.ev} />
                      </th>
                      <th className="py-2 text-right font-bold">
                        <Glossed text={c.columns.arr} />
                      </th>
                      <th className="py-2 text-right font-bold">{c.columns.multiple}</th>
                      <th className="py-2 text-right font-bold">
                        <Glossed text={c.columns.growth} />
                      </th>
                      <th className="py-2 font-bold">{c.columns.source}</th>
                      {result.data.canWrite ? <th className="py-2" /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {result.data.items
                      .map((item) => (
                        <tr key={item.id} className="border-t border-foreground/5 align-top">
                          <td className="py-2">
                            <div className="font-semibold">{item.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {KIND_LABELS[item.kind]} · {COMPANY_TYPE_LABELS[item.companyType]}
                              {item.acquirerName ? ` · ${t.fill(c.boughtBy, { acquirer: item.acquirerName })}` : ''}
                            </div>
                          </td>
                          <td className="py-2">
                            <Badge variant={item.origin === 'SYNTHETIC' ? 'draft' : item.origin === 'OWN_DEAL' ? 'reviewed' : 'evidence'}>{ORIGIN_LABELS[item.origin]}</Badge>
                          </td>
                          <td className="py-2 font-mono text-xs">{item.announcedOn ?? '—'}</td>
                          <td className="py-2 text-right font-mono">{formatMoney({ amount: item.enterpriseValue, currency: item.currency })}</td>
                          <td className="py-2 text-right font-mono">
                            {formatMoney({ amount: item.arr, currency: item.currency })}
                            {item.arrBasis === 'REVENUE' ? <div className="text-xs font-sans text-muted-foreground">{c.revenue}</div> : null}
                          </td>
                          <td className="py-2 text-right font-mono font-bold">{formatMultiple(item.multiple)}</td>
                          <td className="py-2 text-right font-mono text-xs">
                            {fractionToPercentLabel(item.arrGrowth)} · {fractionToPercentLabel(item.nrr)} · {fractionToPercentLabel(item.grr)}
                          </td>
                          <td className="max-w-[16rem] py-2 text-xs">
                            <SourceCell comparable={item} providerLabel={c.provider} />
                          </td>
                          {result.data.canWrite ? (
                            <td className="py-2">
                              {item.origin !== 'SYNTHETIC' ? (
                                <form action={retireComparable.bind(null, item.id)}>
                                  <Button type="submit" size="sm" variant="outline">
                                    {c.retire}
                                  </Button>
                                </form>
                              ) : null}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                  </tbody>
                </table>
                <Pager label={c.pages} base="/comparables" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, position, keepParams(search))} />
              </CardContent>
            </Card>
          ) : null}

          {result.data.canWrite ? (
            <Card>
              <CardHeader className="flex flex-row items-start gap-3">
                <Upload aria-hidden className="mt-0.5 h-5 w-5 text-indigo-ink" />
                <div className="flex flex-col gap-1">
                  <CardTitle>{c.addMany}</CardTitle>
                  <CardDescription>{c.addManyDescription}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <BatchImport copy={c.batch} lang={t.lang} fileDrop={t.m.common.fileDrop} />
              </CardContent>
            </Card>
          ) : null}

          {result.data.canWrite ? (
            <Card>
              <CardHeader className="flex flex-row items-start gap-3">
                <Building2 aria-hidden className="mt-0.5 h-5 w-5 text-teal" />
                <div className="flex flex-col gap-1">
                  <CardTitle>{c.addOne}</CardTitle>
                  <CardDescription>{c.addOneDescription}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <form action={addComparable} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {c.form.kind}
                    <select name="kind" className={inputClass} defaultValue="PRECEDENT_TRANSACTION">
                      <option value="PRECEDENT_TRANSACTION">{KIND_LABELS.PRECEDENT_TRANSACTION}</option>
                      <option value="PUBLIC_PEER">{KIND_LABELS.PUBLIC_PEER}</option>
                    </select>
                  </label>
                  <Field label={c.form.name} name="name" required placeholder={c.form.namePlaceholder} />
                  <Field label={c.form.target} name="targetName" required />
                  <Field label={c.form.acquirer} name="acquirerName" hint={c.form.acquirerHint} />
                  <Field label={c.form.date} name="announcedOn" type="date" hint={c.form.dateHint} clock={t.clock} />
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {c.form.companyType}
                    <select name="companyType" className={inputClass} defaultValue="SOFTWARE_SAAS">
                      {COMPANY_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {COMPANY_TYPE_LABELS[type]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Field label={c.form.ev} name="enterpriseValue" required placeholder="25,000,000" />
                  <Field label={c.form.arr} name="arr" required placeholder="5,000,000" />
                  <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
                    <input type="checkbox" name="arrBasis" /> {c.form.revenueNot} <Glossed text={c.form.arr} />
                  </label>
                  <Field label={c.form.currency} name="currency" required placeholder={CURRENCY_EXAMPLE} />
                  <Field label={c.form.growth} name="arrGrowth" placeholder="25" />
                  <Field label={c.form.nrr} name="nrr" placeholder="105" />
                  <Field label={c.form.grr} name="grr" placeholder="90" />
                  <Field label={c.form.region} name="region" placeholder={c.form.regionPlaceholder} />
                  <Field label={c.form.source} name="sourceCitation" required placeholder={c.form.sourcePlaceholder} />
                  <Field label={c.form.sourceLink} name="sourceUrl" type="url" placeholder={URL_EXAMPLE} />
                  <div className="flex items-end">
                    <Button type="submit">{c.form.submit}</Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
