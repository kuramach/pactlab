import { Badge, buttonVariants, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader } from '@pactlab/ui';
import type { MyBugReportView } from '@pactlab/contracts';
import { ArrowRight, Bug } from 'lucide-react';
import Link from 'next/link';
import { getSessionContext } from '../../../../lib/session';
import { apiGet } from '../../deals/_lib/api';
import { currentRelease, releaseLabel } from '../../../../lib/release';
import { getI18n } from '../../../../lib/i18n/server';
import type { I18n } from '../../../../lib/i18n';
import { guideHidden, hideGuide, showGuide } from '../../_lib/guide-actions';
import { isOpen, statusBadge } from '../bug-reports/_lib/status';
import { FeatureRequestsCard } from '../feature-requests-card';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/** Bugs submitted: open and closed counts and the latest three. */
async function BugsSubmittedCard() {
  const result = await apiGet<{ items: MyBugReportView[] }>('/v1/bug-reports/mine');
  const items = result.kind === 'ok' ? result.data.items : [];
  const t = await getI18n();
  const c = t.m.appSettings.page.bugs;
  const open = items.filter((bug) => isOpen(bug.status)).length;
  return (
    <Card section="bugs">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <CardTitle className="flex items-center gap-2">
            <Bug aria-hidden className="h-4 w-4" /> {c.title}
          </CardTitle>
          <CardDescription>
            {items.length === 0 ? c.none : t.fill(c.counts, { open, closed: items.length - open })}
          </CardDescription>
        </div>
        <Link href="/settings/bug-reports" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {c.seeAll} <ArrowRight aria-hidden className="h-4 w-4" />
        </Link>
      </CardHeader>
      {items.length > 0 ? (
        <CardContent>
          <ul className="divide-y divide-border text-sm" aria-label={c.latest}>
            {items.slice(0, 3).map((bug) => (
              <li key={bug.id}>
                <Link href={`/settings/bug-reports/${bug.id}`} className="flex flex-wrap items-center gap-2 py-2 hover:underline">
                  <span className="font-mono text-xs text-muted-foreground">{bug.reference}</span>
                  <span className="font-medium">{bug.title}</span>
                  <Badge variant={statusBadge(bug.status)}>{(t.m.appSettings.bugReports.status as Record<string, string>)[bug.status] ?? bug.status}</Badge>
                  {bug.hasReply ? <span className="text-xs font-semibold text-indigo-ink">{c.replied}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      ) : null}
    </Card>
  );
}

/** Which release of Pactlab this is (T-100): the version tag and the build. */
async function AboutCard() {
  const release = await currentRelease();
  const c = (await getI18n()).m.appSettings.page.about;
  return (
    <Card section="about">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>
          {c.version} <span className="font-mono">{releaseLabel(release)}</span>
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

/** Settings → You → Help and feedback (T-213i): the guide, bugs you reported, feature requests, and About. */
export default async function HelpSettingsPage() {
  const session = await getSessionContext();
  const t = await getI18n();
  const c = t.m.appSettings.page;
  const crumbs = [{ href: '/', label: c.home }, { href: '/settings', label: c.title }, { label: c.helpPage.title }];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader breadcrumbs={crumbs} title={c.helpPage.title} description={c.helpPage.description} />
      {session.kind !== 'signed-in' ? (
        <EmptyState title={c.signInRequired} description={c.signInDescription} />
      ) : (
        <>
          <GuideCard hidden={await guideHidden()} t={t} />

          <BugsSubmittedCard />
          <FeatureRequestsCard t={t} />

          <AboutCard />
        </>
      )}
    </div>
  );
}

/** The guided tour and "Why this matters" callouts on each pact (2026-11-13): on unless hidden here. */
function GuideCard({ hidden, t }: { hidden: boolean; t: I18n }) {
  const c = t.m.appSettings.page.guide;
  return (
    <Card id="guide" section="guide">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex items-center gap-3 text-sm">
        <span>{hidden ? c.hidden : c.shown}</span>
        <form action={hidden ? showGuide : hideGuide}>
          <Button type="submit" size="sm" variant="outline">
            {hidden ? c.show : c.hide}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
