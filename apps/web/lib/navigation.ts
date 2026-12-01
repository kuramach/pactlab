import type { Permission } from '@pactlab/domain';

export type NavIcon = 'home' | 'deals' | 'start' | 'comparables' | 'connections' | 'reports' | 'audit' | 'controls' | 'settings' | 'admin' | 'api' | 'claude';

export interface NavItem {
  readonly href: string;
  /** Also the key of its label in the catalog (`shell.nav`). */
  readonly icon: NavIcon;
  /** Hidden unless the session holds this permission. UI visibility is never authorization. */
  readonly requires?: Permission;
  /** `exact` for the home page; everything else is active on its sub-pages too. */
  readonly match?: 'exact' | 'prefix';
  /** Hidden for guests on another organization's pacts (ADR 0014). */
  readonly membersOnly?: boolean;
  /** Only for platform operators (the Pactlab team); the API checks every admin call regardless. */
  readonly operatorOnly?: boolean;
}

export type NavSectionId = 'organization' | 'developers' | 'pactlab';

export interface NavSection {
  /** Its heading is `shell.sections[id]`; the first section has none. */
  readonly id: NavSectionId | null;
  readonly items: readonly NavItem[];
}

/** Main menu. Home and My deals are always there, so every page has a way back. */
export const NAV_SECTIONS: readonly NavSection[] = [
  {
    id: null,
    items: [
      { href: '/', icon: 'home', match: 'exact' },
      { href: '/deals', icon: 'deals' },
      { href: '/pacts/new', icon: 'start', membersOnly: true },
      // The firm's comparables; the API refuses target contributors.
      { href: '/comparables', icon: 'comparables', membersOnly: true },
      // Every source on every pact the caller analyses, with its trust level and last sync (T-202).
      { href: '/connections', icon: 'connections', membersOnly: true },
      // Executive and pact reports as versioned PDFs (T-110).
      { href: '/reports', icon: 'reports' },
    ],
  },
  {
    id: 'organization',
    items: [
      { href: '/audit', icon: 'audit', requires: 'AUDIT_READ' },
      { href: '/settings/controls', icon: 'controls', requires: 'ORG_ADMIN' },
    ],
  },
  {
    // Your own scripts and AI apps, as you (T-128): the API and the MCP server for Claude.
    id: 'developers',
    items: [
      { href: '/developers/api', icon: 'api', membersOnly: true },
      { href: '/developers/mcp', icon: 'claude', membersOnly: true },
    ],
  },
  {
    id: 'pactlab',
    items: [{ href: '/admin', icon: 'admin', operatorOnly: true }],
  },
];

export function visibleSections(
  permissions: ReadonlySet<Permission>,
  sections: readonly NavSection[] = NAV_SECTIONS,
  guest = false,
  operator = false,
): NavSection[] {
  return sections
    .map((section) => ({
      ...section,
      // Guests work inside the pacts they were invited to: no starting pacts, no organization library (ADR 0014).
      items: section.items.filter((item) => (item.requires === undefined || permissions.has(item.requires)) && !(guest && item.membersOnly) && (operator || !item.operatorOnly)),
    }))
    .filter((section) => section.items.length > 0);
}

/** Whether a menu entry is the current page (or, for prefix entries, contains it). */
export function isActive(item: Pick<NavItem, 'href' | 'match'>, pathname: string): boolean {
  if (item.match === 'exact' || item.href === '/') return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
