import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONNECTOR_CATALOG, CONNECTOR_CATEGORIES } from '@pactlab/ui/connectors';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { prodConfig } from '../../../infra/cdk/config/prod';
import { ConnectorsPage, connectorsItemList } from '../views/connectors';
import { connectorGroups, LIVE_SWITCHES } from './connectors';
import { site } from './i18n/catalog';
import { isLocalizedPath, LOCALES } from './i18n/locales';
import * as content from './content';
import { INDUSTRIES } from './content';
import { llmsText, SITE_ROUTES } from './seo';

/** The registry's provider ids, read from source: the site takes no dependency on the connectors package. */
function registryIds(): string[] {
  const root = join(import.meta.dirname, '../../../packages/connectors/src');
  const registry = readFileSync(join(root, 'providers.ts'), 'utf8');
  const literal = [...registry.slice(registry.indexOf('CONNECTOR_PROVIDERS = [')).matchAll(/^\s+'([a-z-]+)',$/gm)].map((match) => match[1]!);
  // The spread and imported constants: `...DOCUMENT_OAUTH_PROVIDERS` and `X_PROVIDER` resolved from their files.
  const spread = [...readFileSync(join(root, 'document-source/oauth.ts'), 'utf8').matchAll(/DOCUMENT_OAUTH_PROVIDERS = \[([^\]]+)\]/g)].flatMap((match) => [...match[1]!.matchAll(/'([^']+)'/g)].map((id) => id[1]!));
  const constants = [...registry.matchAll(/import \{ ([A-Z_]+_PROVIDER) \} from '\.\/([^']+)'/g)].map(([, name, file]) => {
    const text = readFileSync(join(root, `${file}.ts`), 'utf8');
    return new RegExp(`export const ${name} = '([^']+)'`).exec(text)?.[1];
  });
  return [...literal, ...spread, ...constants].filter((id): id is string => Boolean(id));
}

/** The connectors page (T-201, T-214i): the seller case, the buyer case, the flow, and every connector from the catalog. */
describe('the connectors page', () => {
  it('is a site route, localized in every language', () => {
    expect(SITE_ROUTES).toContain('/connectors');
    expect(isLocalizedPath('/connectors')).toBe(true);
  });

  it('lists every provider in the connector registry, and nothing the catalog lacks', () => {
    const ids = registryIds();
    expect(ids.length).toBeGreaterThan(20);
    const html = renderToStaticMarkup(ConnectorsPage({ locale: 'en' }));
    const shown = [...html.matchAll(/data-connector="([^"]+)"/g)].map((match) => match[1]);
    expect(ids.filter((id) => !shown.includes(id))).toEqual([]);
    expect(shown).toEqual(CONNECTOR_CATALOG.map((entry) => entry.id));
  });

  it('shows each status as the live config decides it', () => {
    expect(LIVE_SWITCHES.buildiumLive).toBe(prodConfig.service?.buildiumLive === true);
    const rows = connectorGroups('en').flatMap((group) => group.rows);
    const status = (id: string) => rows.find((row) => row.id === id)?.status;
    expect(status('buildium')).toBe(prodConfig.service?.buildiumLive ? 'live' : 'synthetic');
    for (const id of ['appfolio', 'yardi', 'realpage', 'entrata']) expect(status(id)).toBe('export');
    // Pactlab's own services and the public IMF feed need no provider's approval.
    for (const id of ['rinse', 'pactlab-mcp', 'imf']) expect(status(id)).toBe('live');
  });

  it('names only published industries', () => {
    const slugs = new Set(INDUSTRIES.map((industry) => industry.slug));
    for (const entry of CONNECTOR_CATALOG) if (entry.industries !== 'all') for (const slug of entry.industries) expect(slugs, `${entry.id}: ${slug}`).toContain(slug);
  });

  for (const locale of LOCALES)
    it(`${locale}: every category and connector in words, with the seller case, the buyer case and the five steps`, () => {
      const words = site(locale).ui.connectors;
      expect(words.seller.length).toBe(4);
      expect(words.buyer.length).toBe(3);
      expect(words.steps.length).toBe(5);
      expect(words.steps[0]?.body).toMatch(/Buildium/);
      expect(words.steps[0]?.body).toMatch(/AppFolio.*Yardi.*RealPage.*Entrata/);
      for (const category of CONNECTOR_CATEGORIES) expect(words.categories[category].body.length).toBeGreaterThan(20);
      for (const entry of CONNECTOR_CATALOG) expect(words.proves[entry.id], `${locale}: ${entry.id}`).toBeTruthy();
      // Provider names stay as the brand writes them, in every language.
      expect(connectorGroups(locale).flatMap((group) => group.rows.map((row) => row.name))).toEqual(CONNECTOR_CATALOG.map((entry) => entry.name));
      // No invented proof points: no figures or customers in the copy.
      expect(JSON.stringify(words)).not.toMatch(/\d+\s?%|customers like|trusted by/i);
    });

  it('is findable: an ItemList of every connector, and each category in llms.txt', () => {
    const list = connectorsItemList('en');
    expect(list['@type']).toBe('ItemList');
    expect(list.itemListElement.map((item) => item.name)).toEqual(CONNECTOR_CATALOG.map((entry) => entry.name));
    const text = llmsText();
    for (const group of connectorGroups('en')) expect(text).toContain(`- ${group.title}: ${group.body}`);
  });

  it('is linked from the multifamily industry page and the footer', () => {
    const industries = readFileSync(join(import.meta.dirname, '../views/industries.tsx'), 'utf8');
    expect(industries).toMatch(/industry\.slug === 'multifamily'[\s\S]*href\('\/connectors'\)/);
    expect(readFileSync(join(import.meta.dirname, '../components/site-footer.tsx'), 'utf8')).toMatch(/PRODUCT_RESOURCES = \[[^\]]*'\/connectors'/);
    expect(content.RESOURCES.map((page) => page.href)).toContain('/connectors');
  });
});
