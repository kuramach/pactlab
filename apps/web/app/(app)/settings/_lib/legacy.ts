/**
 * Where a card that used to sit on the one Settings page now lives (T-213d, T-213i). Old links, emails and provider
 * return addresses name `/settings` with a card's anchor or outcome; they keep landing on the right page.
 */
export type SettingsPagePath = '/settings/preferences' | '/settings/security' | '/settings/help' | '/settings/organization' | '/settings/billing';

const ANCHOR_PAGES: Record<string, SettingsPagePath> = {
  ...Object.fromEntries(['deal-style', 'brand', 'investment-committee', 'signing', 'docusign', 'chat-apps', 'document-sources', 'api-access', 'organization', 'administration'].map((anchor) => [anchor, '/settings/organization' as const])),
  ...Object.fromEntries(['billing', 'partner-code'].map((anchor) => [anchor, '/settings/billing' as const])),
  ...Object.fromEntries(['language', 'appearance', 'notifications'].map((anchor) => [anchor, '/settings/preferences' as const])),
  ...Object.fromEntries(['sign-in', 'passkeys', 'devices', 'connected-apps'].map((anchor) => [anchor, '/settings/security' as const])),
  ...Object.fromEntries(['guide', 'bugs', 'feature-requests', 'about'].map((anchor) => [anchor, '/settings/help' as const])),
};

/** The page an old anchor (without its `#`) now belongs on, or null when it stays on Profile. */
export function pageForAnchor(anchor: string): SettingsPagePath | null {
  return Object.hasOwn(ANCHOR_PAGES, anchor) ? (ANCHOR_PAGES[anchor] ?? null) : null;
}

/** The page an old query (an outcome from before the split) now belongs on, or null when it stays on Profile. */
export function pageForQuery(search: Record<string, string | string[] | undefined>): SettingsPagePath | null {
  if (search['billing'] !== undefined || search['partner'] !== undefined) return '/settings/billing';
  if (search['signing'] !== undefined || search['brand'] !== undefined || search['icp.cursor'] !== undefined || search['icq'] !== undefined || search['api.cursor'] !== undefined) return '/settings/organization';
  const outcome = search['outcome'];
  if (typeof outcome === 'string' && /^(persona|docusign|chat-|document-source)/.test(outcome)) return '/settings/organization';
  if (typeof outcome === 'string' && /^(language|appearance)-/.test(outcome)) return '/settings/preferences';
  return null;
}

/** The old query string, kept as it was, for the page it moves to. */
export function carryQuery(search: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, one);
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}
