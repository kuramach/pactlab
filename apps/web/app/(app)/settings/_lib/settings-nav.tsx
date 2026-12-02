'use client';

import { SideNav, type SideNavItem } from '@pactlab/ui';
import { usePathname } from 'next/navigation';

export type SettingsPageKey = 'profile' | 'preferences' | 'security' | 'help' | 'organization' | 'billing';

const under = (pathname: string, paths: readonly string[]) => paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));

/**
 * Which Settings page a path sits under (T-213d, T-213i): You's four short pages (Profile, Preferences, Sign-in and
 * security, Help and feedback), the organization's controls, or billing.
 */
export function settingsPage(pathname: string): SettingsPageKey {
  if (under(pathname, ['/settings/billing'])) return 'billing';
  if (under(pathname, ['/settings/organization', '/settings/criticals', '/settings/ai-models', '/settings/controls', '/settings/chat-apps', '/settings/docusign', '/settings/document-sources'])) return 'organization';
  if (under(pathname, ['/settings/preferences', '/settings/notifications'])) return 'preferences';
  if (under(pathname, ['/settings/security'])) return 'security';
  if (under(pathname, ['/settings/help', '/settings/bug-reports', '/settings/feature-requests'])) return 'help';
  return 'profile';
}

type Item = Omit<SideNavItem, 'current'> & { key: SettingsPageKey };

/** Settings' left list: You's pages under one heading, then the organization's; the page the reader is on is marked current. */
export function SettingsNav({ label, you, items }: { label: string; you: { label: string; items: readonly Item[] }; items: readonly Item[] }) {
  const current = settingsPage(usePathname());
  const mark = ({ key, ...item }: Item) => ({ ...item, current: key === current });
  return <SideNav label={label} items={[{ label: you.label, items: you.items.map(mark) }, ...items.map(mark)]} className="md:sticky md:top-20" />;
}
