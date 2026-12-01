import type { ApiEnv } from '@pactlab/config';
import { HubSpotOAuth, NetSuiteOAuth, QuickBooksOAuth, SalesforceOAuth, XeroOAuth, type SecretStore } from '@pactlab/connectors';
import type { VerifiedSourceDependencies } from './verified-sources.service';

/** The validated settings live QuickBooks consent reads (packages/config, T-200i). */
export type QuickBooksSettings = Pick<ApiEnv, 'QUICKBOOKS_CLIENT_ID' | 'QUICKBOOKS_CLIENT_SECRET' | 'QUICKBOOKS_ENVIRONMENT' | 'QUICKBOOKS_MINOR_VERSION'>;

/**
 * Live QuickBooks consent from the validated configuration (T-200b, T-200i). Pactlab's Intuit client id and
 * secret come from Secrets Manager into the task (`scripts/verified-source-key.sh`, created `unset`); the
 * config schema reads `unset` as not set and refuses a half-set pair at startup. Without a credential store,
 * live consent stays off (the seller's refresh token has nowhere to go).
 */
export function quickBooksLive(
  settings: QuickBooksSettings,
  context: { readonly secrets: SecretStore | undefined; readonly webOrigin: string; readonly stateSecret: string; readonly fetch?: typeof fetch },
): VerifiedSourceDependencies['live'] {
  const { QUICKBOOKS_CLIENT_ID: clientId, QUICKBOOKS_CLIENT_SECRET: clientSecret } = settings;
  if (!clientId || !clientSecret || !context.secrets) return null;
  return {
    quickBooks: new QuickBooksOAuth({ clientId, clientSecret, environment: settings.QUICKBOOKS_ENVIRONMENT, ...(context.fetch ? { fetch: context.fetch } : {}) }),
    minorVersion: settings.QUICKBOOKS_MINOR_VERSION,
    secrets: context.secrets,
    stateSecret: context.stateSecret,
    webOrigin: context.webOrigin,
  };
}

/**
 * Live NetSuite consent (T-200k): Pactlab's integration record from the validated configuration
 * (`NETSUITE_CLIENT_ID`, `NETSUITE_CLIENT_SECRET`, both or neither in `packages/config`). Without a
 * credential store it stays off, as QuickBooks does.
 */
export function netSuiteLive(
  config: { readonly NETSUITE_CLIENT_ID?: string | undefined; readonly NETSUITE_CLIENT_SECRET?: string | undefined },
  context: { readonly secrets: SecretStore | undefined; readonly webOrigin: string; readonly stateSecret: string; readonly fetch?: typeof fetch },
): VerifiedSourceDependencies['netSuite'] {
  const clientId = config.NETSUITE_CLIENT_ID;
  const clientSecret = config.NETSUITE_CLIENT_SECRET;
  if (!clientId || !clientSecret || !context.secrets) return null;
  return {
    oauth: new NetSuiteOAuth({ clientId, clientSecret, ...(context.fetch ? { fetch: context.fetch } : {}) }),
    secrets: context.secrets,
    stateSecret: context.stateSecret,
    webOrigin: context.webOrigin,
  };
}

type LiveContext = { readonly secrets: SecretStore | undefined; readonly webOrigin: string; readonly stateSecret: string; readonly fetch?: typeof fetch };

/**
 * Live HubSpot consent (T-200l): Pactlab's HubSpot app from the validated configuration (`HUBSPOT_CLIENT_ID`,
 * `HUBSPOT_CLIENT_SECRET`, both or neither in `packages/config`). Without a credential store it stays off.
 */
export function hubSpotLive(
  config: { readonly HUBSPOT_CLIENT_ID?: string | undefined; readonly HUBSPOT_CLIENT_SECRET?: string | undefined },
  context: LiveContext,
): VerifiedSourceDependencies['hubSpot'] {
  const clientId = config.HUBSPOT_CLIENT_ID;
  const clientSecret = config.HUBSPOT_CLIENT_SECRET;
  if (!clientId || !clientSecret || !context.secrets) return null;
  const fetcher = context.fetch ? { fetch: context.fetch } : {};
  return { oauth: new HubSpotOAuth({ clientId, clientSecret, ...fetcher }), secrets: context.secrets, stateSecret: context.stateSecret, webOrigin: context.webOrigin, ...fetcher };
}

/**
 * Live Salesforce consent (T-200l): Pactlab's connected app (`SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET`)
 * at the login host `SALESFORCE_LOGIN` names (production by default; sandbox for test.salesforce.com).
 */
export function salesforceLive(
  config: { readonly SALESFORCE_CLIENT_ID?: string | undefined; readonly SALESFORCE_CLIENT_SECRET?: string | undefined; readonly SALESFORCE_LOGIN?: 'production' | 'sandbox' | undefined },
  context: LiveContext,
): VerifiedSourceDependencies['salesforce'] {
  const clientId = config.SALESFORCE_CLIENT_ID;
  const clientSecret = config.SALESFORCE_CLIENT_SECRET;
  if (!clientId || !clientSecret || !context.secrets) return null;
  const fetcher = context.fetch ? { fetch: context.fetch } : {};
  return {
    oauth: new SalesforceOAuth({ clientId, clientSecret, environment: config.SALESFORCE_LOGIN ?? 'production', ...fetcher }),
    secrets: context.secrets,
    stateSecret: context.stateSecret,
    webOrigin: context.webOrigin,
    ...fetcher,
  };
}

/**
 * Live Xero consent (T-200j). Pactlab's Xero app client id and secret are validated by `packages/config`
 * (`XERO_CLIENT_ID` / `XERO_CLIENT_SECRET`, both or neither; `unset` is off). Without a credential store it
 * stays off, as QuickBooks does.
 */
export function xeroLive(
  config: { readonly XERO_CLIENT_ID?: string | undefined; readonly XERO_CLIENT_SECRET?: string | undefined },
  context: LiveContext,
): VerifiedSourceDependencies['xero'] {
  const clientId = config.XERO_CLIENT_ID;
  const clientSecret = config.XERO_CLIENT_SECRET;
  if (!clientId || !clientSecret || !context.secrets) return null;
  return { oauth: new XeroOAuth({ clientId, clientSecret, ...(context.fetch ? { fetch: context.fetch } : {}) }), secrets: context.secrets, stateSecret: context.stateSecret, webOrigin: context.webOrigin };
}

/**
 * Live Buildium (T-201b): on only where `BUILDIUM_LIVE=on` (packages/config; off by default, on in live for
 * Kumar's test) and a credential store exists, since the seller's read-only API key has nowhere else to go.
 */
export function buildiumLive(
  config: { readonly BUILDIUM_LIVE?: boolean | undefined },
  context: { readonly secrets: SecretStore | undefined; readonly fetch?: typeof fetch },
): VerifiedSourceDependencies['buildium'] {
  if (!config.BUILDIUM_LIVE || !context.secrets) return null;
  return { secrets: context.secrets, ...(context.fetch ? { fetch: context.fetch } : {}) };
}
