/**
 * The connector catalogue (T-202): what each shipped connector is, the trust level its records land at
 * (ADR 0078 §1) and what it proves. The Connections overview and the showcase demo read it; a provider
 * the product does not have is never listed. Plain words only; the app translates the category names.
 */
import type { TrustLevel } from '../evidence/trust';

export const CONNECTOR_CATEGORIES = ['LEDGER', 'BANK', 'PAYMENTS', 'CRM', 'CODE', 'DELIVERY', 'DOCUMENTS', 'AI_TOOLS', 'CONFIRMATION', 'CHECKS'] as const;
export type ConnectorCategory = (typeof CONNECTOR_CATEGORIES)[number];

export interface ConnectorEntry {
  readonly label: string;
  readonly category: ConnectorCategory;
  /** The level its records land at: 4 for a seller-granted pull, 2 for anything a person handed over. Level 5 is derived, never listed. */
  readonly trustLevel: Exclude<TrustLevel, 5>;
  /** One sentence: what the buyer can rely on it for. */
  readonly proves: string;
}

export const CONNECTOR_CATALOG = {
  quickbooks: { label: 'QuickBooks Online', category: 'LEDGER', trustLevel: 4, proves: 'Invoiced revenue and the company file, pulled from the ledger itself (forensics: age, posting lag, identity, number patterns).' },
  xero: { label: 'Xero', category: 'LEDGER', trustLevel: 4, proves: 'Invoiced revenue and the organisation record, pulled from the ledger; its legal name is checked against the target.' },
  netsuite: { label: 'NetSuite', category: 'LEDGER', trustLevel: 4, proves: 'Invoiced revenue and system notes, pulled from the ledger.' },
  plaid: { label: 'Bank feed (Plaid)', category: 'BANK', trustLevel: 4, proves: 'Deposits as the bank recorded them, to triangulate revenue against the ledger and Stripe.' },
  stripe: { label: 'Stripe', category: 'PAYMENTS', trustLevel: 2, proves: 'Billed revenue from the payment processor, the independent side of the ledger.' },
  billing_upload: { label: 'Billing export', category: 'PAYMENTS', trustLevel: 2, proves: 'Billed revenue from an uploaded export (for example Stripe), the independent side of the ledger.' },
  hubspot: { label: 'HubSpot', category: 'CRM', trustLevel: 4, proves: 'Closed-won deals and their edit history, compared with first invoices.' },
  salesforce: { label: 'Salesforce', category: 'CRM', trustLevel: 4, proves: 'Closed-won opportunities, compared with first invoices.' },
  github: { label: 'GitHub', category: 'CODE', trustLevel: 2, proves: 'Commit, pull-request and contributor activity (metadata only, never source code).' },
  github_org: { label: 'GitHub account', category: 'CODE', trustLevel: 2, proves: 'Every repository the seller selected, each synced on its own.' },
  jira: { label: 'Jira', category: 'DELIVERY', trustLevel: 2, proves: 'Delivery: issues, sprints and the links between tickets and commits.' },
  'google-drive': { label: 'Google Drive', category: 'DOCUMENTS', trustLevel: 2, proves: 'The data room the deal already uses, read without copying it by hand.' },
  onedrive: { label: 'OneDrive / SharePoint', category: 'DOCUMENTS', trustLevel: 2, proves: 'The data room the deal already uses, read without copying it by hand.' },
  vdr: { label: 'Virtual data room', category: 'DOCUMENTS', trustLevel: 2, proves: 'A synthetic data room, read like a live one.' },
  mcp: { label: 'MCP evidence server', category: 'AI_TOOLS', trustLevel: 2, proves: 'Read-only evidence from a provider MCP server (for example Dependabot alerts).' },
  'external-agent': { label: 'MCP submit_evidence', category: 'AI_TOOLS', trustLevel: 2, proves: 'A record an AI tool submitted for a person to check: evidence, never a finding by itself.' },
  'third-party-confirmation': { label: 'Independent confirmation', category: 'CONFIRMATION', trustLevel: 4, proves: 'A figure answered directly to the buyer by the bank or customer, bypassing the seller.' },
  'verified-checks': { label: 'Forensic checks', category: 'CHECKS', trustLevel: 2, proves: 'The results of the forensic and triangulation checks, citing the records behind them.' },
} as const satisfies Readonly<Record<string, ConnectorEntry>>;

export type CatalogProvider = keyof typeof CONNECTOR_CATALOG;

export function isCatalogProvider(provider: string): provider is CatalogProvider {
  return Object.hasOwn(CONNECTOR_CATALOG, provider);
}

/** The catalogue entry, or a neutral one for a provider not catalogued (its records are read as handed over). */
export function connectorEntry(provider: string): ConnectorEntry {
  return isCatalogProvider(provider) ? CONNECTOR_CATALOG[provider] : { label: provider, category: 'CHECKS', trustLevel: 2, proves: 'Records handed to Pactlab.' };
}
