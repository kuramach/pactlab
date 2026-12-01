import { DOCUMENT_OAUTH_PROVIDERS } from './document-source/oauth';
import { HUBSPOT_PROVIDER } from './crm/hubspot';
import { SALESFORCE_PROVIDER } from './crm/salesforce';
import { GITHUB_PROVIDER } from './github/types';
import { JIRA_PROVIDER } from './jira/types';
import { PLAID_PROVIDER } from './bank/plaid';
import { NETSUITE_PROVIDER } from './ledger/netsuite';
import { QUICKBOOKS_PROVIDER } from './ledger/quickbooks';
import { XERO_PROVIDER } from './ledger/xero';
import { STRIPE_PROVIDER } from './stripe/invoice-line';
import { BUILDIUM_PROVIDER } from './property-management/buildium.fixture';

/**
 * Every third-party provider Pactlab connects to (T-203): the brand registry. Each id has a row in `PROVIDER_BRANDS`
 * (`@pactlab/ui`) naming the provider's own guidelines, so its connect button, logo and name show in its own brand.
 * `providers.test.ts` fails a connector added under `src/` without an id here, and an id here without a brand row.
 *
 * Pactlab's own sources are not providers: the synthetic data room (`vdr`), Rinse, imports, fixtures, and MCP servers
 * (each one a server the organization names, shown by its own name).
 */
export const CONNECTOR_PROVIDERS = [
  // Messaging (T-180, T-181, T-182): the provider ids the contact and chat-app APIs accept, lower-cased.
  'slack',
  'teams',
  'line',
  'telegram',
  'whatsapp',
  // Documents (ADR 0038).
  ...DOCUMENT_OAUTH_PROVIDERS,
  // Code and delivery.
  GITHUB_PROVIDER,
  JIRA_PROVIDER,
  // Signing (ADR 0036): `SigningProviderName`, lower-cased.
  'docusign',
  'boldsign',
  // Payments.
  STRIPE_PROVIDER,
  // Ledgers and CRM (verified sources, ADR 0078).
  QUICKBOOKS_PROVIDER,
  XERO_PROVIDER,
  NETSUITE_PROVIDER,
  SALESFORCE_PROVIDER,
  HUBSPOT_PROVIDER,
  // The bank feed (verified sources, T-200d).
  PLAID_PROVIDER,
  // Property management (verified sources, T-201).
  BUILDIUM_PROVIDER,
  // Server-side data with no button: their names in source lists follow the brand table.
  'rentcast',
  'google-maps',
  'imf',
] as const;

export type ConnectorProvider = (typeof CONNECTOR_PROVIDERS)[number];
