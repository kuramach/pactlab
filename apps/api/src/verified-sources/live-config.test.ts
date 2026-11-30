import { describe, expect, it } from 'vitest';
import type { SecretStore } from '@pactlab/connectors';
import { quickBooksLive, type QuickBooksSettings } from './live-config';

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
