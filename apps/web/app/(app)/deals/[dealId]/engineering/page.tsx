import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Glossed, IconTile, Stat } from '@pactlab/ui';
import { EyeOff, GitBranch, HeartHandshake, ListChecks, Users } from 'lucide-react';
import Link from 'next/link';
import { BarChart, CHART_COLORS, LineChart } from '../../../_lib/charts';
import { COMPANY_TYPE_LABELS, sectionApplies, type CompanyType, formatMonth } from '@pactlab/domain';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet, dealsApi } from '../../_lib/api';
import { describeLookback } from '../../_lib/lookback';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { setPeopleAccess } from './actions';
import { PeopleMap } from './people-map';
import { PeopleNetwork } from './people-network';
import {
  displayName,
  foldAreas,
  mapMode,
  median,
  parsePeopleFilters,
  parsePeopleView,
  overviewApiQuery,
  peopleApiQuery,
  peopleMapPoints,
  activityHref,
  peoplePageHref,
  PEOPLE_PAGE_SIZE,
  percentLabel,
  TAG_LABELS,
  type ContributorTag,
  type EngineeringView,
  type PeoplePage,
} from './view';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const month = (value: string) => formatMonth(value, { style: '2-digit' });

/**
 * Engineering: how the team works and who the business depends on, from
 * code and delivery activity. Profiles describe activity, not performance;
 * names appear only after the deal lead records a basis. Never sent to AI.
 */
export default async function EngineeringPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getI18n();
  const c = t.m.engineering;
  const { dealId } = await params;
  // Only packs with code or delivery data have engineering analysis (batch 2).
  const parties = await dealsApi.parties(dealId);
  const companyType = parties.kind === 'ok' ? ((parties.data.items.find((party) => party.role === 'SELLER')?.companyType as CompanyType | null | undefined) ?? null) : null;
  const deal = await dealsApi.get(dealId);
  if (deal.kind === 'ok' && !sectionApplies('/engineering', { companyType, initiatedBy: deal.data.initiatedBy === 'SELLER' ? 'SELLER' : 'BUYER', packModules: deal.data.packModules ?? [] })) {
    return (
      <EmptyState
        title={t.fill(c.notApplicable.title, { type: companyType ? (COMPANY_TYPE_LABELS[companyType] ?? c.notApplicable.thisType) : c.notApplicable.thisType })}
        description={c.notApplicable.description}
      />
    );
  }
  const query = await searchParams;
  const outcome = query['outcome'];
  const peopleView = parsePeopleView(query['people']);
  const filters = parsePeopleFilters(query);
  const filtering = filters.q !== '' || filters.tag !== null || filters.area !== null || filters.keep || filters.page > 1;
  const [result, people] = await Promise.all([
    apiGet<EngineeringView>(`/v1/deals/${dealId}/engineering${overviewApiQuery(filters)}`),
    apiGet<PeoplePage>(`/v1/deals/${dealId}/engineering/people?${peopleApiQuery(filters)}`),
  ]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const hasData = view.months.some((entry) => entry.commits + entry.issuesResolved > 0);
  const areasChart = foldAreas(view.areas);
  const areaCategories = [...areasChart.shown.map((area) => area.area), ...(areasChart.other ? [t.fill(c.areas.otherCategory, { count: areasChart.other.count })] : [])];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">
          <Glossed text={c.description} />
        </p>
      </div>
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} />
      {(view.repositories ?? []).length > 1 || view.repository ? (
        <form method="get" action={`/deals/${dealId}/engineering`} className="flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1 font-medium">
            {c.repositoryFilter.label}
            <select name="repository" defaultValue={view.repository ?? ''} className="rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
              <option value="">{c.repositoryFilter.all}</option>
              {(view.repositories ?? []).map((repository) => (
                <option key={repository} value={repository}>
                  {repository}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="outline">
            {c.repositoryFilter.apply}
          </Button>
        </form>
      ) : null}
      {hasData && !view.completeness.complete ? (
        <div role="note" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <span className="font-bold">{c.incomplete}</span>
          <ul className="mt-1 list-disc pl-5">
            {view.completeness.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {view.sources.length === 0 || !hasData ? (
        <EmptyState
          title={c.empty.title}
          description={c.empty.description}
          action={
            <Link href={`/deals/${dealId}/sources`} className="text-sm font-bold text-indigo-ink hover:underline">
              {c.empty.action}
            </Link>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <Stat label={c.stats.contributors} value={String(view.contributors)} hint={c.stats.contributorsHint} icon={<Users />} accent="indigo" />
            <Stat label={c.stats.busFactor} value={String(view.busFactor)} hint={c.stats.busFactorHint} icon={<GitBranch />} accent={view.busFactor <= 1 ? 'rose' : 'teal'} />
            <Stat
              label={c.stats.unmatched}
              value={percentLabel(view.unmatchedOrDepartedShare)}
              hint={c.stats.unmatchedHint}
              icon={<EyeOff />}
              accent="amber"
            />
            <Stat
              label={c.stats.issues}
              value={String(view.months.reduce((total, entry) => total + entry.issuesResolved, 0))}
              hint={c.stats.issuesHint}
              icon={<ListChecks />}
              accent="navy"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{c.code.title}</CardTitle>
                <CardDescription>{c.code.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <LineChart
                  links={view.months.map((entry) => (entry.commits > 0 ? activityHref(dealId, 'code', entry.month) : null))}
                  label={c.code.chart}
                  categories={view.months.map((entry) => month(entry.month))}
                  series={[
                    { name: c.code.commits, values: view.months.map((entry) => entry.commits), color: CHART_COLORS.indigo },
                    { name: c.code.committers, values: view.months.map((entry) => entry.codeContributors), color: CHART_COLORS.teal },
                  ]}
                  format="count"
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{c.delivery.title}</CardTitle>
                <CardDescription>
                  {t.fill(c.delivery.description, { rate: percentLabel([...view.months].reverse().find((entry) => entry.reopenRate)?.reopenRate ?? null) })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <BarChart
                  links={view.months.map((entry) => (entry.issuesResolved > 0 ? activityHref(dealId, 'delivery', entry.month) : null))}
                  label={c.delivery.chart}
                  categories={view.months.map((entry) => month(entry.month))}
                  series={[
                    { name: c.delivery.issues, values: view.months.map((entry) => entry.issuesResolved), color: CHART_COLORS.navy },
                    { name: c.delivery.points, values: view.months.map((entry) => entry.pointsResolved), color: CHART_COLORS.amber },
                  ]}
                  format="count"
                />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{c.areas.title}</CardTitle>
              <CardDescription>
                {t.fill(c.areas.description, { other: areasChart.other ? t.fill(c.areas.other, { shown: areasChart.shown.length, total: view.areas.length }) : '', click: view.suppressed ? '' : c.areas.click })}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <BarChart
                links={view.suppressed ? undefined : [...areasChart.shown.map((area) => peoplePageHref(dealId, { q: '', tag: null, area: area.area, keep: false, page: 1 }, 1)), ...(areasChart.other ? [null] : [])]}
                label={c.areas.chart}
                categories={areaCategories}
                series={[
                  { name: c.areas.commits, values: [...areasChart.shown.map((area) => area.commits), ...(areasChart.other ? [areasChart.other.commits] : [])], color: CHART_COLORS.indigo },
                  {
                    name: c.areas.busFactor,
                    values: [...areasChart.shown.map((area) => area.busFactor), ...(areasChart.other ? [0] : [])],
                    colors: [...areasChart.shown.map((area) => (area.busFactor <= 1 ? CHART_COLORS.rose : CHART_COLORS.teal)), ...(areasChart.other ? [CHART_COLORS.slate] : [])],
                  },
                ]}
                format="count"
                height={240}
              />
              {view.singleMaintainerAreas.length > 0 ? (
                <p className="text-sm">
                  <span className="font-bold">{t.fill(c.areas.onePerson, { count: view.singleMaintainerAreas.length })}</span> {view.singleMaintainerAreas.join(', ')}
                </p>
              ) : null}
            </CardContent>
          </Card>

          {view.suppressed ? (
            <Card>
              <CardContent className="p-5 text-sm text-slate-text">
                {c.suppressed}
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-start gap-3">
                  <IconTile accent="teal">
                    <HeartHandshake />
                  </IconTile>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <CardTitle>{c.keep.title}</CardTitle>
                    <CardDescription>
                      {t.fill(c.keep.description, { escrow: view.keyPersonFindings.length > 0 ? c.keep.escrow : '' })}
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 text-sm">
                  {view.keepList.length === 0 ? (
                    <p className="text-muted-foreground">{c.keep.none}</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {view.keepList.map((entry) => (
                        <li key={entry.contributorKey} className="flex flex-wrap items-baseline gap-2">
                          <Link href={`/deals/${dealId}/engineering/contributors/${entry.contributorKey}`} className="font-bold text-indigo-ink hover:underline">
                            {displayName(entry)}
                          </Link>
                          <span className="text-slate-text">{entry.reason}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {view.keepCount > view.keepList.length ? (
                    <Link href={peoplePageHref(dealId, { q: '', tag: null, area: null, keep: true, page: 1 }, 1)} className="w-fit font-bold text-indigo-ink hover:underline">
                      {t.fill(c.keep.showAll, { count: view.keepCount })}
                    </Link>
                  ) : null}
                  {view.keyPersonFindings.length > 0 ? (
                    <div className="flex flex-wrap gap-2 border-t border-foreground/5 pt-3">
                      {view.keyPersonFindings.map((finding) => (
                        <Link key={finding.id} href={`/deals/${dealId}/findings/${finding.id}`}>
                          <Badge variant="evidence">{finding.title}</Badge>
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card id="people" className="scroll-mt-6">
                <CardHeader className="flex flex-row flex-wrap items-center gap-3">
                  <CardTitle className="mr-auto">{c.people.title}</CardTitle>
                  <Badge variant={view.people.enabled ? 'reviewed' : 'neutral'}>{view.people.enabled ? c.people.shown : c.people.hidden}</Badge>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <nav aria-label={c.people.viewAria} className="inline-flex w-fit rounded-lg border border-foreground/10 bg-mist p-1 text-sm font-semibold">
                    {(
                      [
                        ['map', c.people.map],
                        ['network', c.people.network],
                      ] as const
                    ).map(([key, title]) => (
                      <Link
                        key={key}
                        href={`/deals/${dealId}/engineering?people=${key}#people`}
                        aria-current={peopleView === key ? 'page' : undefined}
                        className={peopleView === key ? 'rounded-md bg-card px-3 py-1.5 text-foreground shadow-sm' : 'rounded-md px-3 py-1.5 text-slate-text hover:text-foreground'}
                      >
                        {title}
                      </Link>
                    ))}
                  </nav>
                  {peopleView === 'map' ? (
                    <>
                      <p className="text-sm text-slate-text">
                        {c.people.mapHelp}
                      </p>
                      <PeopleMap
                        copy={c.map}
                        points={peopleMapPoints(view.points, dealId)}
                        medians={{ code: median(view.points.map((point) => point.commits)), coordination: median(view.points.map((point) => point.coordination)) }}
                        large={mapMode(view.points.length) === 'LARGE'}
                        areas={view.areas.map((area) => area.area)}
                      />
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-slate-text">
                        {c.people.networkHelp}
                      </p>
                      <PeopleNetwork points={view.points} areas={view.areas} dealId={dealId} copy={c.network} />
                    </>
                  )}
                  <details id="details" open={filtering} className="group scroll-mt-6 rounded-2xl border border-foreground/10">
                    <summary className="cursor-pointer select-none px-4 py-3 text-sm font-bold">{c.people.details}</summary>
                    <div className="flex flex-col gap-3 px-4 pb-4">
                      <form method="get" action={`/deals/${dealId}/engineering#details`} className="flex flex-wrap items-end gap-2 text-sm">
                        {filters.repository ? <input type="hidden" name="repository" value={filters.repository} /> : null}
                        <input name="q" defaultValue={filters.q} placeholder={view.people.enabled ? c.people.searchNamed : c.people.searchPseudonym} aria-label={c.people.searchAria} className={`${inputClass} max-w-xs`} />
                        <select name="tag" defaultValue={filters.tag ?? ''} aria-label={c.people.tagAria} className={`${inputClass} w-auto`}>
                          <option value="">{c.people.everyTag}</option>
                          {(Object.keys(TAG_LABELS) as ContributorTag[]).map((key) => (
                            <option key={key} value={key}>
                              {TAG_LABELS[key].label}
                            </option>
                          ))}
                        </select>
                        <select name="area" defaultValue={filters.area ?? ''} aria-label={c.people.areaAria} className={`${inputClass} w-auto`}>
                          <option value="">{c.people.everyArea}</option>
                          {view.areas.map((area) => (
                            <option key={area.area} value={area.area}>
                              {area.area}
                            </option>
                          ))}
                        </select>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" name="keep" value="true" defaultChecked={filters.keep} /> {c.people.keyOnly}
                        </label>
                        <Button type="submit" size="sm" variant="outline">
                          {c.people.apply}
                        </Button>
                        {filtering ? (
                          <Link href={`/deals/${dealId}/engineering#details`} className="font-semibold text-indigo-ink hover:underline">
                            {c.people.clear}
                          </Link>
                        ) : null}
                      </form>
                      {people.kind !== 'ok' ? (
                        <ApiState result={people} />
                      ) : (
                        <>
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[56rem] text-left text-sm">
                              <thead className="text-xs uppercase tracking-wide text-slate-text">
                                <tr>
                                  <th className="py-2 font-bold">{c.people.contributor}</th>
                                  <th className="py-2 font-bold">{c.people.profile}</th>
                                  <th className="py-2 text-right font-bold">{c.people.commits}</th>
                                  <th className="py-2 font-bold">{c.people.areas}</th>
                                  <th className="py-2 text-right font-bold">{c.people.resolved}</th>
                                  <th className="py-2 text-right font-bold">{c.people.created}</th>
                                  <th className="py-2 text-right font-bold">{c.people.comments}</th>
                                  <th className="py-2 font-bold">{c.people.lastActive}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {people.data.items.map((profile) => (
                                  <tr key={profile.contributorKey} className="border-t border-foreground/5 align-top">
                                    <td className="py-2">
                                      <Link href={`/deals/${dealId}/engineering/contributors/${profile.contributorKey}`} className="font-semibold text-indigo-ink hover:underline">
                                        {displayName(profile)}
                                      </Link>
                                      {profile.status === 'DEPARTED' ? <div className="text-xs text-muted-foreground">{c.people.departed}</div> : null}
                                    </td>
                                    <td className="max-w-md py-2">
                                      <div className="flex flex-wrap gap-1">
                                        {profile.tags.map((tag) => (
                                          <Badge key={tag} variant={TAG_LABELS[tag].variant} title={TAG_LABELS[tag].help}>
                                            {TAG_LABELS[tag].label}
                                          </Badge>
                                        ))}
                                      </div>
                                      <div className="mt-1 text-xs text-slate-text">{profile.summary}</div>
                                    </td>
                                    <td className="py-2 text-right font-mono">{profile.commits}</td>
                                    <td className="py-2 text-xs">{profile.areasActive.join(', ') || '—'}</td>
                                    <td className="py-2 text-right font-mono">{profile.issuesResolved}</td>
                                    <td className="py-2 text-right font-mono">{profile.issuesCreated}</td>
                                    <td className="py-2 text-right font-mono">{profile.comments}</td>
                                    <td className="py-2 font-mono text-xs">{profile.lastActiveMonth}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <nav aria-label={c.people.pagesAria} className="flex items-center gap-3 text-sm">
                            <span className="text-muted-foreground">
                              {people.data.total === 0
                                ? c.people.nobody
                                : t.fill(c.people.range, { from: (filters.page - 1) * PEOPLE_PAGE_SIZE + 1, to: Math.min(filters.page * PEOPLE_PAGE_SIZE, people.data.total), total: people.data.total })}
                            </span>
                            {filters.page > 1 ? (
                              <Link href={peoplePageHref(dealId, filters, filters.page - 1)} className="font-semibold text-indigo-ink hover:underline">
                                {c.people.previous}
                              </Link>
                            ) : null}
                            {people.data.nextCursor !== null ? (
                              <Link href={peoplePageHref(dealId, filters, filters.page + 1)} className="font-semibold text-indigo-ink hover:underline">
                                {c.people.next}
                              </Link>
                            ) : null}
                          </nav>
                        </>
                      )}
                    </div>
                  </details>

                  <div className="flex flex-col gap-2 rounded-2xl border border-foreground/10 p-4 text-sm">
                    <span className="font-bold">{c.people.names}</span>
                    {view.people.decidedAt ? (
                      <p className="text-slate-text">
                        {t.fill(c.people.decided, { state: view.people.enabled ? c.people.stateShown : c.people.stateHidden, name: view.people.decidedByName ?? c.people.dealLead, date: t.date(view.people.decidedAt), basis: view.people.basis ?? '' })}
                      </p>
                    ) : (
                      <p className="text-slate-text">{c.people.hiddenNote}</p>
                    )}
                    {view.canManageNames ? (
                      <form action={setPeopleAccess.bind(null, dealId)} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="enabled" value={view.people.enabled ? 'false' : 'true'} />
                        <input
                          name="basis"
                          required
                          minLength={10}
                          maxLength={1000}
                          placeholder={view.people.enabled ? c.people.whyOff : c.people.whyOn}
                          className={`${inputClass} max-w-xl`}
                        />
                        <Button type="submit" size="sm" variant={view.people.enabled ? 'outline' : 'default'}>
                          {view.people.enabled ? c.people.hide : c.people.show}
                        </Button>
                      </form>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          <p className="text-xs text-muted-foreground">
            {t.fill(c.footer, { sources: view.sources.map((source) => `${source.displayName}${source.mode === 'FIXTURE' ? c.synthetic : ''}, ${describeLookback(source.lookbackMonths)}`).join(', ') })}
          </p>
        </>
      )}
    </div>
  );
}
