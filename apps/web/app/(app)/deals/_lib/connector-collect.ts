import { CONNECTOR_CATEGORIES, connectorStatus, SHOWN_CONNECTORS, type ConnectorCatalogEntry, type ConnectorCategoryId, type ConnectorStatus, type LiveConnectorSwitches } from '@pactlab/ui/connectors';

/**
 * Every connector Pactlab supports, in the pact's Collect step (T-213g, Kumar 2026-12-01): the same `SHOWN_CONNECTORS`
 * the site's `/connectors` page reads (never a hidden one, T-214j), grouped by category, the pact's own industry first and then the rest. Each entry
 * says what it proves, the trust level it reaches, whether it is connected on this pact, and what a person can do now:
 * open its connect flow (live), import its export (file import), or read that it is coming soon (Pactlab's key for it
 * isn't loaded yet), never a button that does nothing.
 */

export type CollectAction =
  /** Open the connect flow (or the import, for a file export). */
  | { readonly kind: 'connect' | 'import'; readonly href: string }
  /** Coming soon: live access waits on Pactlab's key; `href` is where to try it on a synthetic company, where Pactlab has one. */
  | { readonly kind: 'waiting'; readonly href: string | null }
  /** Set up outside this pact, or nothing to do here (Pactlab's own signing, a server-side feed). */
  | { readonly kind: 'none' };

export interface CollectRow {
  readonly entry: ConnectorCatalogEntry;
  readonly status: ConnectorStatus;
  /** Connected on this pact; null where a connector is not per pact (signing, notifications, Pactlab's own MCP server). */
  readonly connected: boolean | null;
  readonly action: CollectAction;
}

export interface CollectGroup {
  readonly category: ConnectorCategoryId;
  readonly rows: readonly CollectRow[];
}

export interface CollectView {
  /** Connectors that apply to this pact's industry (or to every industry). */
  readonly forPact: readonly CollectGroup[];
  /** The rest, for other industries: still listed, so the whole catalog is in view. */
  readonly others: readonly CollectGroup[];
}

export interface CollectInput {
  readonly dealId: string;
  /** The pact's industry, as the site's slug (`packFor(companyType).slug`); null reads every connector as the pact's. */
  readonly industry: string | null;
  /** Provider ids with a connection on this pact (connections, document sources, Rinse sets). */
  readonly connected: ReadonlySet<string>;
  /** This environment's switches: what is live here, beyond the catalog's own gate. */
  readonly switches: LiveConnectorSwitches;
  /** Connectors whose live flow is set up in this environment (Pactlab's client keys present). */
  readonly liveHere: ReadonlySet<string>;
  /** Connectors whose key is loaded, as the API's connector status reports them: the same status the site shows (T-214j). */
  readonly configured: ReadonlySet<string>;
}

/** Connectors that hold this pact's evidence, so "connected on this pact" means something. */
const PER_PACT = new Set(['quickbooks', 'xero', 'netsuite', 'plaid', 'stripe', 'salesforce', 'hubspot', 'buildium', 'appfolio', 'yardi', 'realpage', 'entrata', 'github', 'jira', 'google-drive', 'onedrive', 'rinse', 'mcp', 'rentcast']);

/** Seller-granted pulls whose connect flow, and synthetic companies, sit on Verified sources (T-200, T-201). */
const VERIFIED = new Set(['quickbooks', 'xero', 'netsuite', 'plaid', 'salesforce', 'hubspot', 'buildium']);
/** Property-management exports: the rent roll's import (T-201c brings each platform's own recognised layout). */
const PROPERTY_EXPORT = new Set(['appfolio', 'yardi', 'realpage', 'entrata']);

/** Where a connector's own flow opens, for this pact; null when it has none in the app (an API-only or server-side feed). */
export function connectHref(id: string, dealId: string): string | null {
  const pact = `/deals/${dealId}`;
  if (VERIFIED.has(id)) return `${pact}/sources/verified`;
  switch (id) {
    case 'github':
      return `${pact}/sources/github`;
    case 'google-drive':
    case 'onedrive':
      return `${pact}/sources#data-room`;
    case 'rinse':
      return `${pact}/sources#rinse`;
    case 'imf':
      return `${pact}/foresight`;
    case 'rentcast':
    case 'google-maps':
      return `${pact}/property`;
    case 'pactlab-mcp':
      return '/settings';
    case 'docusign':
    case 'slack':
    case 'teams':
      return '/settings/organization';
    case 'line':
    case 'telegram':
      return '/settings/profile';
    default:
      return null;
  }
}

/** The import a file export opens, with its format chosen; null when this pact has no import for it. */
export function importHref(id: string, dealId: string, forPact: boolean): string | null {
  const pact = `/deals/${dealId}`;
  if (id === 'stripe') return `${pact}/sources/upload?system=stripe`;
  if (PROPERTY_EXPORT.has(id)) return forPact ? `${pact}/sources/upload?target=MULTIFAMILY_RENT_ROLL` : null;
  if (id === 'rinse') return `${pact}/sources#rinse`;
  return null;
}

const appliesTo = (entry: ConnectorCatalogEntry, industry: string | null) => industry === null || entry.industries === 'all' || entry.industries.includes(industry);

function actionFor(entry: ConnectorCatalogEntry, status: ConnectorStatus, input: CollectInput, forPact: boolean): CollectAction {
  if (status === 'export') {
    const href = importHref(entry.id, input.dealId, forPact);
    return href ? { kind: 'import', href } : { kind: 'none' };
  }
  const href = connectHref(entry.id, input.dealId);
  if (status === 'live') return href ? { kind: 'connect', href } : { kind: 'none' };
  // Coming soon: the verified-source providers have synthetic companies to try on Verified sources.
  return { kind: 'waiting', href: VERIFIED.has(entry.id) ? href : null };
}

export function collectConnectors(input: CollectInput): CollectView {
  const rows = SHOWN_CONNECTORS.map((entry) => {
    const status: ConnectorStatus = input.liveHere.has(entry.id) ? 'live' : connectorStatus(entry, input.switches, input.configured);
    const forPact = appliesTo(entry, input.industry);
    const row: CollectRow = { entry, status, connected: PER_PACT.has(entry.id) ? input.connected.has(entry.id) : null, action: actionFor(entry, status, input, forPact) };
    return { row, forPact };
  });
  const group = (pick: boolean) =>
    CONNECTOR_CATEGORIES.map((category) => ({ category, rows: rows.filter((item) => item.forPact === pick && item.row.entry.category === category).map((item) => item.row) })).filter((entry) => entry.rows.length > 0);
  return { forPact: group(true), others: group(false) };
}

/** The provider ids a connection's provider counts as (a GitHub account holds GitHub repositories). */
export function catalogIdOf(provider: string): string {
  if (provider === 'github_org') return 'github';
  return provider;
}
