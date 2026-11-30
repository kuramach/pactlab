import { QuickBooksOAuth, type SecretStore } from '@pactlab/connectors';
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
