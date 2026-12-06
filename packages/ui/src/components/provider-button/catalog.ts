import { PROVIDER_BRANDS, type ProviderBrand, type ProviderId, type ProviderMark } from './brands';

/**
 * Every connector Pactlab supports, in one list (T-214i, Kumar 2026-12-01): the site's `/connectors` page and the app's
 * Collect step read it, so neither can list a connector the product lacks or miss one it has.
 * `packages/connectors/src/providers.test.ts` holds it to the connector registry (`CONNECTOR_PROVIDERS`) and to the
 * property-management platforms; the site's test holds the page to it and the live switches to `infra/cdk/config/prod.ts`.
 *
 * Status is never typed: it follows from what decides it (`connectorStatus`).
 * - `own`: Pactlab's own service, on wherever Pactlab runs.
 * - `public`: a public source that needs no credential (the IMF's DataMapper API, `MACRO_FORECAST_SOURCE=imf` by default).
 * - `switch`: a flag in the live environment's config (`buildiumLive`).
 * - `credential`: a live adapter is built; it is live once Pactlab's key for it is loaded in the live environment (an app
 *   review, a partner approval or Pactlab's account key, each created `unset` by the deploy). The API says which keys are
 *   loaded (`GET /v1/public/connectors/status`, T-214j); until then it is "coming soon" (and runs on the synthetic
 *   companies in the app).
 * - `export`: the provider's standard file export is imported (ADR 0042); no live adapter.
 *
 * A `hidden` entry stays in the catalog (the registry holds it there) but is never shown, on the site or in the app,
 * until Kumar turns it on (`SHOWN_CONNECTORS`).
 */

export const CONNECTOR_CATEGORIES = ['ledgers', 'bank', 'crm', 'property', 'code', 'documents', 'signing', 'market', 'ai', 'notifications'] as const;
export type ConnectorCategoryId = (typeof CONNECTOR_CATEGORIES)[number];

/** How it reaches Pactlab: the seller signs in at the provider, pastes a read-only key, imports a file, or Pactlab reads it server-side. */
export const CONNECTOR_METHODS = ['sign-in', 'api-key', 'export', 'server'] as const;
export type ConnectorMethod = (typeof CONNECTOR_METHODS)[number];

/** `soon`: built, waiting on Pactlab's key or the provider (said "coming soon", never "synthetic": that is internal language). */
export const CONNECTOR_STATUSES = ['live', 'soon', 'export'] as const;
export type ConnectorStatus = (typeof CONNECTOR_STATUSES)[number];

/** The live environment's connector switches, as `infra/cdk/config/prod.ts` sets them. */
export interface LiveConnectorSwitches {
  readonly buildiumLive: boolean;
}

export type ConnectorGate = 'own' | 'public' | 'credential' | 'export' | { readonly switch: keyof LiveConnectorSwitches };

interface ConnectorRow {
  readonly id: string;
  /** The provider's name as its brand writes it; read from `PROVIDER_BRANDS` where the provider has a row. */
  readonly name?: string;
  readonly category: ConnectorCategoryId;
  readonly method: ConnectorMethod;
  /** One line, in English: what the buyer can rely on it for. The site and the app translate it. */
  readonly proves: string;
  /** The trust level (T-200 ladder) its records reach; null where it brings no deal evidence (signing, notifications). */
  readonly level: 2 | 3 | 4 | null;
  /** The site's industry slugs that use it, or every industry. */
  readonly industries: 'all' | readonly string[];
  readonly gate: ConnectorGate;
  /** Why it is off every page for now, with who decided and when; a hidden entry never renders. */
  readonly hidden?: string;
}

export interface ConnectorCatalogEntry extends ConnectorRow {
  readonly name: string;
  /** The brand row for its logo, where the provider has one. */
  readonly brand: ProviderId | null;
}

const PROPERTY = ['multifamily', 'multifamily-syndication'];
const REAL_ESTATE = ['multifamily', 'multifamily-syndication', 'commercial-property', 'hotels'];
const SOFTWARE = ['software-saas', 'fintech', 'ecommerce-dtc'];

const ROWS: readonly ConnectorRow[] = [
  { id: 'quickbooks', category: 'ledgers', method: 'sign-in', proves: 'Revenue, invoices and the company file, from the books.', level: 4, industries: 'all', gate: 'credential' },
  { id: 'xero', category: 'ledgers', method: 'sign-in', proves: 'Revenue and the legal entity, from the books.', level: 4, industries: 'all', gate: 'credential' },
  { id: 'netsuite', category: 'ledgers', method: 'sign-in', proves: 'Revenue and the ledger’s own change history.', level: 4, industries: 'all', gate: 'credential' },
  { id: 'plaid', category: 'bank', method: 'sign-in', proves: 'Deposits as the bank recorded them, against the books.', level: 4, industries: 'all', gate: 'credential' },
  { id: 'stripe', category: 'bank', method: 'export', proves: 'Billed revenue from the payment processor.', level: 2, industries: SOFTWARE, gate: 'export' },
  { id: 'salesforce', category: 'crm', method: 'sign-in', proves: 'Closed-won deals, against the first invoices.', level: 4, industries: 'all', gate: 'credential' },
  { id: 'hubspot', category: 'crm', method: 'sign-in', proves: 'Closed-won deals and their edit history.', level: 4, industries: 'all', gate: 'credential' },
  { id: 'buildium', category: 'property', method: 'api-key', proves: 'The rent roll, leases and the property’s books.', level: 4, industries: PROPERTY, gate: { switch: 'buildiumLive' } },
  { id: 'appfolio', name: 'AppFolio', category: 'property', method: 'export', proves: 'The rent roll, tenant ledger and general ledger.', level: 2, industries: PROPERTY, gate: 'export' },
  { id: 'yardi', name: 'Yardi', category: 'property', method: 'export', proves: 'The rent roll and ledgers.', level: 2, industries: PROPERTY, gate: 'export' },
  { id: 'realpage', name: 'RealPage', category: 'property', method: 'export', proves: 'The rent roll and ledgers.', level: 2, industries: PROPERTY, gate: 'export' },
  { id: 'entrata', name: 'Entrata', category: 'property', method: 'export', proves: 'The rent roll and ledgers.', level: 2, industries: PROPERTY, gate: 'export' },
  { id: 'github', category: 'code', method: 'sign-in', proves: 'Commit, pull-request and contributor activity, never the code.', level: 2, industries: SOFTWARE, gate: 'credential' },
  { id: 'jira', category: 'code', method: 'api-key', proves: 'Issues, sprints and delivery pace.', level: 2, industries: SOFTWARE, gate: 'credential' },
  { id: 'google-drive', category: 'documents', method: 'sign-in', proves: 'The data room the deal already uses.', level: 2, industries: 'all', gate: 'credential' },
  { id: 'onedrive', category: 'documents', method: 'sign-in', proves: 'The data room the deal already uses, on OneDrive or SharePoint.', level: 2, industries: 'all', gate: 'credential' },
  { id: 'rinse', name: 'Pactlab Rinse folders', category: 'documents', method: 'export', proves: 'Documents the seller prepared and fingerprinted in Rinse.', level: 3, industries: 'all', gate: 'own' },
  { id: 'docusign', category: 'signing', method: 'server', proves: 'The signed agreement and its envelope record.', level: null, industries: 'all', gate: 'credential' },
  { id: 'boldsign', category: 'signing', method: 'server', proves: 'The signed agreement and its envelope record.', level: null, industries: 'all', gate: 'credential' },
  { id: 'rentcast', category: 'market', method: 'server', proves: 'Market rents and property facts, against the rent roll.', level: 2, industries: PROPERTY, gate: 'credential' },
  { id: 'google-maps', category: 'market', method: 'server', proves: 'Where the property is, and photos of it.', level: 2, industries: REAL_ESTATE, gate: 'credential' },
  { id: 'imf', category: 'market', method: 'server', proves: 'Published macro forecasts for the valuation’s outlook.', level: 2, industries: 'all', gate: 'public' },
  { id: 'mcp', name: 'MCP servers', category: 'ai', method: 'api-key', proves: 'Read-only evidence from a provider’s MCP server.', level: 2, industries: 'all', gate: 'own' },
  { id: 'pactlab-mcp', name: 'Pactlab MCP server', category: 'ai', method: 'sign-in', proves: 'Your AI tools read the pact and submit evidence for a person to check.', level: 2, industries: 'all', gate: 'own' },
  { id: 'slack', category: 'notifications', method: 'sign-in', proves: 'Pact activity and urgent alerts in a channel.', level: null, industries: 'all', gate: 'credential' },
  { id: 'teams', category: 'notifications', method: 'sign-in', proves: 'Pact activity and urgent alerts in a channel.', level: null, industries: 'all', gate: 'credential' },
  { id: 'line', category: 'notifications', method: 'sign-in', proves: 'Pact activity and urgent alerts in LINE.', level: null, industries: 'all', gate: 'credential' },
  { id: 'telegram', category: 'notifications', method: 'sign-in', proves: 'Pact activity and urgent alerts in Telegram.', level: null, industries: 'all', gate: 'credential' },
  { id: 'whatsapp', category: 'notifications', method: 'server', proves: 'Urgent alerts to a verified phone number.', level: null, industries: 'all', gate: 'credential', hidden: 'deferred by Kumar 2026-11-27' },
];

const isBrand = (id: string): id is ProviderId => Object.hasOwn(PROVIDER_BRANDS, id);

/** Every connector, in category order, each named as its brand writes it. */
export const CONNECTOR_CATALOG: readonly ConnectorCatalogEntry[] = CONNECTOR_CATEGORIES.flatMap((category) =>
  ROWS.filter((row) => row.category === category).map((row) => {
    const brand = isBrand(row.id) ? row.id : null;
    const name = brand ? PROVIDER_BRANDS[brand].name : row.name;
    if (!name) throw new Error(`Connector ${row.id} has no brand row and no name`);
    return { ...row, name, brand };
  }),
);

/** Every connector a page may show: the catalog without its hidden entries. */
export const SHOWN_CONNECTORS: readonly ConnectorCatalogEntry[] = CONNECTOR_CATALOG.filter((entry) => !entry.hidden);

/** The shown connectors whose live access waits on a key of Pactlab's: the ones the API's status endpoint answers for. */
export const CREDENTIAL_CONNECTORS: readonly string[] = SHOWN_CONNECTORS.filter((entry) => entry.gate === 'credential').map((entry) => entry.id);

/**
 * A connector's status. `configured`: the credential-gated connectors whose key is loaded in the live environment, as
 * the API reports them (T-214j); without it (the API unreachable) every credential-gated connector is "coming soon".
 */
export function connectorStatus(entry: Pick<ConnectorRow, 'id' | 'gate'>, live: LiveConnectorSwitches, configured: ReadonlySet<string> = new Set()): ConnectorStatus {
  const { gate } = entry;
  if (gate === 'own' || gate === 'public') return 'live';
  if (gate === 'export') return 'export';
  if (gate === 'credential') return configured.has(entry.id) ? 'live' : 'soon';
  return live[gate.switch] ? 'live' : 'soon';
}

/** The provider's mark and its colour on a light page, as the site's list and the app's Collect step draw it; null without a brand row. */
export function connectorMark(entry: Pick<ConnectorCatalogEntry, 'brand'>): { readonly mark: ProviderMark; readonly colour: string | undefined } | null {
  if (!entry.brand) return null;
  const brand: ProviderBrand = PROVIDER_BRANDS[entry.brand];
  if (!brand.mark) return null;
  // On a white page: a brand-style mark in its brand colour (GitHub black, Telegram blue), else as the neutral button draws it.
  return { mark: brand.mark, colour: brand.style === 'brand' ? brand.light.background : (brand.light.mark ?? brand.light.foreground) };
}
