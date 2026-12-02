/**
 * Where a card that used to sit on the one Settings page now lives (T-213d). Old links, emails and provider return
 * addresses name `/settings` with a card's anchor or outcome; they keep landing on the right page.
 */
const ORGANIZATION_ANCHORS = new Set(['deal-style', 'brand', 'investment-committee', 'signing', 'docusign', 'chat-apps', 'document-sources', 'api-access', 'organization', 'administration']);
const BILLING_ANCHORS = new Set(['billing', 'partner-code']);

/** The page an old anchor (without its `#`) now belongs on, or null when it stays on You. */
export function pageForAnchor(anchor: string): '/settings/organization' | '/settings/billing' | null {
  if (ORGANIZATION_ANCHORS.has(anchor)) return '/settings/organization';
  if (BILLING_ANCHORS.has(anchor)) return '/settings/billing';
  return null;
}

/** The page an old query (an outcome from before the split) now belongs on, or null when it stays on You. */
export function pageForQuery(search: Record<string, string | string[] | undefined>): '/settings/organization' | '/settings/billing' | null {
  if (search['billing'] !== undefined || search['partner'] !== undefined) return '/settings/billing';
  if (search['signing'] !== undefined || search['brand'] !== undefined || search['icp.cursor'] !== undefined || search['icq'] !== undefined || search['api.cursor'] !== undefined) return '/settings/organization';
  const outcome = search['outcome'];
  if (typeof outcome === 'string' && /^(persona|docusign|chat-|document-source)/.test(outcome)) return '/settings/organization';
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
