import type { ApiEnv } from '@pactlab/config';
import { QuickBooksOAuth, type SecretStore } from '@pactlab/connectors';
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
