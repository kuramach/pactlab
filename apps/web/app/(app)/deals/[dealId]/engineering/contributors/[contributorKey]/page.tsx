import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Glossed } from '@pactlab/ui';
import Link from 'next/link';
import { BarChart, CHART_COLORS } from '../../../../../_lib/charts';
import { apiGet } from '../../../../_lib/api';
import { getI18n } from '../../../../../../../lib/i18n/server';
import { ApiState } from '../../../../_lib/states';
import { displayName, percentLabel, TAG_LABELS, type PeopleAccessView, type ProfileView } from '../../view';
import { formatMonth } from '@pactlab/domain';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

interface ContributorResponse {
  profile: ProfileView;
  people: PeopleAccessView;
  series: { month: string; commits: number; issuesResolved: number; issuesCreated: number }[];
  areas: { area: string; commits: number; contributors: number; busFactor: number }[];
}

const month = (value: string) => formatMonth(value, { style: '2-digit' });

/** One contributor: code and delivery side by side, with the tags explained. Activity, not performance. */
export default async function ContributorPage({ params }: { params: Promise<{ dealId: string; contributorKey: string }> }) {
  const t = await getI18n();
  const c = t.m.engineering.contributor;
  const { dealId, contributorKey } = await params;
  const result = await apiGet<ContributorResponse>(`/v1/deals/${dealId}/engineering/contributors/${encodeURIComponent(contributorKey)}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const { profile, series, areas } = result.data;

  return (
    <div className="flex flex-col gap-6">
      <Link href={`/deals/${dealId}/engineering`} className="text-sm text-muted-foreground hover:underline">
        {c.back}
      </Link>
      <div className="flex flex-col gap-2">
        <h2 className="text-section font-bold tracking-tight">{displayName(profile)}</h2>
        <div className="flex flex-wrap gap-1">
          {profile.tags.map((tag) => (
            <Badge key={tag} variant={TAG_LABELS[tag].variant}>
              {TAG_LABELS[tag].label}
            </Badge>
          ))}
          {profile.status === 'DEPARTED' ? <Badge variant="neutral">{c.departed}</Badge> : null}
        </div>
        <p className="max-w-3xl text-sm text-slate-text">{profile.summary}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{c.byMonth}</CardTitle>
          <CardDescription>{c.byMonthDescription}</CardDescription>
        </CardHeader>
        <CardContent>
          <BarChart
            label={c.chart}
            categories={series.map((entry) => month(entry.month))}
            series={[
              { name: c.commits, values: series.map((entry) => entry.commits), color: CHART_COLORS.indigo },
              { name: c.resolved, values: series.map((entry) => entry.issuesResolved), color: CHART_COLORS.navy },
              { name: c.created, values: series.map((entry) => entry.issuesCreated), color: CHART_COLORS.amber },
            ]}
            format="count"
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{c.last12}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3 text-sm" data-numeric>
              {(
                [
                  [c.commits, profile.commits],
                  [c.lines, profile.linesChanged],
                  [c.resolved, profile.issuesResolved],
                  [c.points, profile.pointsResolved],
                  [c.created, profile.issuesCreated],
                  [c.comments, profile.comments],
                  [c.reopened, percentLabel(profile.reopenRatio)],
                  [c.since, profile.firstActiveMonth],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded-xl bg-mist p-3">
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-text">{label}</dt>
                  <dd className="font-mono font-bold">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{c.areasTitle}</CardTitle>
            <CardDescription>{c.areasDescription}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {areas.length === 0 ? (
              <p className="text-muted-foreground">{c.noCommits}</p>
            ) : (
              areas.map((area) => (
                <div key={area.area} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{area.area}/</span>
                  <span className="text-xs text-muted-foreground">
                    {t.fill(c.areaLine, { owner: profile.areasSolelyOwned.includes(area.area) ? c.sole : profile.areasOwned.includes(area.area) ? c.main : '', contributors: area.contributors, busFactor: area.busFactor })}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">
        <Glossed text={c.footer} />
      </p>
    </div>
  );
}
