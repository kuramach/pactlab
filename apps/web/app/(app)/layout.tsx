import type { BrandKitView } from '@pactlab/contracts';
import { AppShell } from '@pactlab/ui';
import type { Metadata } from 'next';
import { cache, Suspense, type ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { SESSION_ENDED_PATH } from '../../lib/auth-flow';
import { publicEnv } from '../../lib/env';
import { visibleSections } from '../../lib/navigation';
import { currentRelease, releaseLabel } from '../../lib/release';
import { appBrand, themeCss } from '../../lib/brand';
import { getSessionContext, shownOrganization } from '../../lib/session';
import { getI18n } from '../../lib/i18n/server';
import { apiGet } from './deals/_lib/api';
import { Sidebar } from './_lib/sidebar';
import { Topbar } from './_lib/topbar';
import { BugReporter } from './_lib/bugs/bug-reporter';
import { HelpChatLauncher } from './_lib/help-chat-launcher';
import { loadFeatureCards } from './_lib/feature-cards/load';
import { FeatureCardTrayMount } from './_lib/feature-cards/tray';
import { DemoBlockedNotice } from './_lib/demo-blocked';
import { PasskeyOffer } from './settings/passkeys-card';
import { EmailBanner } from './_lib/email-banner';
import { PastDueBanner } from './_lib/past-due-banner';
import { AppErrorCopyProvider } from './_lib/error-copy';
import { VersionBanner } from './_lib/version-banner';
import { HelpMenu } from './_lib/help-menu';

/** The active organization's brand kit (T-123); null for a guest, signed out, or on Pactlab's kit. */
const activeBrand = cache(async () => {
  const session = await getSessionContext();
  if (session.kind !== 'signed-in' || session.guest || !session.organization) return null;
  const kit = await apiGet<BrandKitView>('/v1/organization/brand');
  return appBrand(kit.kind === 'ok' ? kit.data : null);
});

/** A branded organization's tab reads "<page> · <Org> · Pactlab", with its logo as the icon. */
export async function generateMetadata(): Promise<Metadata> {
  const brand = await activeBrand();
  if (!brand) return {};
  return {
    title: { default: `${brand.name} · Pactlab`, template: `%s · ${brand.name} · Pactlab` },
    ...(brand.logoUrl ? { icons: { icon: [{ url: brand.logoUrl }] } } : {}),
  };
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const env = publicEnv();
  const session = await getSessionContext();
  // The cookie outlived its session (signed out from another device, idle, or a lower limit): clear it and sign in again.
  if (session.kind === 'signed-out' && session.ended) redirect(SESSION_ENDED_PATH);
  const t = await getI18n();
  const sections = visibleSections(session.permissions, undefined, session.kind === 'signed-in' && session.guest, session.kind === 'signed-in' && session.operator);
  const release = await currentRelease();
  const version = releaseLabel(release);
  const brand = await activeBrand();
  // What's new (T-155): the cards dismissed from the home, behind an icon beside the bug icon. Not for guests.
  const featureCards = session.kind === 'signed-in' && !session.guest ? await loadFeatureCards() : null;
  const css = brand ? themeCss(brand.variables) : null;
  // A guest sees their own organization as theirs, never the host's (T-213a).
  const shown = shownOrganization(session);
  // The bell's unread count (T-145); hidden when it cannot be read.
  const unread = session.kind === 'signed-in' ? await apiGet<{ count: number }>('/v1/notifications/unread-count') : null;
  return (
    <AppShell
      environmentLabel={env.NEXT_PUBLIC_APP_ENV === 'production' ? undefined : env.NEXT_PUBLIC_APP_ENV}
      environmentNote={t.m.shell.nonProduction}
      sidebar={<Sidebar copy={t.m.shell} sections={sections} organizationName={shown.name} guestOf={shown.guestOf} brand={brand} />}
      topbar={<Topbar copy={t.m.shell} session={session} sections={sections} brand={brand} unread={unread?.kind === 'ok' ? unread.data.count : null} />}
    >
      {/* The organization's accent and font over Pactlab's theme (T-123): hex colors and fixed font stacks only. */}
      {css ? <style>{css}</style> : null}
      {/* A shared demo (T-113): say so, and that changes don't last. */}
      {session.kind === 'signed-in' && session.demo ? (
        <aside aria-label={t.m.notices.demo.label} className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <span className="font-semibold">{t.m.notices.demo.title}</span> {t.m.notices.demo.body}
          <Suspense fallback={null}>
            <DemoBlockedNotice message={t.m.notices.demo.blocked} />
          </Suspense>
        </aside>
      ) : null}
      {/* Right after an email sign-in: the one-time passkey offer (T-108). */}
      {session.kind === 'signed-in' ? <PasskeyOffer /> : null}
      {/* Until the person has a verified email (T-180): ask once, at the top, with a link to their profile. Not in a shared demo. */}
      {session.kind === 'signed-in' && !session.demo ? (
        <Suspense fallback={null}>
          <EmailBanner />
        </Suspense>
      ) : null}
      {/* Past due (T-087b): owners and admins see it on every page until Stripe reports the payment. Not for guests or a shared demo. */}
      {session.kind === 'signed-in' && !session.demo && !session.guest && session.permissions.has('ORG_ADMIN') ? (
        <Suspense fallback={null}>
          <PastDueBanner />
        </Suspense>
      ) : null}
      {/* Hot deploys (T-205): a new release while this tab is open shows a banner; nothing reloads by itself. */}
      <VersionBanner loadedOn={release} apiOrigin={env.NEXT_PUBLIC_API_ORIGIN} copy={t.m.notices.newVersion} />
      <div data-app-root>
        <AppErrorCopyProvider copy={t.m.appShell.error}>{children}</AppErrorCopyProvider>
      </div>
      {/* Which release this is, on every page (T-100). */}
      <footer className="mt-12 pb-2 text-xs text-muted-foreground" aria-label={t.m.appShell.version}>
        {t.m.appShell.product} {version}
      </footer>
      <FeatureCardTrayMount cards={featureCards?.tray ?? null} copy={t.m.notices.featureCards} />
      {/* Product help (T-175): how Pactlab works, from its guides; signed in only, never pact data. */}
      {session.kind === 'signed-in' ? <HelpChatLauncher /> : null}
      <BugReporter appVersion={version} environment={env.NEXT_PUBLIC_APP_ENV} copy={t.m.appShell.bugReporter} />
      {/* On a phone the three corner buttons fold into one "?" (T-213a). */}
      <HelpMenu copy={t.m.appShell.helpMenu} help={session.kind === 'signed-in'} whatsNew={(featureCards?.tray.length ?? 0) > 0} />
    </AppShell>
  );
}
