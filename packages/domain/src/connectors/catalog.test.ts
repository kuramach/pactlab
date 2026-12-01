import { describe, expect, it } from 'vitest';
import { trustLevelOf } from '../evidence/trust';
import { CONNECTOR_CATALOG, CONNECTOR_CATEGORIES, connectorEntry, isCatalogProvider } from './catalog';

describe('connector catalogue (T-202)', () => {
  it('every entry has a known category, a sentence, and no level 5 (5 is derived, never listed)', () => {
    for (const [provider, entry] of Object.entries(CONNECTOR_CATALOG)) {
      expect(CONNECTOR_CATEGORIES, provider).toContain(entry.category);
      expect(entry.proves.endsWith('.'), provider).toBe(true);
      expect([1, 2, 3, 4], provider).toContain(entry.trustLevel);
    }
  });

  it('agrees with the trust ladder: pulls the seller grants are 4, the rest 2', () => {
    for (const provider of ['quickbooks', 'xero', 'netsuite', 'plaid', 'hubspot', 'salesforce'] as const)
      expect(CONNECTOR_CATALOG[provider].trustLevel).toBe(trustLevelOf({ kind: 'evidence', provider, origin: 'VERIFIED_SOURCE', providerPullId: 'p', rinsed: false }));
    for (const provider of ['github', 'jira', 'billing_upload', 'external-agent'] as const)
      expect(CONNECTOR_CATALOG[provider].trustLevel).toBe(trustLevelOf({ kind: 'evidence', provider, origin: 'STANDARD', providerPullId: null, rinsed: false }));
    expect(CONNECTOR_CATALOG['third-party-confirmation'].trustLevel).toBe(trustLevelOf({ kind: 'evidence', provider: 'third-party-confirmation', origin: 'STANDARD', providerPullId: 'p', rinsed: false }));
  });

  it('a provider not catalogued reads as handed over, never as a pull', () => {
    expect(isCatalogProvider('buildium')).toBe(false);
    expect(connectorEntry('buildium').trustLevel).toBe(2);
    expect(isCatalogProvider('constructor')).toBe(false);
  });
});
