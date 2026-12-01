import { describe, expect, it } from 'vitest';
import { ConfigError, apiEnvSchema, loadConfig, messagingEnvSchema, webServerEnvSchema, workerEnvSchema } from './env';

const validApi = {
  APP_ENV: 'test',
  APP_WEB_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://pactlab_api:example@localhost:5432/pactlab',
  AUTH0_DOMAIN: 'example.invalid',
  AUTH_TOKEN_SECRET: 'x'.repeat(32),
  AUTH0_AUDIENCE: 'https://api.pactlab.test',
};

describe('loadConfig', () => {
  it('parses a valid API environment and applies defaults', () => {
    const config = loadConfig(apiEnvSchema, validApi);
    expect(config.API_PORT).toBe(4000);
    expect(config.LOG_LEVEL).toBe('info');
  });

  it('fails closed when a required value is missing', () => {
    const { AUTH0_DOMAIN: _omitted, ...missing } = validApi;
    expect(() => loadConfig(apiEnvSchema, missing)).toThrow(ConfigError);
  });

  it('allows a deployment without Auth0, but never a half-configured one', () => {
    const { AUTH0_DOMAIN: _d, AUTH0_AUDIENCE: _a, ...withoutAuth0 } = validApi;
    expect(loadConfig(apiEnvSchema, withoutAuth0).AUTH0_DOMAIN).toBeUndefined();
    const { AUTH0_AUDIENCE: _omitted, ...partial } = validApi;
    expect(() => loadConfig(apiEnvSchema, partial)).toThrow(/AUTH0_AUDIENCE/);
  });

  it('treats a deployed `unset` placeholder as not set, so a half-finished Auth0 setup stops the API by name (T-104)', () => {
    const { AUTH0_DOMAIN: _d, AUTH0_AUDIENCE: _a, ...withoutAuth0 } = validApi;
    expect(loadConfig(apiEnvSchema, { ...withoutAuth0, AUTH0_DOMAIN: 'unset', AUTH0_AUDIENCE: '' }).AUTH0_DOMAIN).toBeUndefined();
    expect(() => loadConfig(apiEnvSchema, { ...validApi, AUTH0_AUDIENCE: 'unset' })).toThrow(/AUTH0_AUDIENCE: required together with AUTH0_DOMAIN/);
  });

  it('takes NetSuite\'s integration record as a pair, `unset` counting as not set (T-200k)', () => {
    expect(loadConfig(apiEnvSchema, { ...validApi, NETSUITE_CLIENT_ID: 'unset', NETSUITE_CLIENT_SECRET: 'unset' }).NETSUITE_CLIENT_ID).toBeUndefined();
    // Live Buildium (T-201b): off unless switched on per environment.
    expect(loadConfig(apiEnvSchema, validApi).BUILDIUM_LIVE).toBe(false);
    expect(loadConfig(apiEnvSchema, { ...validApi, BUILDIUM_LIVE: 'on' }).BUILDIUM_LIVE).toBe(true);
    expect(loadConfig(apiEnvSchema, { ...validApi, BUILDIUM_LIVE: 'unset' }).BUILDIUM_LIVE).toBe(false);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, BUILDIUM_LIVE: 'yes' })).toThrow(/BUILDIUM_LIVE/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, NETSUITE_CLIENT_ID: 'id' })).toThrow(/NETSUITE_CLIENT_SECRET/);
    expect(loadConfig(apiEnvSchema, { ...validApi, NETSUITE_CLIENT_ID: 'id', NETSUITE_CLIENT_SECRET: 's' }).NETSUITE_CLIENT_SECRET).toBe('s');
  });

  it('takes the HubSpot and Salesforce apps as pairs, and the Salesforce login host by name (T-200l)', () => {
    expect(loadConfig(apiEnvSchema, { ...validApi, HUBSPOT_CLIENT_ID: 'unset', HUBSPOT_CLIENT_SECRET: 'unset' }).HUBSPOT_CLIENT_ID).toBeUndefined();
    expect(() => loadConfig(apiEnvSchema, { ...validApi, HUBSPOT_CLIENT_ID: 'id' })).toThrow(/HUBSPOT_CLIENT_SECRET/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, SALESFORCE_CLIENT_SECRET: 's' })).toThrow(/SALESFORCE_CLIENT_ID/);
    const config = loadConfig(apiEnvSchema, { ...validApi, SALESFORCE_CLIENT_ID: 'id', SALESFORCE_CLIENT_SECRET: 's', SALESFORCE_LOGIN: 'sandbox' });
    expect(config.SALESFORCE_LOGIN).toBe('sandbox');
    expect(loadConfig(apiEnvSchema, validApi).SALESFORCE_LOGIN).toBeUndefined();
    expect(() => loadConfig(apiEnvSchema, { ...validApi, SALESFORCE_LOGIN: 'test.salesforce.com' })).toThrow(/SALESFORCE_LOGIN/);
  });

  it("takes Pactlab's Xero app both or neither, `unset` as off (T-200j)", () => {
    expect(loadConfig(apiEnvSchema, validApi).XERO_CLIENT_ID).toBeUndefined();
    expect(loadConfig(apiEnvSchema, { ...validApi, XERO_CLIENT_ID: 'unset', XERO_CLIENT_SECRET: 'unset' }).XERO_CLIENT_SECRET).toBeUndefined();
    expect(() => loadConfig(apiEnvSchema, { ...validApi, XERO_CLIENT_ID: 'xero-app' })).toThrow(/XERO_CLIENT_SECRET: required together with XERO_CLIENT_ID/);
    expect(loadConfig(apiEnvSchema, { ...validApi, XERO_CLIENT_ID: 'xero-app', XERO_CLIENT_SECRET: 's' }).XERO_CLIENT_ID).toBe('xero-app');
  });

  it('refuses an Auth0 domain with a scheme or a path (T-104)', () => {
    for (const domain of ['https://pactlab.us.auth0.com', 'pactlab.us.auth0.com/', 'localhost']) {
      expect(() => loadConfig(apiEnvSchema, { ...validApi, AUTH0_DOMAIN: domain })).toThrow(/AUTH0_DOMAIN/);
    }
    expect(loadConfig(apiEnvSchema, { ...validApi, AUTH0_DOMAIN: 'pactlab.us.auth0.com' }).AUTH0_DOMAIN).toBe('pactlab.us.auth0.com');
  });

  it('reads the Intuit app for live QuickBooks consent: both or neither, `unset` off, sandbox by default (T-200i)', () => {
    expect(loadConfig(apiEnvSchema, validApi)).toMatchObject({ QUICKBOOKS_ENVIRONMENT: 'sandbox', QUICKBOOKS_MINOR_VERSION: '75' });
    expect(loadConfig(apiEnvSchema, { ...validApi, QUICKBOOKS_CLIENT_ID: 'unset', QUICKBOOKS_CLIENT_SECRET: 'unset', QUICKBOOKS_ENVIRONMENT: 'unset' })).toMatchObject({ QUICKBOOKS_CLIENT_ID: undefined, QUICKBOOKS_ENVIRONMENT: 'sandbox' });
    expect(() => loadConfig(apiEnvSchema, { ...validApi, QUICKBOOKS_CLIENT_ID: 'id', QUICKBOOKS_CLIENT_SECRET: 'unset' })).toThrow(/QUICKBOOKS_CLIENT_SECRET/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, QUICKBOOKS_ENVIRONMENT: 'live' })).toThrow(/QUICKBOOKS_ENVIRONMENT/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, QUICKBOOKS_MINOR_VERSION: '75a' })).toThrow(/QUICKBOOKS_MINOR_VERSION/);
    expect(loadConfig(apiEnvSchema, { ...validApi, QUICKBOOKS_CLIENT_ID: 'id', QUICKBOOKS_CLIENT_SECRET: 'secret', QUICKBOOKS_ENVIRONMENT: 'production' })).toMatchObject({ QUICKBOOKS_CLIENT_ID: 'id', QUICKBOOKS_ENVIRONMENT: 'production' });
  });

  it('requires sign-up approval unless explicitly turned off', () => {
    expect(loadConfig(apiEnvSchema, validApi).SIGNUP_REQUIRES_APPROVAL).toBe(true);
    expect(loadConfig(apiEnvSchema, { ...validApi, SIGNUP_REQUIRES_APPROVAL: 'false' }).SIGNUP_REQUIRES_APPROVAL).toBe(false);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, SIGNUP_REQUIRES_APPROVAL: 'yes' })).toThrow(/SIGNUP_REQUIRES_APPROVAL/);
  });

  it('keeps AI off by default and needs a Region to switch on Bedrock', () => {
    expect(loadConfig(apiEnvSchema, validApi).AI_PROVIDER).toBe('none');
    expect(loadConfig(apiEnvSchema, { ...validApi, AI_PROVIDER: '', AWS_REGION: '' }).AI_PROVIDER).toBe('none');
    expect(() => loadConfig(apiEnvSchema, { ...validApi, AI_PROVIDER: 'bedrock' })).toThrow(/AWS_REGION/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, AI_PROVIDER: 'bedrock', AWS_REGION: 'virginia' })).toThrow(/AWS_REGION/);
    expect(loadConfig(apiEnvSchema, { ...validApi, AI_PROVIDER: 'bedrock', AWS_REGION: 'us-east-1' })).toMatchObject({ AI_PROVIDER: 'bedrock', AWS_REGION: 'us-east-1' });
    expect(() => loadConfig(apiEnvSchema, { ...validApi, AI_PROVIDER: 'openai' })).toThrow(/AI_PROVIDER/);
  });

  it('reads the signing adapters, BoldSign and its test recipients, and keeps the fixture out of production (T-136)', () => {
    const base = loadConfig(apiEnvSchema, validApi);
    expect(base.SIGNING_PROVIDER).toBeUndefined();
    expect(base.BOLDSIGN_API_BASE_URL).toBe('https://api.boldsign.com');
    expect(base.BOLDSIGN_PRODUCTION_SENDING).toBe(false);
    const on = loadConfig(apiEnvSchema, { ...validApi, SIGNING_PROVIDER: 'boldsign, fixture', BOLDSIGN_API_KEY: 'bs-key', SIGNING_TEST_RECIPIENTS: 'kumar@example.test, @pactlab.test' });
    expect(on).toMatchObject({ SIGNING_PROVIDER: ['boldsign', 'fixture'], BOLDSIGN_API_KEY: 'bs-key', SIGNING_TEST_RECIPIENTS: ['kumar@example.test', '@pactlab.test'] });
    // The stack's placeholder means "not set yet".
    expect(loadConfig(apiEnvSchema, { ...validApi, SIGNING_PROVIDER: 'boldsign', BOLDSIGN_API_KEY: 'unset', BOLDSIGN_WEBHOOK_SECRET: 'unset', SIGNING_TEST_RECIPIENTS: 'unset' })).toMatchObject({ BOLDSIGN_API_KEY: undefined, BOLDSIGN_WEBHOOK_SECRET: undefined, SIGNING_TEST_RECIPIENTS: undefined });
    expect(() => loadConfig(apiEnvSchema, { ...validApi, SIGNING_PROVIDER: 'boldsign', BOLDSIGN_API_KEY: 'bs-key' })).toThrow(/SIGNING_TEST_RECIPIENTS/);
    expect(loadConfig(apiEnvSchema, { ...validApi, SIGNING_PROVIDER: 'boldsign', BOLDSIGN_API_KEY: 'bs-key', BOLDSIGN_PRODUCTION_SENDING: 'true' }).SIGNING_TEST_RECIPIENTS).toBeUndefined();
    expect(() => loadConfig(apiEnvSchema, { ...validApi, APP_ENV: 'production', SIGNING_PROVIDER: 'fixture' })).toThrow(/SIGNING_PROVIDER/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, SIGNING_PROVIDER: 'docusign' })).toThrow(/SIGNING_PROVIDER/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, BOLDSIGN_API_BASE_URL: 'http://api.boldsign.com' })).toThrow(/BOLDSIGN_API_BASE_URL/);
  });

  it('needs the bucket, key and Region for the S3 store, and a sender for SES', () => {
    const s3 = { ...validApi, APP_ENV: 'dev', DOCUMENT_STORE: 's3', DOCUMENT_BUCKET: 'evidence', DOCUMENT_KMS_KEY_ID: 'key', AWS_REGION: 'us-east-1' };
    expect(loadConfig(apiEnvSchema, s3)).toMatchObject({ DOCUMENT_STORE: 's3', DOCUMENT_BUCKET: 'evidence' });
    expect(() => loadConfig(apiEnvSchema, { ...s3, DOCUMENT_BUCKET: '' })).toThrow(/DOCUMENT_BUCKET/);
    expect(() => loadConfig(apiEnvSchema, { ...s3, DOCUMENT_KMS_KEY_ID: undefined })).toThrow(/DOCUMENT_KMS_KEY_ID/);
    expect(() => loadConfig(workerEnvSchema, { APP_ENV: 'dev', DATABASE_URL: validApi.DATABASE_URL, REDIS_URL: 'redis://localhost:6379', DOCUMENT_STORE: 's3', DOCUMENT_BUCKET: 'evidence', DOCUMENT_KMS_KEY_ID: 'key' })).toThrow(/AWS_REGION/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, EMAIL_PROVIDER: 'ses', AWS_REGION: 'us-east-1' })).toThrow(/EMAIL_FROM/);
    expect(loadConfig(apiEnvSchema, { ...validApi, EMAIL_PROVIDER: 'ses', EMAIL_FROM: 'no-reply@pactlab.ai', AWS_REGION: 'us-east-1' }).EMAIL_PROVIDER).toBe('ses');
    // SES delivery events (T-109): the configuration set and its topic come together, or not at all.
    const events = { EMAIL_CONFIGURATION_SET: 'pactlab-dev-mail', EMAIL_EVENTS_TOPIC_ARN: 'arn:aws:sns:us-east-2:123456789012:pactlab-dev-MailEvents1A2B3C' };
    expect(loadConfig(apiEnvSchema, { ...validApi, ...events }).EMAIL_CONFIGURATION_SET).toBe('pactlab-dev-mail');
    expect(() => loadConfig(apiEnvSchema, { ...validApi, EMAIL_CONFIGURATION_SET: 'pactlab-dev-mail' })).toThrow(/EMAIL_EVENTS_TOPIC_ARN/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, ...events, EMAIL_EVENTS_TOPIC_ARN: 'https://evil.example' })).toThrow(/EMAIL_EVENTS_TOPIC_ARN/);
  });

  it('runs live on the managed scanner only, and keeps the signature and fixture scanners where they belong (T-103)', () => {
    for (const APP_ENV of ['local', 'test', 'dev', 'qa', 'stage']) expect(loadConfig(apiEnvSchema, { ...validApi, APP_ENV, MALWARE_SCANNER: 'signature' }).MALWARE_SCANNER).toBe('signature');
    const s3 = { DOCUMENT_STORE: 's3', DOCUMENT_BUCKET: 'evidence', DOCUMENT_KMS_KEY_ID: 'key', AWS_REGION: 'us-east-2' };
    // Live refuses to start without GuardDuty: the signature scanner, no scanner, or the fixture.
    expect(() => loadConfig(apiEnvSchema, { ...validApi, ...s3, APP_ENV: 'production', MALWARE_SCANNER: 'signature' })).toThrow(/MALWARE_SCANNER/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, ...s3, APP_ENV: 'production' })).toThrow(/MALWARE_SCANNER/);
    expect(() => loadConfig(apiEnvSchema, { ...validApi, ...s3, APP_ENV: 'production', MALWARE_SCANNER: 'fixture' })).toThrow(/MALWARE_SCANNER/);
    expect(loadConfig(apiEnvSchema, { ...validApi, ...s3, APP_ENV: 'production', MALWARE_SCANNER: 'guardduty' }).MALWARE_SCANNER).toBe('guardduty');
    // GuardDuty may be turned on per environment, and always scans the evidence bucket.
    expect(loadConfig(apiEnvSchema, { ...validApi, ...s3, APP_ENV: 'stage', MALWARE_SCANNER: 'guardduty' }).MALWARE_SCANNER).toBe('guardduty');
    expect(() => loadConfig(apiEnvSchema, { ...validApi, APP_ENV: 'stage', MALWARE_SCANNER: 'guardduty' })).toThrow(/DOCUMENT_STORE/);
    // Fixture verdicts never leave a laptop or CI.
    expect(loadConfig(apiEnvSchema, { ...validApi, APP_ENV: 'test', MALWARE_SCANNER: 'fixture' }).MALWARE_SCANNER).toBe('fixture');
    expect(() => loadConfig(apiEnvSchema, { ...validApi, APP_ENV: 'dev', MALWARE_SCANNER: 'fixture' })).toThrow(/MALWARE_SCANNER/);
    // The worker reads the same rule.
    expect(() => loadConfig(workerEnvSchema, { APP_ENV: 'production', DATABASE_URL: validApi.DATABASE_URL, REDIS_URL: 'redis://localhost:6379', ...s3 })).toThrow(/MALWARE_SCANNER/);
  });

  it('requires a strong token secret for email-code sign-in', () => {
    expect(() => loadConfig(apiEnvSchema, { ...validApi, AUTH_TOKEN_SECRET: 'short' })).toThrow(/AUTH_TOKEN_SECRET/);
  });

  it('rejects a non-postgres database URL', () => {
    expect(() => loadConfig(apiEnvSchema, { ...validApi, DATABASE_URL: 'mysql://x' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('never echoes secret values in the error message', () => {
    const secret = 'redis-super-secret-value';
    try {
      loadConfig(workerEnvSchema, { APP_ENV: 'test', DATABASE_URL: 'nope', REDIS_URL: secret });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain(secret);
      expect(String(error)).toContain('REDIS_URL');
    }
  });
});

describe('webServerEnvSchema', () => {
  const validWeb = {
    AUTH0_DOMAIN: 'example.invalid',
    AUTH0_CLIENT_ID: 'client-id',
    AUTH0_CLIENT_SECRET: 'client-secret-value',
    AUTH0_SECRET: 'a'.repeat(64),
    APP_BASE_URL: 'http://localhost:3000',
    AUTH0_AUDIENCE: 'https://api.pactlab.test',
  };

  it('parses a valid web server environment', () => {
    expect(loadConfig(webServerEnvSchema, validWeb).APP_BASE_URL).toBe('http://localhost:3000');
  });

  it('fails closed without the client secret, naming only the variable', () => {
    const { AUTH0_CLIENT_SECRET: _omitted, ...missing } = validWeb;
    expect(() => loadConfig(webServerEnvSchema, missing)).toThrow(/AUTH0_CLIENT_SECRET/);
  });

  it('runs email-code only when no Auth0 variable is set', () => {
    expect(loadConfig(webServerEnvSchema, { APP_BASE_URL: 'http://localhost:3000' }).AUTH0_DOMAIN).toBeUndefined();
  });

  it('fails closed when live has the public settings but its secrets still hold `unset` (T-104)', () => {
    try {
      loadConfig(webServerEnvSchema, { ...validWeb, AUTH0_CLIENT_SECRET: 'unset', AUTH0_SECRET: 'unset' });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toContain('AUTH0_CLIENT_SECRET: required together with');
      expect(String(error)).toContain('AUTH0_SECRET: required together with');
    }
    const placeholders = { AUTH0_DOMAIN: 'unset', AUTH0_CLIENT_ID: 'unset', AUTH0_CLIENT_SECRET: 'unset', AUTH0_SECRET: 'unset', AUTH0_AUDIENCE: 'unset' };
    expect(loadConfig(webServerEnvSchema, { APP_BASE_URL: 'http://localhost:3000', ...placeholders }).AUTH0_CLIENT_ID).toBeUndefined();
  });

  it('rejects a short session secret without echoing it', () => {
    const weak = 'too-short-session-secret';
    try {
      loadConfig(webServerEnvSchema, { ...validWeb, AUTH0_SECRET: weak });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toContain('AUTH0_SECRET');
      expect(String(error)).not.toContain(weak);
    }
  });

  it('allows the fixture AI provider only in local and test runs (T-113)', () => {
    expect(loadConfig(apiEnvSchema, { ...validApi, AI_PROVIDER: 'fixture', AI_FIXTURE_LOG: '/tmp/ai.jsonl' }).AI_PROVIDER).toBe('fixture');
    expect(() => loadConfig(apiEnvSchema, { ...validApi, APP_ENV: 'production', AI_PROVIDER: 'fixture' })).toThrow(/AI_PROVIDER/);
  });
});

describe('messagingEnvSchema (T-146)', () => {
  const vapid = { VAPID_PUBLIC_KEY: `B${'a'.repeat(86)}`, VAPID_PRIVATE_KEY: 'b'.repeat(43), VAPID_SUBJECT: 'mailto:alerts@pactlab.ai' };

  it('is all off by default, and `unset` (a fresh deployed secret) is off too', () => {
    const value = loadConfig(messagingEnvSchema, { TELEGRAM_BOT_TOKEN: 'unset', VAPID_PUBLIC_KEY: 'unset' });
    expect([value.TELEGRAM_BOT_TOKEN, value.VAPID_PUBLIC_KEY, value.WHATSAPP_ENABLED]).toEqual([undefined, undefined, 'false']);
  });

  it('takes web push only with its whole key pair and contact, naming what is missing and never a value', () => {
    expect(loadConfig(messagingEnvSchema, vapid).VAPID_SUBJECT).toBe('mailto:alerts@pactlab.ai');
    try {
      loadConfig(messagingEnvSchema, { VAPID_PRIVATE_KEY: vapid.VAPID_PRIVATE_KEY });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toMatch(/VAPID_PUBLIC_KEY[\s\S]*VAPID_SUBJECT/);
      expect(String(error)).not.toContain(vapid.VAPID_PRIVATE_KEY);
    }
    expect(() => loadConfig(messagingEnvSchema, { TELEGRAM_BOT_TOKEN: 'secret-token' })).toThrow(/TELEGRAM_BOT_USERNAME/);
  });

  it('refuses fixture channels in production', () => {
    expect(() => loadConfig(messagingEnvSchema, { APP_ENV: 'production', CONTACT_CHANNELS: 'fixture' })).toThrow(/CONTACT_CHANNELS/);
  });
});
