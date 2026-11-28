import type { EnvironmentConfig } from '../config';

/**
 * Company SSO through Auth0 (T-104). The tenant's public settings come from deploy context, which
 * the deploy workflow fills from the GitHub Environment's variables (`live`: AUTH0_DOMAIN,
 * AUTH0_CLIENT_ID, AUTH0_AUDIENCE); the client secret and the session key live in Secrets Manager.
 * None set: email-code sign-in only, exactly as before. All set: SSO organizations sign in through
 * the tenant. Some but not all: synthesis stops, naming what is missing.
 */
export const AUTH0_CONTEXT = {
  domain: { key: 'auth0Domain', variable: 'AUTH0_DOMAIN' },
  clientId: { key: 'auth0ClientId', variable: 'AUTH0_CLIENT_ID' },
  audience: { key: 'auth0Audience', variable: 'AUTH0_AUDIENCE' },
} as const;

export interface CompanySso {
  readonly domain: string;
  readonly clientId: string;
  readonly audience: string;
}

/** The Secrets Manager secret holding `clientSecret` and `sessionSecret`; scripts/auth0-live-setup.sh sets both. */
export function auth0SecretName(config: Pick<EnvironmentConfig, 'name'>): string {
  return `pactlab/${config.name}/auth0/web`;
}

const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const CLIENT_ID = /^[A-Za-z0-9_-]{8,128}$/;
const AUDIENCE = /^https:\/\/[^\s]+$/;

/** Reads and checks the context; throws on a half or malformed configuration (fail closed). */
export function companySsoFromContext(config: EnvironmentConfig, read: (key: string) => unknown): CompanySso | null {
  const value = (key: string) => {
    const raw = read(`pactlab:${config.name}:${key}`);
    return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
  };
  const fields = Object.entries(AUTH0_CONTEXT).map(([field, { key, variable }]) => ({ field, key, variable, value: value(key) }));
  const set = fields.filter((entry) => entry.value !== undefined);
  if (set.length === 0) return null;
  const missing = fields.filter((entry) => entry.value === undefined);
  if (missing.length > 0) {
    throw new Error(
      `Company SSO is half-configured for ${config.name}: ${missing.map((entry) => `${entry.variable} (pactlab:${config.name}:${entry.key})`).join(', ')} missing. ` +
        'Set all three GitHub Environment variables, or none for email-code sign-in only.',
    );
  }
  if (!config.service?.companySso) throw new Error(`Company SSO is not offered in ${config.name}; remove the AUTH0_* variables from its GitHub Environment.`);
  const sso = Object.fromEntries(set.map((entry) => [entry.field, entry.value])) as unknown as CompanySso;
  if (!DOMAIN.test(sso.domain)) throw new Error('AUTH0_DOMAIN must be the tenant host without a scheme, e.g. pactlab.us.auth0.com');
  if (!CLIENT_ID.test(sso.clientId)) throw new Error('AUTH0_CLIENT_ID must be the application’s client id (letters, digits, - and _)');
  if (!AUDIENCE.test(sso.audience)) throw new Error('AUTH0_AUDIENCE must be the API identifier, an https:// URL such as https://pactlab-api');
  return sso;
}
