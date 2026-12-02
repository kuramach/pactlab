'use client';

import { SideNav, type SideNavItem } from '@pactlab/ui';
import { usePathname } from 'next/navigation';

/** Which Settings page a path sits under (T-213d): the organization's controls, billing, or the person's own. */
export function settingsPage(pathname: string): 'you' | 'organization' | 'billing' {
  if (pathname === '/settings/billing' || pathname.startsWith('/settings/billing/')) return 'billing';
  const organization = ['/settings/organization', '/settings/criticals', '/settings/ai-models', '/settings/controls', '/settings/chat-apps', '/settings/docusign', '/settings/document-sources'];
  return organization.some((path) => pathname === path || pathname.startsWith(`${path}/`)) ? 'organization' : 'you';
}

/** Settings' left list: the page the reader is on is marked current. */
export function SettingsNav({ label, items }: { label: string; items: readonly (Omit<SideNavItem, 'current'> & { key: 'you' | 'organization' | 'billing' })[] }) {
  const current = settingsPage(usePathname());
  return <SideNav label={label} items={items.map(({ key, ...item }) => ({ ...item, current: key === current }))} className="md:sticky md:top-20" />;
}
