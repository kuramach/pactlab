import { buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader } from '@pactlab/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { getSessionContext } from '../../../../lib/session';
import { deviceLocale, getI18n } from '../../../../lib/i18n/server';
import { deviceAppearance } from '../../../../lib/appearance';
import { AppearanceCard } from '../appearance-card';
import { LanguageCard } from '../language-card';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/** Settings → You → Preferences (T-213i): language, light or dark, and notifications. */
export default async function PreferencesSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const outcome = (await searchParams)['outcome'];
  const session = await getSessionContext();
  const t = await getI18n();
  const c = t.m.appSettings.page;
  const crumbs = [{ href: '/', label: c.home }, { href: '/settings', label: c.title }, { label: c.preferencesPage.title }];
  const header = <PageHeader breadcrumbs={crumbs} title={c.preferencesPage.title} description={c.preferencesPage.description} />;
  if (session.kind !== 'signed-in') {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState title={c.signInRequired} description={c.signInDescription} />
      </div>
    );
  }
  const organization = session.organization;
  return (
    <div className="flex flex-col gap-6">
      {header}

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
    </div>
  );
}
