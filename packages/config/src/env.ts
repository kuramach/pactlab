import { z } from 'zod';

export const appEnvironments = ['local', 'test', 'dev', 'qa', 'stage', 'production'] as const;
export type AppEnvironment = (typeof appEnvironments)[number];

const nonEmpty = z.string().trim().min(1);
/** A Claude model or inference profile on Bedrock: never another provider's model. */
/** `provider:modelId`, e.g. `anthropic:claude-opus-5-5` or `openai:gpt-5.5` (T-132). */
const jobOverride = z.string().regex(/^(bedrock|anthropic|openai|google):[A-Za-z0-9][A-Za-z0-9._:/-]{1,199}$/, 'provider:modelId, e.g. anthropic:claude-opus-5-5');
const claudeModelId = z.string().trim().regex(/^(?:[a-z]{2,6}\.)?anthropic\.claude-[a-z0-9.:-]+$/, 'a Claude model ID such as us.anthropic.claude-sonnet-5-5');

const postgresUrl = nonEmpty.refine(
  (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
  'must be a postgres:// or postgresql:// URL',
);

const redisUrl = nonEmpty.refine(
  (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
  'must be a redis:// or rediss:// URL',
);

/** A blank line in .env (`NAME=`) means "not set". */
const unsetIfBlank = <T extends z.ZodType>(schema: T) => z.preprocess((value) => (value === '' ? undefined : value), schema);

const port = z.coerce.number().int().min(1).max(65535);

/** `unset` (the placeholder a deployed secret starts as) or blank means "not set". */
const unsetValue = (value: unknown) => (value === '' || value === 'unset' ? undefined : value);
const optionalSecret = z.preprocess(unsetValue, z.string().min(1).optional());

/**
 * Auth0 (company SSO, T-104). The tenant host has no scheme (`pactlab.us.auth0.com`); a deployed
 * secret still holding its `unset` placeholder counts as not set, so a half-finished setup fails
 * startup by name instead of signing anyone in with a placeholder.
 */
const auth0Domain = z.preprocess(
  unsetValue,
  z.string().trim().regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, 'the tenant host without a scheme, e.g. pactlab.us.auth0.com').optional(),
);
const auth0Value = z.preprocess(unsetValue, nonEmpty.optional());

/**
 * Auth0 is optional per deployment (organizations may use email one-time
 * codes instead), but never half-configured: either every listed variable
 * is set or none is. Missing ones are named; values are never echoed.
 */
function allOrNone<T extends Record<string, unknown>>(keys: readonly (keyof T & string)[]) {
  return (value: T, context: z.RefinementCtx) => {
    const present = keys.filter((key) => value[key] !== undefined);
    if (present.length === 0 || present.length === keys.length) return;
    for (const key of keys) {
      if (value[key] === undefined) {
        context.addIssue({ code: 'custom', path: [key], message: `required together with ${present.join(', ')}` });
      }
    }
  };
}

/**
 * Deployed storage, email and scanning (ADR 0019). Unset keeps the local
 * behaviour (file store and mail folder under APP_ENV=local); anything else
 * fails closed. Scanning (T-103, ADR 0019 addendum): live runs GuardDuty
 * Malware Protection for S3 (uploads wait in the evidence bucket's quarantine
 * for its verdict) and refuses to start without it; dev, qa and stage keep the
 * signature scanner unless GuardDuty is turned on for them; local and CI may
 * use the fixture quarantine, which never calls AWS.
 */
const SIGNATURE_SCANNER_ENVS: readonly AppEnvironment[] = ['local', 'test', 'dev', 'qa', 'stage'];
const FIXTURE_SCANNER_ENVS: readonly AppEnvironment[] = ['local', 'test'];
const deployedStorageFields = {
  /** `s3`: originals in the environment's evidence bucket (task-role credentials). Unset: the local file store. */
  DOCUMENT_STORE: unsetIfBlank(z.enum(['s3']).optional()),
  DOCUMENT_BUCKET: unsetIfBlank(nonEmpty.optional()),
  /** KMS key (ARN or id) for SSE-KMS on every original. */
  DOCUMENT_KMS_KEY_ID: unsetIfBlank(nonEmpty.optional()),
  /**
   * `guardduty`: GuardDuty Malware Protection for S3 on the evidence bucket's quarantine prefix (required on live).
   * `signature`: the built-in signature scanner (local to stage). `fixture`: fixture verdicts (local and CI only).
   * Unset: local runs only (the signature scanner).
   */
  MALWARE_SCANNER: unsetIfBlank(z.enum(['signature', 'guardduty', 'fixture']).optional()),
  /** The SNS topic GuardDuty's scan-result events reach through EventBridge; without it the sweep reads the tags. */
  MALWARE_SCAN_EVENTS_TOPIC_ARN: unsetIfBlank(nonEmpty.optional()),
};
function deployedStorageRules(value: { APP_ENV: AppEnvironment; DOCUMENT_STORE?: string | undefined; DOCUMENT_BUCKET?: string | undefined; DOCUMENT_KMS_KEY_ID?: string | undefined; MALWARE_SCANNER?: string | undefined; AWS_REGION?: string | undefined }, context: z.RefinementCtx) {
  if (value.DOCUMENT_STORE === 's3') {
    for (const key of ['DOCUMENT_BUCKET', 'DOCUMENT_KMS_KEY_ID', 'AWS_REGION'] as const) {
      if (!value[key]) context.addIssue({ code: 'custom', path: [key], message: 'required when DOCUMENT_STORE is s3' });
    }
  }
  if (value.MALWARE_SCANNER === 'signature' && !SIGNATURE_SCANNER_ENVS.includes(value.APP_ENV)) {
    context.addIssue({ code: 'custom', path: ['MALWARE_SCANNER'], message: 'the signature scanner is not allowed here, which needs a managed scanner' });
  }
  if (value.MALWARE_SCANNER === 'fixture' && !FIXTURE_SCANNER_ENVS.includes(value.APP_ENV)) {
    context.addIssue({ code: 'custom', path: ['MALWARE_SCANNER'], message: 'the fixture scanner is for local runs and tests only' });
  }
  if (value.MALWARE_SCANNER === 'guardduty' && value.DOCUMENT_STORE !== 's3') {
    context.addIssue({ code: 'custom', path: ['MALWARE_SCANNER'], message: 'GuardDuty scans the evidence bucket: DOCUMENT_STORE must be s3' });
  }
  if (value.APP_ENV === 'production' && value.MALWARE_SCANNER !== 'guardduty') {
    context.addIssue({ code: 'custom', path: ['MALWARE_SCANNER'], message: 'live needs the managed scanner: set MALWARE_SCANNER=guardduty' });
  }
}

/**
 * Unreleased packs (Kumar, 2026-11-01): previewable where they are tested
 * (local, test, dev, qa), hidden in stage and production. `PACK_PREVIEW`
 * overrides the default either way.
 */
export function packPreviewEnabled(appEnv: AppEnvironment, setting: 'true' | 'false' | undefined): boolean {
  return setting ? setting === 'true' : ['local', 'test', 'dev', 'qa'].includes(appEnv);
}

/** True when the deployment has Auth0 configured. */
export function auth0Configured(env: { AUTH0_DOMAIN?: string | undefined }): boolean {
  return env.AUTH0_DOMAIN !== undefined;
}

export const baseEnvSchema = z.object({
  APP_ENV: z.enum(appEnvironments),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export const apiEnvSchema = baseEnvSchema.extend({
  API_PORT: port.default(4000),
  APP_WEB_ORIGIN: z.url(),
  /** Where `/v1` is reachable from outside (the MCP server's address, T-084). Unset: APP_WEB_ORIGIN (stage, live), or http://localhost:API_PORT locally. */
  API_PUBLIC_ORIGIN: unsetIfBlank(z.url().optional()),
  /** Passkey relying party (T-108): the web host passkeys are bound to. Unset: APP_WEB_ORIGIN's host. */
  WEBAUTHN_RP_ID: unsetIfBlank(z.string().trim().regex(/^[a-z0-9.-]+$/).optional()),
  DATABASE_URL: postgresUrl,
  AUTH0_DOMAIN: auth0Domain,
  AUTH0_AUDIENCE: auth0Value,
  /** Local-only directory for uploaded document originals. */
  DOCUMENT_STORE_DIR: nonEmpty.optional(),
  /** BullMQ Redis. Set: imports over 5,000 rows run on the worker with progress; unset: every import runs inline. */
  REDIS_URL: redisUrl.optional(),
  /** Signs email-code session tokens and keys code hashes; at least 32 characters. */
  AUTH_TOKEN_SECRET: nonEmpty.min(32, 'must be at least 32 characters'),
  /** Local-only directory where sign-in emails are written instead of sent. */
  LOCAL_MAIL_DIR: nonEmpty.optional(),
  /** New self-serve organizations wait for `pnpm org:approve` (default) or are active at once. */
  SIGNUP_REQUIRES_APPROVAL: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** Who is emailed about new sign-ups. Unset: run `pnpm org:pending` to see them. */
  OPERATOR_EMAIL: z.email().optional(),
  /** The environment's release parameter (T-100); set in deployed environments, unset locally. */
  RELEASE_PARAMETER: unsetIfBlank(z.string().regex(/^\/pactlab\/[a-z]+\/release$/).optional()),
  /** Local-only encrypted store for provider credentials (directory and 32-byte base64 key). */
  LOCAL_SECRETS_DIR: nonEmpty.optional(),
  LOCAL_SECRETS_KEY: z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, 'must be 32 bytes, base64-encoded')
    .optional(),
  /** Pactlab's read-only GitHub App (optional as a group). The key file is PKCS#8 PEM. */
  GITHUB_APP_ID: z.string().regex(/^\d+$/, 'numeric app id').optional(),
  GITHUB_APP_SLUG: z.string().regex(/^[a-z0-9-]+$/, 'app slug from its public URL').optional(),
  GITHUB_APP_PRIVATE_KEY_PATH: nonEmpty.optional(),
  /**
   * Pactlab's DocuSign app registration (T-107; optional as a group). Customers connect
   * their own DocuSign accounts to it; Pactlab sends nothing from an account of its own.
   */
  DOCUSIGN_INTEGRATION_KEY: unsetIfBlank(nonEmpty.optional()),
  DOCUSIGN_CLIENT_SECRET: unsetIfBlank(nonEmpty.optional()),
  DOCUSIGN_AUTH_HOST: unsetIfBlank(z.enum(['account-d.docusign.com', 'account.docusign.com']).optional()),
  /**
   * Where connection credentials live when deployed (T-007, T-147): AWS Secrets Manager, under the
   * environment's prefix, encrypted with its data key. Unset: the local encrypted store, or none.
   */
  CREDENTIAL_STORE: unsetIfBlank(z.enum(['secretsmanager']).optional()),
  CREDENTIAL_STORE_PREFIX: unsetIfBlank(z.string().regex(/^pactlab\/[a-z]+\/credentials$/).optional()),
  CREDENTIAL_STORE_KMS_KEY_ID: unsetIfBlank(nonEmpty.optional()),
  /**
   * Pactlab's OAuth clients for document sources (T-147): organizations sign in to their own Google Drive
   * or OneDrive / SharePoint with them. Each pair optional (`unset` is off); the runbook registers them.
   */
  GOOGLE_OAUTH_CLIENT_ID: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  GOOGLE_OAUTH_CLIENT_SECRET: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  MICROSOFT_OAUTH_CLIENT_ID: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  MICROSOFT_OAUTH_CLIENT_SECRET: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  /**
   * Pactlab's NetSuite integration record (T-200k, ADR 0078 §2): the seller signs in to its own NetSuite
   * account with it. Both or neither (`unset` is off); docs/runbooks/verified-sources.md registers it.
   */
  NETSUITE_CLIENT_ID: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  NETSUITE_CLIENT_SECRET: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  /**
   * Pactlab's HubSpot app and Salesforce connected app (T-200l, ADR 0078 §2): the seller signs in to its own
   * CRM with them. Each pair both or neither (`unset` is off); docs/runbooks/verified-sources.md registers them.
   * `SALESFORCE_LOGIN` picks the login host: `production` (login.salesforce.com, the default) or `sandbox`
   * (test.salesforce.com).
   */
  HUBSPOT_CLIENT_ID: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  HUBSPOT_CLIENT_SECRET: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  SALESFORCE_CLIENT_ID: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  SALESFORCE_CLIENT_SECRET: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  SALESFORCE_LOGIN: z.preprocess(unsetValue, z.enum(['production', 'sandbox']).optional()),
  /**
   * Pactlab's Xero app (T-200j, ADR 0078 §2): sellers sign in to their own Xero organisation with it and grant
   * read-only access to one organisation. Both or neither (`unset` is off); the runbook registers it.
   */
  XERO_CLIENT_ID: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  XERO_CLIENT_SECRET: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  /** Google's file picker (Google Drive sources choose files with it): a browser API key and the Cloud project number. */
  GOOGLE_PICKER_API_KEY: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  GOOGLE_PROJECT_NUMBER: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  /** RentCast API key for US property data on teaser pages (batch 2). Unset: the fixture outside production, no lookup in production. */
  RENTCAST_API_KEY: unsetIfBlank(nonEmpty.optional()),
  /** Google Maps Platform key (Street View Static + Places) for property photos (T-188, pay-as-you-go). Distinct from the Gemini GOOGLE_API_KEY. Unset: the fixture outside production, no photos in production. */
  GOOGLE_MAPS_API_KEY: unsetIfBlank(nonEmpty.optional()),
  /**
   * Verified sources (T-200b, T-200i, ADR 0078): Pactlab's Intuit app for live QuickBooks consent. Both or
   * neither (`unset` is off); set with scripts/verified-source-key.sh. Unset: only synthetic companies connect.
   */
  QUICKBOOKS_CLIENT_ID: optionalSecret,
  QUICKBOOKS_CLIENT_SECRET: optionalSecret,
  /** Which Intuit environment the app's keys belong to. */
  QUICKBOOKS_ENVIRONMENT: z.preprocess(unsetValue, z.enum(['sandbox', 'production']).default('sandbox')),
  /** The QuickBooks API minor version every request names; digits only. */
  QUICKBOOKS_MINOR_VERSION: unsetIfBlank(z.string().regex(/^\d{1,4}$/, 'digits').default('75')),
  /**
   * Live Buildium (T-201b, ADR 0078 addendum): `on` lets a seller connect its own Buildium account with a read-only
   * API key, kept in the credential store. Off by default; synthetic Buildium accounts connect either way.
   */
  BUILDIUM_LIVE: z.preprocess(unsetValue, z.enum(['on', 'off']).default('off')).transform((value) => value === 'on'),
  /** Stripe (T-087): a test (sk_test_) or live key and the webhook signing secret. Unset: the fixture outside production. */
  STRIPE_SECRET_KEY: unsetIfBlank(nonEmpty.optional()),
  STRIPE_WEBHOOK_SECRET: unsetIfBlank(nonEmpty.optional()),
  /** Gate pact creation on payment. Off until go-live (docs/runbooks/billing.md). */
  BILLING_ENFORCEMENT: z.enum(['on', 'off']).default('off').transform((value) => value === 'on'),
  /** Stripe Tax on Checkout; decided with a CPA before go-live. */
  STRIPE_AUTOMATIC_TAX: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  /** The Connect HMAC key that signs DocuSign's envelope events to this deployment. */
  DOCUSIGN_CONNECT_HMAC_KEY: unsetIfBlank(nonEmpty.optional()),
  /**
   * Signing (T-136, ADR 0036): the adapters this deployment may send new envelopes with, the first
   * being its default — `fixture` (test signing, never in production) and/or `boldsign` (Pactlab
   * signing). Unset: `fixture` outside production, none in production. An organization's own
   * DocuSign is offered on top whenever the DOCUSIGN_* registration is configured.
   */
  SIGNING_PROVIDER: unsetIfBlank(
    z
      .string()
      .regex(/^\s*(fixture|boldsign)(\s*,\s*(fixture|boldsign))*\s*$/, 'comma-separated: fixture, boldsign')
      .transform((value) => [...new Set(value.split(',').map((entry) => entry.trim() as 'fixture' | 'boldsign'))])
      .optional(),
  ),
  /** Pactlab's BoldSign API key (BoldSign: Settings > API Keys), from Secrets Manager. Unset or `unset`: BoldSign off. */
  BOLDSIGN_API_KEY: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  /** BoldSign's API origin for the account's region. */
  BOLDSIGN_API_BASE_URL: unsetIfBlank(z.url({ protocol: /^https$/ }).default('https://api.boldsign.com')),
  /** The signing secret of the webhook registered for this deployment's public endpoint. Unset: polling carries status. */
  BOLDSIGN_WEBHOOK_SECRET: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  /**
   * Until the production go, envelopes go only to these test recipients: addresses or `@domain`s,
   * comma-separated. Required whenever BoldSign is on and BOLDSIGN_PRODUCTION_SENDING is not `true`.
   */
  SIGNING_TEST_RECIPIENTS: z.preprocess(
    (value) => (value === '' || value === 'unset' ? undefined : value),
    z
      .string()
      .regex(/^\s*(@?[^\s,@]+(@[^\s,@]+)?)(\s*,\s*@?[^\s,@]+(@[^\s,@]+)?)*\s*$/, 'comma-separated addresses or @domains')
      .transform((value) => value.split(',').map((entry) => entry.trim().toLowerCase()).filter(Boolean))
      .optional(),
  ),
  /** The production go (a later, separate decision): BoldSign may send to any counterparty. */
  BOLDSIGN_PRODUCTION_SENDING: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  /**
   * Self-hosted Jira servers this deployment may reach, comma-separated host
   * names (e.g. `issues.apache.org`). Atlassian Cloud sites are always allowed;
   * a self-hosted host is reachable only when listed here (T-082).
   */
  JIRA_SELF_HOSTED_HOSTS: unsetIfBlank(
    z
      .string()
      .regex(/^\s*[a-z0-9.-]+(\s*,\s*[a-z0-9.-]+)*\s*,?\s*$/i, 'comma-separated host names')
      .optional(),
  ),
  /** Allow synthetic GitHub/Jira test connections. Default: on for local, test, dev and qa; off for stage and production. */
  ALLOW_FIXTURE_CONNECTIONS: unsetIfBlank(z.enum(['true', 'false']).optional()),
  /** Offer unreleased packs when starting a pact. Default: on for local, test, dev and qa; off for stage and production. */
  PACK_PREVIEW: unsetIfBlank(z.enum(['true', 'false']).optional()),
  /** Published macro forecasts for Foresight (T-094 B10): `imf` reads the IMF DataMapper API (public, no key); `fixture` uses invented series (tests, offline). */
  MACRO_FORECAST_SOURCE: unsetIfBlank(z.enum(['imf', 'fixture']).default('imf')),
  /** How often live checks it can reach the IMF (T-137 follow-up): hours, 1 to 48. */
  SOURCE_CHECK_INTERVAL_HOURS: unsetIfBlank(z.coerce.number().int().min(1).max(48).default(6)),
  /** Model provider for document AI: `none` keeps AI off; `bedrock` calls Claude on Amazon Bedrock. */
  /** `fixture` (T-113): scripted responses, never a model. Local and test runs only; every request is logged to AI_FIXTURE_LOG. */
  AI_PROVIDER: unsetIfBlank(z.enum(['none', 'bedrock', 'anthropic', 'fixture']).default('none')),
  /** Where the fixture provider appends one JSON line per request (alias, prompt id, synthetic: true). */
  AI_FIXTURE_LOG: unsetIfBlank(nonEmpty.optional()),
  /** Bedrock Region; credentials come from the AWS SDK default chain (e.g. AWS_PROFILE after `aws sso login`). */
  AWS_REGION: unsetIfBlank(z.string().regex(/^[a-z]{2}(-gov)?-[a-z]+-\d$/, 'an AWS Region such as us-east-1').optional()),
  /** Optional model or inference-profile overrides per alias (e.g. `eu.anthropic.claude-sonnet-5-5`). */
  BEDROCK_MODEL_BALANCED: unsetIfBlank(nonEmpty.optional()),
  BEDROCK_MODEL_DEEP_REVIEW: unsetIfBlank(nonEmpty.optional()),
  BEDROCK_MODEL_FAST: unsetIfBlank(nonEmpty.optional()),
  /** Optional fallback Claude inference profile per alias, tried once after a transient failure, only for prompts evaluated on it (T-096). */
  BEDROCK_FALLBACK_BALANCED: unsetIfBlank(claudeModelId.optional()),
  BEDROCK_FALLBACK_DEEP_REVIEW: unsetIfBlank(claudeModelId.optional()),
  BEDROCK_FALLBACK_FAST: unsetIfBlank(claudeModelId.optional()),
  /**
   * Other clouds (T-131, ADR 0034): the OpenAI and Google API keys, injected from Secrets Manager.
   * Unset, or the placeholder `unset` the stack creates, means that provider is not connected.
   */
  /**
   * Claude through the direct Anthropic API (T-132): the deployment's default lane with
   * AI_PROVIDER=anthropic (while Bedrock is blocked), or an extra lane beside Bedrock. `unset` = off.
   */
  ANTHROPIC_API_KEY: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  /** Optional Anthropic model per alias with AI_PROVIDER=anthropic (e.g. `claude-sonnet-4-6`); defaults to the current Claude models. */
  ANTHROPIC_MODEL_BALANCED: unsetIfBlank(nonEmpty.optional()),
  ANTHROPIC_MODEL_DEEP_REVIEW: unsetIfBlank(nonEmpty.optional()),
  ANTHROPIC_MODEL_FAST: unsetIfBlank(nonEmpty.optional()),
  /**
   * Best-of-breed routing (T-132): a model per job type, `provider:modelId` (e.g. `anthropic:claude-opus-5-5`),
   * ahead of the registry's default chain. The console's routes come first; unset keeps the registry.
   */
  MODEL_JOB_DEEP_REVIEW: unsetIfBlank(jobOverride.optional()),
  MODEL_JOB_CONTRACT_SCRUB: unsetIfBlank(jobOverride.optional()),
  MODEL_JOB_EXTRACTION: unsetIfBlank(jobOverride.optional()),
  MODEL_JOB_CLASSIFICATION: unsetIfBlank(jobOverride.optional()),
  MODEL_JOB_DOCUMENT_QA: unsetIfBlank(jobOverride.optional()),
  MODEL_JOB_VISION: unsetIfBlank(jobOverride.optional()),
  /** Per-pact AI spend (USD) above which jobs take their economy lanes first (T-132). Unset: no ceiling. */
  AI_DEAL_COST_CEILING_USD: unsetIfBlank(z.coerce.number().positive().max(100_000).optional()),
  OPENAI_API_KEY: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  GOOGLE_API_KEY: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  ...deployedStorageFields,
  /** `ses`: sign-in and invitation email through Amazon SES (task-role credentials). Unset: the local mail folder. */
  EMAIL_PROVIDER: unsetIfBlank(z.enum(['ses']).optional()),
  /** Sender for SES, e.g. `Pactlab <no-reply@pactlab.ai>`; must be a verified identity. */
  EMAIL_FROM: unsetIfBlank(nonEmpty.optional()),
  /** SES configuration set every send names, so its bounce/complaint events reach this environment (T-109). */
  EMAIL_CONFIGURATION_SET: unsetIfBlank(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional()),
  /** The SNS topic those events arrive on; notifications from any other topic are refused. */
  /** Hosting cost (admin console): the read-only Cost Explorer role in the payer account (live only). Unset: real spend is not read. */
  COST_EXPLORER_ROLE_ARN: unsetIfBlank(z.string().regex(/^arn:aws[a-z-]*:iam::\d{12}:role\/[A-Za-z0-9+=,.@_/-]{1,128}$/).optional()),
  EMAIL_EVENTS_TOPIC_ARN: unsetIfBlank(z.string().regex(/^arn:aws[a-z-]*:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,256}$/).optional()),
})
  .superRefine(allOrNone(['AUTH0_DOMAIN', 'AUTH0_AUDIENCE']))
  .superRefine(allOrNone(['LOCAL_SECRETS_DIR', 'LOCAL_SECRETS_KEY']))
  .superRefine(allOrNone(['GITHUB_APP_ID', 'GITHUB_APP_SLUG', 'GITHUB_APP_PRIVATE_KEY_PATH']))
  .superRefine(allOrNone(['DOCUSIGN_INTEGRATION_KEY', 'DOCUSIGN_CLIENT_SECRET', 'DOCUSIGN_AUTH_HOST', 'DOCUSIGN_CONNECT_HMAC_KEY']))
  .superRefine(allOrNone(['EMAIL_CONFIGURATION_SET', 'EMAIL_EVENTS_TOPIC_ARN']))
  .superRefine(allOrNone(['CREDENTIAL_STORE', 'CREDENTIAL_STORE_PREFIX', 'CREDENTIAL_STORE_KMS_KEY_ID']))
  .superRefine(allOrNone(['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET']))
  .superRefine(allOrNone(['MICROSOFT_OAUTH_CLIENT_ID', 'MICROSOFT_OAUTH_CLIENT_SECRET']))
  .superRefine(allOrNone(['XERO_CLIENT_ID', 'XERO_CLIENT_SECRET']))
  .superRefine(allOrNone(['GOOGLE_PICKER_API_KEY', 'GOOGLE_PROJECT_NUMBER']))
  .superRefine(allOrNone(['QUICKBOOKS_CLIENT_ID', 'QUICKBOOKS_CLIENT_SECRET']))
  .superRefine(allOrNone(['NETSUITE_CLIENT_ID', 'NETSUITE_CLIENT_SECRET']))
  .superRefine(allOrNone(['HUBSPOT_CLIENT_ID', 'HUBSPOT_CLIENT_SECRET']))
  .superRefine(allOrNone(['SALESFORCE_CLIENT_ID', 'SALESFORCE_CLIENT_SECRET']))
  .superRefine((value, context) => {
    if (value.AI_PROVIDER === 'fixture' && value.APP_ENV !== 'local' && value.APP_ENV !== 'test') {
      context.addIssue({ code: 'custom', path: ['AI_PROVIDER'], message: 'fixture is for local and test runs only' });
    }
    if (value.AI_PROVIDER === 'bedrock' && !value.AWS_REGION) {
      context.addIssue({ code: 'custom', path: ['AWS_REGION'], message: 'required when AI_PROVIDER is bedrock' });
    }
    if (value.SIGNING_PROVIDER?.includes('fixture') && value.APP_ENV === 'production') {
      context.addIssue({ code: 'custom', path: ['SIGNING_PROVIDER'], message: 'fixture signing is never used in production' });
    }
    if (value.SIGNING_PROVIDER?.includes('boldsign') && value.BOLDSIGN_API_KEY && !value.BOLDSIGN_PRODUCTION_SENDING && !value.SIGNING_TEST_RECIPIENTS?.length) {
      context.addIssue({ code: 'custom', path: ['SIGNING_TEST_RECIPIENTS'], message: 'required until BOLDSIGN_PRODUCTION_SENDING is true: envelopes go to test recipients only' });
    }
    if (value.EMAIL_PROVIDER === 'ses') {
      for (const key of ['EMAIL_FROM', 'AWS_REGION'] as const) {
        if (!value[key]) context.addIssue({ code: 'custom', path: [key], message: 'required when EMAIL_PROVIDER is ses' });
      }
    }
  })
  .superRefine(deployedStorageRules);
export type ApiEnv = z.infer<typeof apiEnvSchema>;

export const workerEnvSchema = baseEnvSchema.extend({
  DATABASE_URL: postgresUrl,
  REDIS_URL: redisUrl,
  /** Local-only directory of uploaded originals, shared with the API (background imports read it). */
  DOCUMENT_STORE_DIR: nonEmpty.optional(),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  /** The signing sweep (T-144) polls BoldSign with the API's key. Unset: the sweep skips BoldSign envelopes. */
  BOLDSIGN_API_KEY: unsetIfBlank(z.string().min(1).optional()).transform((value) => (value === 'unset' ? undefined : value)),
  BOLDSIGN_API_BASE_URL: unsetIfBlank(z.url({ protocol: /^https$/ }).default('https://api.boldsign.com')),
  AWS_REGION: unsetIfBlank(z.string().regex(/^[a-z]{2}(-gov)?-[a-z]+-\d$/, 'an AWS Region such as us-east-1').optional()),
  ...deployedStorageFields,
}).superRefine(deployedStorageRules);
export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export const scannerEnvSchema = baseEnvSchema.extend({
  REDIS_URL: redisUrl,
});
export type ScannerEnv = z.infer<typeof scannerEnvSchema>;

/**
 * Message channels and web push for the API (T-180, T-181, T-146; ADR 0064, ADR 0065). Every channel is
 * off unless configured, and never half-configured: a partly set group fails startup, naming the missing
 * variables (never their values). Deployed, the values come from Secrets Manager.
 */
export const messagingEnvSchema = z
  .object({
    APP_ENV: z.enum(appEnvironments).default('local'),
    TELEGRAM_BOT_TOKEN: optionalSecret,
    TELEGRAM_BOT_USERNAME: optionalSecret,
    TELEGRAM_WEBHOOK_SECRET: optionalSecret,
    /** WhatsApp is deferred (Kumar, 2026-11-27): it stays `false`. */
    WHATSAPP_ENABLED: z.preprocess(unsetValue, z.enum(['true', 'false']).default('false')),
    WHATSAPP_ACCESS_TOKEN: optionalSecret,
    WHATSAPP_PHONE_NUMBER_ID: optionalSecret,
    WHATSAPP_APP_SECRET: optionalSecret,
    WHATSAPP_VERIFY_TOKEN: optionalSecret,
    WHATSAPP_API_VERSION: z.preprocess(unsetValue, z.string().regex(/^v\d+\.\d+$/).default('v27.0')),
    /** Slack (T-181): Pactlab's Slack app. All three or none. */
    SLACK_CLIENT_ID: optionalSecret,
    SLACK_CLIENT_SECRET: optionalSecret,
    SLACK_SIGNING_SECRET: optionalSecret,
    /** Microsoft Teams (T-181): the Azure bot's app ID and secret; the token tenant (`botframework.com` for multi-tenant). */
    TEAMS_BOT_APP_ID: optionalSecret,
    TEAMS_BOT_APP_PASSWORD: optionalSecret,
    TEAMS_BOT_TOKEN_TENANT: optionalSecret,
    /** Web push (T-146): the VAPID key pair, base64url (`scripts/vapid-key.sh`), and the contact the push services see. All three or none. */
    VAPID_PUBLIC_KEY: z.preprocess(unsetValue, z.string().regex(/^[A-Za-z0-9_-]{86,88}$/, 'a base64url P-256 public key (scripts/vapid-key.sh)').optional()),
    VAPID_PRIVATE_KEY: z.preprocess(unsetValue, z.string().regex(/^[A-Za-z0-9_-]{42,44}$/, 'a base64url P-256 private key (scripts/vapid-key.sh)').optional()),
    VAPID_SUBJECT: z.preprocess(unsetValue, z.string().regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/, 'mailto: or https: contact').optional()),
    /** Outside production only: `fixture` runs every channel and web push without a provider (local runs, e2e). */
    CONTACT_CHANNELS: z.preprocess(unsetValue, z.enum(['fixture']).optional()),
  })
  .superRefine(allOrNone(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'TELEGRAM_WEBHOOK_SECRET']))
  .superRefine(allOrNone(['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET']))
  .superRefine(allOrNone(['TEAMS_BOT_APP_ID', 'TEAMS_BOT_APP_PASSWORD']))
  .superRefine(allOrNone(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']))
  .superRefine((value, context) => {
    if (value.CONTACT_CHANNELS === 'fixture' && value.APP_ENV === 'production') context.addIssue({ code: 'custom', path: ['CONTACT_CHANNELS'], message: 'fixture channels are refused in production' });
    if (value.WHATSAPP_ENABLED === 'true') {
      for (const key of ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'] as const) {
        if (!value[key]) context.addIssue({ code: 'custom', path: [key], message: 'required when WHATSAPP_ENABLED is true' });
      }
    }
  });
export type MessagingEnv = z.infer<typeof messagingEnvSchema>;

/** Public web settings only. Never put server secrets in this schema. */
export const webPublicEnvSchema = z.object({
  NEXT_PUBLIC_APP_ENV: z.enum(appEnvironments),
  NEXT_PUBLIC_API_ORIGIN: z.url(),
});
export type WebPublicEnv = z.infer<typeof webPublicEnvSchema>;

/**
 * Web server-only settings. Auth0 (Regular Web Application) is optional as a
 * group; without it only email-code sign-in is offered. Never exposed to the browser.
 */
export const webServerEnvSchema = z
  .object({
    AUTH0_DOMAIN: auth0Domain,
    AUTH0_CLIENT_ID: auth0Value,
    AUTH0_CLIENT_SECRET: auth0Value,
    // Session-cookie encryption key; 32 bytes hex-encoded (`openssl rand -hex 32`).
    AUTH0_SECRET: z.preprocess(unsetValue, nonEmpty.min(64, 'must be at least 32 bytes, hex-encoded').optional()),
    APP_BASE_URL: z.url(),
    AUTH0_AUDIENCE: auth0Value,
  })
  .superRefine(
    allOrNone(['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET', 'AUTH0_SECRET', 'AUTH0_AUDIENCE']),
  );
export type WebServerEnv = z.infer<typeof webServerEnvSchema>;

export class ConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    // Only variable names and messages — never values, which may be secrets.
    super(`Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/**
 * Validate configuration at startup and fail closed. Unknown variables are
 * ignored; missing or malformed required ones throw before the app serves traffic.
 */
export function loadConfig<TSchema extends z.ZodType>(
  schema: TSchema,
  source: Record<string, string | undefined> = process.env,
): z.infer<TSchema> {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  return result.data;
}
