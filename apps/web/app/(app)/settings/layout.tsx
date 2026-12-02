import type { ReactNode } from 'react';
import { getSessionContext } from '../../../lib/session';
import { getI18n } from '../../../lib/i18n/server';
import { SettingsNav } from './_lib/settings-nav';

/**
 * Settings in three pages (T-213d, the UX review's item 11): You, Your organization and Billing, with a left list.
 * The organization's pages appear only with an active organization, as their cards always did.
 */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const session = await getSessionContext();
  if (session.kind !== 'signed-in') return children;
  const c = (await getI18n()).m.appSettings.page.nav;
  const items = [
    { key: 'you' as const, href: '/settings', label: c.you, hint: c.youHint },
    ...(session.organization
      ? [
          { key: 'organization' as const, href: '/settings/organization', label: c.organization, hint: c.organizationHint },
          { key: 'billing' as const, href: '/settings/billing', label: c.billing, hint: c.billingHint },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-6 md:grid md:grid-cols-[14rem_minmax(0,1fr)] md:items-start md:gap-8">
      <SettingsNav label={c.label} items={items} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
