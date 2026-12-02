import { Badge, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader, Button } from '@pactlab/ui';
import type { MyBugReportView } from '@pactlab/contracts';
import { ArrowRight, Bug, LogOut } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionContext } from '../../../lib/session';
import { signOut } from '../../_actions/sign-out';
import { apiGet } from '../deals/_lib/api';
import { currentRelease, releaseLabel } from '../../../lib/release';
import { isOpen, statusBadge } from './bug-reports/_lib/status';
import { DevicesCard } from './devices-card';
import { PasskeysCard } from './passkeys-card';
import { guideHidden, hideGuide, showGuide } from '../_lib/guide-actions';
import { ConnectedAppsCard } from './connected-apps-card';
import { oauthOrigins } from '../../../lib/oauth-metadata';
import { AppearanceCard } from './appearance-card';
import { LanguageCard } from './language-card';
import { deviceLocale, getI18n } from '../../../lib/i18n/server';
import { deviceAppearance } from '../../../lib/appearance';
import type { I18n } from '../../../lib/i18n';
import { FeatureRequestsCard } from './feature-requests-card';
import { Row } from './_lib/row';
import { carryQuery, pageForQuery } from './_lib/legacy';
import { LegacyAnchor } from './_lib/legacy-anchor';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/** Bugs submitted, near the top: open and closed counts and the latest three. */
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

/**
 * Settings → You (T-213d): the person's own profile, contact details, language, notifications and sign-in. The
 * organization's controls are on Your organization, the plan on Billing; old links to their cards still land there.
 */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const moved = pageForQuery(search);
  if (moved) redirect(`${moved}${carryQuery(search)}`);
  const outcome = search['outcome'];
  const session = await getSessionContext();
  const t = await getI18n();
  const c = t.m.appSettings.page;
  const roleLabels: Record<string, string> = { ORG_OWNER: c.profile.owner, ORG_ADMIN: c.profile.admin, MEMBER: c.profile.member };
  const crumbs = [{ href: '/', label: c.home }, { label: c.title }];
  if (session.kind !== 'signed-in') {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader breadcrumbs={crumbs} title={c.title} />
        <EmptyState title={c.signInRequired} description={c.signInDescription} />
      </div>
    );
  }
  const organization = session.organization;

  return (
    <div className="flex flex-col gap-6">
      <LegacyAnchor />
      <PageHeader breadcrumbs={crumbs} title={c.nav.you} description={c.description} />

      {/* One profile card (the review's A-4): who you are here, and the way to your contact details. */}
      <Card id="profile" section="profile">
        <CardHeader>
          <CardTitle>{c.profile.title}</CardTitle>
          <CardDescription>{c.profile.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="divide-y divide-border">
            <Row label={c.profile.name}>{session.displayName}</Row>
            <Row label={c.profile.role}>{organization ? (roleLabels[organization.role] ?? organization.role) : '—'}</Row>
          </dl>
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{c.yourProfile.description}</p>
            <div>
              <Link href="/settings/profile" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {c.yourProfile.title} <ArrowRight aria-hidden className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>

      <LanguageCard
        t={t}
        outcome={typeof outcome === 'string' ? outcome : undefined}
        chosen={session.locale ?? (await deviceLocale())}
        organization={organization && !session.guest ? { name: organization.name, defaultLocale: organization.defaultLocale ?? null, canEdit: organization.role === 'ORG_OWNER' || organization.role === 'ORG_ADMIN' } : null}
      />

      <AppearanceCard t={t} outcome={typeof outcome === 'string' ? outcome : undefined} chosen={await deviceAppearance()} />

      <Card id="notifications">
        <CardHeader>
          <CardTitle>{c.notifications.title}</CardTitle>
          <CardDescription>{c.notifications.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/settings/notifications" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {c.notifications.link} <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
        </CardContent>
      </Card>

      {organization?.authMethod === 'EMAIL_CODE' ? <PasskeysCard /> : null}

      {organization?.authMethod === 'EMAIL_CODE' ? <DevicesCard /> : null}

      {organization?.authMethod === 'EMAIL_CODE' ? <ConnectedAppsCard mcpAddress={oauthOrigins().resource} /> : null}

      <GuideCard hidden={await guideHidden()} t={t} />

      <BugsSubmittedCard />
      <FeatureRequestsCard t={t} />

      <AboutCard />

      <Card section="session">
        <CardHeader>
          <CardTitle>{c.session.title}</CardTitle>
          <CardDescription>
            {c.session.description} <Link href="/design-system" className="text-indigo-ink underline">{c.session.designSystem}</Link>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={signOut}>
            <Button type="submit" variant="outline" size="sm">
              <LogOut aria-hidden className="h-4 w-4" /> {c.session.signOut}
            </Button>
          </form>
        </CardContent>
      </Card>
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
