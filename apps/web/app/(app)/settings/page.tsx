import { buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader, Button } from '@pactlab/ui';
import { ArrowRight, LogOut } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionContext } from '../../../lib/session';
import { signOut } from '../../_actions/sign-out';
import { getI18n } from '../../../lib/i18n/server';
import { Row } from './_lib/row';
import { carryQuery, pageForQuery } from './_lib/legacy';
import { LegacyAnchor } from './_lib/legacy-anchor';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/**
 * Settings → You → Profile (T-213d, T-213i): who you are here, the way to your contact channels, and your session.
 * Language, appearance and notifications are on Preferences; passkeys, devices and connected apps on Sign-in and
 * security; the guide, bugs, feature requests and About on Help and feedback. The organization's controls are on Your
 * organization, the plan on Billing; old links to every card still land on its page.
 */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const moved = pageForQuery(search);
  if (moved) redirect(`${moved}${carryQuery(search)}`);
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
      <PageHeader breadcrumbs={crumbs} title={c.nav.profile} description={c.description} />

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

      <Card id="session" section="session">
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
