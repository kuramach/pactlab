import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// The brand table is plain data; read from source so the connectors package takes no UI dependency.
import { PROVIDER_BRANDS } from '../../ui/src/components/provider-button/brands';
import { CASSETTE_KEYS } from './http/cassette-allowlist';
import { CONNECTOR_PROVIDERS } from './providers';

/** Pactlab's own sources, and the names one provider goes by in an adapter. Listed deliberately. */
const OWN = new Set(['vdr', 'mcp', 'fixture', 'web_push', 'rinse']);
const ALIASES: Readonly<Record<string, string>> = { github_org: 'github', stripe_connect: 'stripe', whatsapp_cloud: 'whatsapp' };

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** Every provider id the adapters declare: `*_PROVIDER = '…'`, `provider = '…'` and adapter `name: '…' | 'FIXTURE'`. */
function declaredProviders(): Set<string> {
  const found = new Set<string>(Object.keys(CASSETTE_KEYS));
  for (const file of sources(__dirname)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/export const [A-Z_]+_PROVIDER = '([^']+)'/g)) found.add(match[1]!);
    for (const match of text.matchAll(/readonly provider = '([^']+)' as const/g)) found.add(match[1]!);
    for (const match of text.matchAll(/readonly name: '([A-Z_]+)' \| 'FIXTURE'/g)) found.add(match[1]!);
  }
  const ids = new Set<string>();
  for (const raw of found) {
    const id = raw.toLowerCase();
    if (!OWN.has(id)) ids.add(ALIASES[id] ?? id);
  }
  return ids;
}

describe('connector registry (T-203)', () => {
  it('every provider an adapter declares is in CONNECTOR_PROVIDERS', () => {
    const missing = [...declaredProviders()].filter((id) => !(CONNECTOR_PROVIDERS as readonly string[]).includes(id));
    expect(missing, 'Add the provider to CONNECTOR_PROVIDERS (src/providers.ts) and its brand row').toEqual([]);
  });

  it('every provider has a PROVIDER_BRANDS row: a new connector ships with its brand', () => {
    const missing = CONNECTOR_PROVIDERS.filter((id) => !Object.hasOwn(PROVIDER_BRANDS, id));
    expect(missing, 'Add a row to packages/ui/src/components/provider-button/brands.ts, verified from the provider’s guidelines').toEqual([]);
  });
});
