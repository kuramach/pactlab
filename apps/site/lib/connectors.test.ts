import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as content from './content';
import { describe, expect, it } from 'vitest';
import { site } from './i18n/catalog';
import { isLocalizedPath, LOCALES } from './i18n/locales';
import { SITE_ROUTES } from './seo';

/** The connectors page (T-201): catalog-first in every language, the seller case, the buyer case and the five-step flow. */
describe('the connectors page', () => {
  it('is a site route, localized in every language', () => {
    expect(SITE_ROUTES).toContain('/connectors');
    expect(isLocalizedPath('/connectors')).toBe(true);
  });

  for (const locale of LOCALES)
    it(`${locale}: states the seller case, the buyer case and the five steps of the flow`, () => {
      const words = site(locale).ui.connectors;
      expect(words.seller.length).toBe(4);
      expect(words.buyer.length).toBe(3);
      expect(words.steps.length).toBe(5);
      expect(words.systems.map((s) => s.title)).toEqual(['Buildium', 'AppFolio', 'Yardi', 'RealPage', 'Entrata']);
      expect(words.steps[0]?.body).toMatch(/Buildium/);
      expect(words.steps[0]?.body).toMatch(/AppFolio.*Yardi.*RealPage.*Entrata/);
      // No invented proof points: no figures or customers in the copy.
      expect(JSON.stringify(words)).not.toMatch(/\d+\s?%|customers like|trusted by/i);
    });

  it('is linked from the multifamily industry page and the footer', () => {
    const industries = readFileSync(join(import.meta.dirname, '../views/industries.tsx'), 'utf8');
    expect(industries).toMatch(/industry\.slug === 'multifamily'[\s\S]*href\('\/connectors'\)/);
    expect(readFileSync(join(import.meta.dirname, '../components/site-footer.tsx'), 'utf8')).toMatch(/PRODUCT_RESOURCES = \[[^\]]*'\/connectors'/);
    expect(content.RESOURCES.map((page) => page.href)).toContain('/connectors');
  });
});
