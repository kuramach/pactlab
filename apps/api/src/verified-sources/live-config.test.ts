import { describe, expect, it } from 'vitest';
import type { SecretStore } from '@pactlab/connectors';
import { hubSpotLive, netSuiteLive, quickBooksLive, salesforceLive, xeroLive, type QuickBooksSettings } from './live-config';

const secrets: SecretStore = { put: async () => undefined, get: async () => '' };
const context = { secrets, webOrigin: 'https://app.example', stateSecret: 's' };
const off: QuickBooksSettings = { QUICKBOOKS_CLIENT_ID: undefined, QUICKBOOKS_CLIENT_SECRET: undefined, QUICKBOOKS_ENVIRONMENT: 'sandbox', QUICKBOOKS_MINOR_VERSION: '75' };
const on: QuickBooksSettings = { ...off, QUICKBOOKS_CLIENT_ID: 'id', QUICKBOOKS_CLIENT_SECRET: 's' };

describe('live QuickBooks consent configuration', () => {
  it('is off when the Intuit app is not set (the schema reads `unset` as not set)', () => {
    expect(quickBooksLive(off, context)).toBeNull();
  });
  it('stays off without a credential store, and is on with one', () => {
    expect(quickBooksLive(on, { ...context, secrets: undefined })).toBeNull();
    const live = quickBooksLive({ ...on, QUICKBOOKS_ENVIRONMENT: 'production', QUICKBOOKS_MINOR_VERSION: '70' }, context);
    expect(live?.quickBooks.environment).toBe('production');
    expect(live?.minorVersion).toBe('70');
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

describe('live HubSpot and Salesforce consent configuration (T-200l)', () => {
  it('is off without both values or without a credential store, and on with them', () => {
    expect(hubSpotLive({ HUBSPOT_CLIENT_ID: 'id' }, context)).toBeNull();
    expect(hubSpotLive({ HUBSPOT_CLIENT_ID: 'id', HUBSPOT_CLIENT_SECRET: 's' }, { ...context, secrets: undefined })).toBeNull();
    expect(hubSpotLive({ HUBSPOT_CLIENT_ID: 'id', HUBSPOT_CLIENT_SECRET: 's' }, context)?.webOrigin).toBe('https://app.example');
    expect(salesforceLive({ SALESFORCE_CLIENT_SECRET: 's' }, context)).toBeNull();
    expect(salesforceLive({ SALESFORCE_CLIENT_ID: 'id', SALESFORCE_CLIENT_SECRET: 's' }, context)?.oauth.environment).toBe('production');
    expect(salesforceLive({ SALESFORCE_CLIENT_ID: 'id', SALESFORCE_CLIENT_SECRET: 's', SALESFORCE_LOGIN: 'sandbox' }, context)?.oauth.environment).toBe('sandbox');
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
