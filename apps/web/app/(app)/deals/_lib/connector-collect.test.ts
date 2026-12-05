import { describe, expect, it } from 'vitest';
import { CONNECTOR_CATALOG, SHOWN_CONNECTORS } from '@pactlab/ui';
import { collectConnectors, type CollectInput } from './connector-collect';

const dealId = '01900000-0000-7000-8000-00000000c003';
const base: CollectInput = { dealId, industry: 'multifamily', connected: new Set(), switches: { buildiumLive: false }, liveHere: new Set(), configured: new Set() };
const rows = (view: ReturnType<typeof collectConnectors>) => [...view.forPact, ...view.others].flatMap((group) => group.rows);

describe('Collect lists every connector (T-213g, the same test as the site)', () => {
  it('shows every shown catalog entry once, whatever the industry; the registry is held to the catalog in providers.test.ts', () => {
    for (const industry of ['multifamily', 'software-saas', 'hotels', null]) {
      const shown = rows(collectConnectors({ ...base, industry })).map((row) => row.entry.id);
      expect(shown.sort()).toEqual(SHOWN_CONNECTORS.map((entry) => entry.id).sort());
    }
  });

  it('never lists a hidden connector: WhatsApp is off Collect until Kumar turns it on (T-214j)', () => {
    const hidden = CONNECTOR_CATALOG.filter((entry) => entry.hidden).map((entry) => entry.id);
    expect(hidden).toContain('whatsapp');
    const shown = rows(collectConnectors({ ...base, industry: null, liveHere: new Set(hidden), configured: new Set(hidden) })).map((row) => row.entry.id);
    for (const id of hidden) expect(shown).not.toContain(id);
  });

  it('reads the same status as the site: a connector whose key is loaded is live, the rest coming soon (T-214j)', () => {
    const byId = new Map(rows(collectConnectors({ ...base, configured: new Set(['telegram', 'slack']) })).map((row) => [row.entry.id, row]));
    expect(byId.get('telegram')).toMatchObject({ status: 'live', action: { kind: 'connect', href: '/settings/profile' } });
    expect(byId.get('slack')).toMatchObject({ status: 'live', action: { kind: 'connect', href: '/settings/organization' } });
    for (const id of ['github', 'jira', 'teams', 'line']) expect(byId.get(id)?.status, id).toBe('soon');
  });

  it('puts the pact’s industry first, grouped by category, and the rest after', () => {
    const view = collectConnectors(base);
    const first = view.forPact.flatMap((group) => group.rows.map((row) => row.entry.id));
    expect(first).toContain('buildium');
    expect(first).toContain('quickbooks');
    expect(first).not.toContain('github');
    expect(view.others.flatMap((group) => group.rows.map((row) => row.entry.id))).toContain('github');
    for (const group of view.forPact) for (const row of group.rows) expect(row.entry.category).toBe(group.category);
  });

  it('never offers a button that does nothing: live opens its flow, exports open the import, coming soon says it is waiting', () => {
    const view = collectConnectors({ ...base, liveHere: new Set(['quickbooks']), connected: new Set(['quickbooks']) });
    const byId = new Map(rows(view).map((row) => [row.entry.id, row]));
    expect(byId.get('quickbooks')).toMatchObject({ status: 'live', connected: true, action: { kind: 'connect', href: `/deals/${dealId}/sources/verified` } });
    expect(byId.get('xero')).toMatchObject({ status: 'soon', connected: false, action: { kind: 'waiting', href: `/deals/${dealId}/sources/verified` } });
    expect(byId.get('jira')?.action).toEqual({ kind: 'waiting', href: null });
    expect(byId.get('stripe')?.action).toEqual({ kind: 'import', href: `/deals/${dealId}/sources/upload?system=stripe` });
    expect(byId.get('appfolio')?.action).toEqual({ kind: 'import', href: `/deals/${dealId}/sources/upload?target=MULTIFAMILY_RENT_ROLL` });
    // Not a per-pact connector: no "connected" badge.
    expect(byId.get('slack')?.connected).toBeNull();
    for (const row of byId.values()) if (row.status === 'soon') expect(row.action.kind === 'waiting' || row.action.kind === 'none', row.entry.id).toBe(true);
  });

  it('a property export on a pact of another industry is listed, with nothing to import there', () => {
    const appfolio = rows(collectConnectors({ ...base, industry: 'software-saas' })).find((row) => row.entry.id === 'appfolio');
    expect(appfolio?.action).toEqual({ kind: 'none' });
  });

  it('follows this environment’s switch for Buildium', () => {
    const on = rows(collectConnectors({ ...base, switches: { buildiumLive: true } })).find((row) => row.entry.id === 'buildium');
    expect(on).toMatchObject({ status: 'live', action: { kind: 'connect' } });
  });
});
