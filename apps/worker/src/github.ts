import { readFileSync } from 'node:fs';
import { AppAuth, LocalEncryptedSecretStore, UnavailableSecretStore, type FetchLike } from '@pactlab/connectors';
import type { RepositorySyncDependencies } from '@pactlab/db';
import { z } from 'zod';

/**
 * GitHub access for repository syncs (T-056), from the same variables the API
 * reads: Pactlab's App (all three or none) and, on a laptop, the local
 * encrypted secret store for seller tokens. Validated at startup; a partly set
 * group fails. Deployed workers do not carry these yet (ADR 0076), so the API
 * keeps live syncs in its own process there.
 */
const settingsSchema = z
  .object({
    APP_ENV: z.string().default('local'),
    GITHUB_APP_ID: z.string().regex(/^\d+$/).optional(),
    GITHUB_APP_PRIVATE_KEY_PATH: z.string().min(1).optional(),
    LOCAL_SECRETS_DIR: z.string().min(1).optional(),
    LOCAL_SECRETS_KEY: z.string().min(1).optional(),
  })
  .refine((env) => (env.GITHUB_APP_ID === undefined) === (env.GITHUB_APP_PRIVATE_KEY_PATH === undefined), 'Set GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY_PATH together')
  .refine((env) => (env.LOCAL_SECRETS_DIR === undefined) === (env.LOCAL_SECRETS_KEY === undefined), 'Set LOCAL_SECRETS_DIR and LOCAL_SECRETS_KEY together');

const blankless = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== '' && value !== 'unset'));

export function githubSyncDependencies(env: NodeJS.ProcessEnv, http: FetchLike = (input, init) => fetch(input, init)): RepositorySyncDependencies {
  const settings = settingsSchema.parse(blankless(env));
  return {
    app: settings.GITHUB_APP_ID && settings.GITHUB_APP_PRIVATE_KEY_PATH ? new AppAuth({ appId: settings.GITHUB_APP_ID, privateKeyPem: readFileSync(settings.GITHUB_APP_PRIVATE_KEY_PATH, 'utf8') }, http) : null,
    secrets:
      settings.APP_ENV === 'local' && settings.LOCAL_SECRETS_DIR && settings.LOCAL_SECRETS_KEY
        ? new LocalEncryptedSecretStore(settings.LOCAL_SECRETS_DIR, settings.LOCAL_SECRETS_KEY)
        : new UnavailableSecretStore(),
    fetch: http,
  };
}
