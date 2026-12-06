import { describe, expect, it } from 'vitest';
import { CONNECTOR_CATALOG, CONNECTOR_STATUSES, connectorStatus, CREDENTIAL_CONNECTORS, SHOWN_CONNECTORS } from './catalog';

const entry = (id: string) => {
  const found = CONNECTOR_CATALOG.find((row) => row.id === id);
  if (!found) throw new Error(id);
  return found;
};
const off = { buildiumLive: false };

/** Status follows from what decides it (T-214i), and a credential-gated connector from whether its key is loaded (T-214j). */
describe('connector status', () => {
  it('maps every gate: own and public live, exports file import, credentials and switches live only when on', () => {
    expect(CONNECTOR_STATUSES).toEqual(['live', 'soon', 'export']);
    expect(connectorStatus(entry('rinse'), off)).toBe('live');
    expect(connectorStatus(entry('imf'), off)).toBe('live');
    expect(connectorStatus(entry('appfolio'), off)).toBe('export');
    expect(connectorStatus(entry('telegram'), off)).toBe('soon');
    expect(connectorStatus(entry('telegram'), off, new Set(['telegram', 'slack']))).toBe('live');
    expect(connectorStatus(entry('github'), off, new Set(['telegram', 'slack']))).toBe('soon');
    expect(connectorStatus(entry('buildium'), off)).toBe('soon');
    expect(connectorStatus(entry('buildium'), { buildiumLive: true })).toBe('live');
    // A configured key never turns a file export or Pactlab's own service into anything else.
    expect(connectorStatus(entry('appfolio'), off, new Set(['appfolio']))).toBe('export');
  });

  it('keeps a hidden entry in the catalog and out of every shown list', () => {
    const whatsapp = entry('whatsapp');
    expect(whatsapp.hidden).toBe('deferred by Kumar 2026-11-27');
    expect(SHOWN_CONNECTORS.map((row) => row.id)).not.toContain('whatsapp');
    expect(CREDENTIAL_CONNECTORS).not.toContain('whatsapp');
    expect(SHOWN_CONNECTORS).toEqual(CONNECTOR_CATALOG.filter((row) => !row.hidden));
    expect(CREDENTIAL_CONNECTORS).toEqual(expect.arrayContaining(['telegram', 'slack', 'github', 'jira']));
  });
});
