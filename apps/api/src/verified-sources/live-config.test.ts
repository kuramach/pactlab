import { describe, expect, it } from 'vitest';
import type { SecretStore } from '@pactlab/connectors';
import { netSuiteLive, quickBooksLive, xeroLive } from './live-config';

const secrets: SecretStore = { put: async () => undefined, get: async () => '' };
const context = { secrets, webOrigin: 'https://app.example', stateSecret: 's' };

describe('live QuickBooks consent configuration', () => {
  it('is off when neither value is set, or a value is still unset', () => {
    expect(quickBooksLive({}, context)).toBeNull();
    expect(quickBooksLive({ QUICKBOOKS_CLIENT_ID: 'unset', QUICKBOOKS_CLIENT_SECRET: 'unset' }, context)).toBeNull();
  });
  it('refuses a half-set pair, a bad environment and a bad minor version', () => {
    expect(() => quickBooksLive({ QUICKBOOKS_CLIENT_ID: 'id' }, context)).toThrow(/together/);
    expect(() => quickBooksLive({ QUICKBOOKS_CLIENT_ID: 'id', QUICKBOOKS_CLIENT_SECRET: 's', QUICKBOOKS_ENVIRONMENT: 'staging' }, context)).toThrow(/sandbox or production/);
    expect(() => quickBooksLive({ QUICKBOOKS_CLIENT_ID: 'id', QUICKBOOKS_CLIENT_SECRET: 's', QUICKBOOKS_MINOR_VERSION: '7x' }, context)).toThrow(/digits/);
  });
  it('stays off without a credential store, and is on with one', () => {
    const env = { QUICKBOOKS_CLIENT_ID: 'id', QUICKBOOKS_CLIENT_SECRET: 's' };
    expect(quickBooksLive(env, { ...context, secrets: undefined })).toBeNull();
    const live = quickBooksLive(env, context);
    expect(live?.quickBooks.environment).toBe('sandbox');
    expect(live?.minorVersion).toBe('75');
  });
});

describe('live NetSuite consent configuration', () => {
  it('is off without both values or without a credential store, and on with them', () => {
    expect(netSuiteLive({}, context)).toBeNull();
    expect(netSuiteLive({ NETSUITE_CLIENT_ID: 'id' }, context)).toBeNull();
    const env = { NETSUITE_CLIENT_ID: 'id', NETSUITE_CLIENT_SECRET: 's' };
    expect(netSuiteLive(env, { ...context, secrets: undefined })).toBeNull();
    expect(netSuiteLive(env, context)?.webOrigin).toBe('https://app.example');
  });
});

describe('live Xero consent configuration (T-200j)', () => {
  it('is off without both values or without a credential store, and on with them', () => {
    expect(xeroLive({}, context)).toBeNull();
    expect(xeroLive({ XERO_CLIENT_ID: 'id' }, context)).toBeNull();
    expect(xeroLive({ XERO_CLIENT_ID: 'id', XERO_CLIENT_SECRET: 's' }, { ...context, secrets: undefined })).toBeNull();
    expect(xeroLive({ XERO_CLIENT_ID: 'id', XERO_CLIENT_SECRET: 's' }, context)?.webOrigin).toBe('https://app.example');
  });
});
