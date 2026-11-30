import { NetSuiteOAuth, QuickBooksOAuth, XeroOAuth, type SecretStore } from '@pactlab/connectors';
import type { VerifiedSourceDependencies } from './verified-sources.service';

/**
 * Live QuickBooks consent from the environment (T-200b). Pactlab's Intuit client id and secret come
 * from Secrets Manager into the task (`scripts/verified-source-key.sh`, created `unset`); a value still
 * `unset` counts as not set. All or nothing: a half-set group stops startup, so live consent is never
 * half on. Without a credential store, live consent stays off (the seller's refresh token has nowhere to go).
 * Read here until `packages/config` lists the variables.
 */
export function quickBooksLive(
  env: Readonly<Record<string, string | undefined>>,
  context: { readonly secrets: SecretStore | undefined; readonly webOrigin: string; readonly stateSecret: string; readonly fetch?: typeof fetch },
): VerifiedSourceDependencies['live'] {
  const read = (name: string) => {
    const value = env[name]?.trim();
    return value && value !== 'unset' ? value : undefined;
  };
  const clientId = read('QUICKBOOKS_CLIENT_ID');
  const clientSecret = read('QUICKBOOKS_CLIENT_SECRET');
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) throw new Error('QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET must be set together');
  const environment = read('QUICKBOOKS_ENVIRONMENT') ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') throw new Error('QUICKBOOKS_ENVIRONMENT must be sandbox or production');
  // Intuit appends a minor version to every request; pinned by the deployment, digits only.
  const minorVersion = read('QUICKBOOKS_MINOR_VERSION') ?? '75';
  if (!/^\d{1,4}$/.test(minorVersion)) throw new Error('QUICKBOOKS_MINOR_VERSION must be digits');
  if (!context.secrets) return null;
  return {
    quickBooks: new QuickBooksOAuth({ clientId, clientSecret, environment, ...(context.fetch ? { fetch: context.fetch } : {}) }),
    minorVersion,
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

/**
 * Live Xero consent (T-200j). Pactlab's Xero app client id and secret are validated by `packages/config`
 * (`XERO_CLIENT_ID` / `XERO_CLIENT_SECRET`, both or neither; `unset` is off). Without a credential store it
 * stays off, as QuickBooks does.
 */
export function xeroLive(
  config: { readonly XERO_CLIENT_ID?: string | undefined; readonly XERO_CLIENT_SECRET?: string | undefined },
  context: { readonly secrets: SecretStore | undefined; readonly webOrigin: string; readonly stateSecret: string; readonly fetch?: typeof fetch },
): VerifiedSourceDependencies['xero'] {
  const clientId = config.XERO_CLIENT_ID;
  const clientSecret = config.XERO_CLIENT_SECRET;
  if (!clientId || !clientSecret || !context.secrets) return null;
  return {
    oauth: new XeroOAuth({ clientId, clientSecret, ...(context.fetch ? { fetch: context.fetch } : {}) }),
    secrets: context.secrets,
    stateSecret: context.stateSecret,
    webOrigin: context.webOrigin,
  };
}
