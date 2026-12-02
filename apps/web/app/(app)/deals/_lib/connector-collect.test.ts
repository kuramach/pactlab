import { describe, expect, it } from 'vitest';
import { CONNECTOR_CATALOG } from '@pactlab/ui';
import { collectConnectors, type CollectInput } from './connector-collect';

const dealId = '01900000-0000-7000-8000-00000000c003';
const base: CollectInput = { dealId, industry: 'multifamily', connected: new Set(), switches: { buildiumLive: false }, liveHere: new Set() };
const rows = (view: ReturnType<typeof collectConnectors>) => [...view.forPact, ...view.others].flatMap((group) => group.rows);

describe('Collect lists every connector (T-213g, the same test as the site)', () => {
  it('shows every catalog entry once, whatever the industry; the registry is held to the catalog in providers.test.ts', () => {
    for (const industry of ['multifamily', 'software-saas', 'hotels', null]) {
      const shown = rows(collectConnectors({ ...base, industry })).map((row) => row.entry.id);
      expect(shown.sort()).toEqual(CONNECTOR_CATALOG.map((entry) => entry.id).sort());
    }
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

  it('never offers a button that does nothing: live opens its flow, exports open the import, synthetic says it is waiting', () => {
    const view = collectConnectors({ ...base, liveHere: new Set(['quickbooks']), connected: new Set(['quickbooks']) });
    const byId = new Map(rows(view).map((row) => [row.entry.id, row]));
    expect(byId.get('quickbooks')).toMatchObject({ status: 'live', connected: true, action: { kind: 'connect', href: `/deals/${dealId}/sources/verified` } });
    expect(byId.get('xero')).toMatchObject({ status: 'synthetic', connected: false, action: { kind: 'waiting', href: `/deals/${dealId}/sources/verified` } });
    expect(byId.get('jira')?.action).toEqual({ kind: 'waiting', href: null });
    expect(byId.get('stripe')?.action).toEqual({ kind: 'import', href: `/deals/${dealId}/sources/upload?system=stripe` });
    expect(byId.get('appfolio')?.action).toEqual({ kind: 'import', href: `/deals/${dealId}/sources/upload?target=MULTIFAMILY_RENT_ROLL` });
    // Not a per-pact connector: no "connected" badge.
    expect(byId.get('slack')?.connected).toBeNull();
    for (const row of byId.values()) if (row.status === 'synthetic') expect(row.action.kind === 'waiting' || row.action.kind === 'none', row.entry.id).toBe(true);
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
