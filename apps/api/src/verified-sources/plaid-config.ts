import { PlaidClient, type SecretStore } from '@pactlab/connectors';
import type { VerifiedSourceDependencies } from './verified-sources.service';

/**
 * The bank feed through Plaid from the environment (T-200d). Pactlab's Plaid client id and secret come from
 * Secrets Manager into the task (`scripts/channel-key.sh <env> plaid`, secret `pactlab/<env>/messaging/plaid`,
 * created `unset`); a value still `unset` counts as not set. All or nothing: a half-set pair stops startup.
 * Without a credential store, live bank links stay off (an Item's access token has nowhere to go).
 * Plaid is paid per connection: Kumar's cost approval is recorded in tasks/…/T-200d.md (2026-11-29).
 * Read here until `packages/config` lists the variables.
 */
export function plaidLive(
  env: Readonly<Record<string, string | undefined>>,
  context: { readonly secrets: SecretStore | undefined; readonly fetch?: typeof fetch },
): VerifiedSourceDependencies['plaid'] {
  const read = (name: string) => {
    const value = env[name]?.trim();
    return value && value !== 'unset' ? value : undefined;
  };
  const clientId = read('PLAID_CLIENT_ID');
  const secret = read('PLAID_SECRET');
  if (!clientId && !secret) return null;
  if (!clientId || !secret) throw new Error('PLAID_CLIENT_ID and PLAID_SECRET must be set together');
  const environment = read('PLAID_ENVIRONMENT') ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') throw new Error('PLAID_ENVIRONMENT must be sandbox or production');
  if (!context.secrets) return null;
  return { client: new PlaidClient({ clientId, secret, environment, ...(context.fetch ? { fetch: context.fetch } : {}) }), secrets: context.secrets };
}
