import { EmptyState, PageHeader } from '@pactlab/ui';
import { getSessionContext } from '../../../../lib/session';
import { getI18n } from '../../../../lib/i18n/server';
import { oauthOrigins } from '../../../../lib/oauth-metadata';
import { ConnectedAppsCard } from '../connected-apps-card';
import { DevicesCard } from '../devices-card';
import { PasskeysCard } from '../passkeys-card';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/**
 * Settings → You → Sign-in and security (T-213i): passkeys, devices and connected apps, for an organization that
 * signs in with an emailed code, as they always were; otherwise a line saying why there is nothing here.
 */
export default async function SecuritySettingsPage() {
  const session = await getSessionContext();
  const c = (await getI18n()).m.appSettings.page;
  const crumbs = [{ href: '/', label: c.home }, { href: '/settings', label: c.title }, { label: c.securityPage.title }];
  const emailCode = session.kind === 'signed-in' && session.organization?.authMethod === 'EMAIL_CODE';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader breadcrumbs={crumbs} title={c.securityPage.title} description={c.securityPage.description} />
      {session.kind !== 'signed-in' ? (
        <EmptyState title={c.signInRequired} description={c.signInDescription} />
      ) : emailCode ? (
        <>
          <PasskeysCard />
          <DevicesCard />
          <ConnectedAppsCard mcpAddress={oauthOrigins().resource} />
        </>
      ) : (
        <EmptyState title={c.securityPage.none} description={c.securityPage.noneDescription} />
      )}
    </div>
  );
}
