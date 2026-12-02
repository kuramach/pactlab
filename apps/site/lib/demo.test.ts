import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_REQUEST_ROLES } from '@pactlab/contracts';
import { describe, expect, it } from 'vitest';
import { site } from './i18n/catalog';
import { isLocalizedPath, LOCALES } from './i18n/locales';
import { PRIVACY } from './legal';
import { languageAlternates, llmsText, SITE_ROUTES } from './seo';

/** Every .tsx and .ts file under a folder of the site's source. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [path] : [];
  });
}

/** T-214g (site review item 21): the Book a demo form replaces email links. */
describe('Book a demo', () => {
  it('is a page in every language, in the sitemap, hreflang and llms.txt', () => {
    expect(SITE_ROUTES).toContain('/demo');
    expect(isLocalizedPath('/demo')).toBe(true);
    expect(llmsText()).toContain('/demo');
    // hreflang appears once a translation is published; the page is localized either way.
    expect(languageAlternates('/demo') ?? {}).not.toHaveProperty('es');
  });

  for (const locale of LOCALES) {
    it(`asks the five questions and the optional note in ${locale}`, () => {
      const words = site(locale).ui.demo;
      for (const key of ['email', 'name', 'company', 'role', 'industry', 'note', 'submit', 'received', 'check', 'retry', 'privacy'] as const) expect(words[key].trim().length, key).toBeGreaterThan(0);
      expect(Object.keys(words.roles).sort()).toEqual([...DEMO_REQUEST_ROLES].sort());
      expect(words.metaTitle.length).toBeLessThanOrEqual(50);
      expect(words.metaDescription.length).toBeLessThanOrEqual(155);
      // Claims: nothing about how fast we reply.
      expect(`${words.body} ${words.received}`).not.toMatch(/\d+\s*(hours?|days?|Stunden|Tage|heures|jours|時間|日)/i);
    });
  }

  it('the privacy policy says what the form keeps and for how long', () => {
    const text = JSON.stringify(PRIVACY);
    expect(text).toContain('Book a demo request');
    expect(text).toContain('deleted 12 months after you send it');
  });

  it('no button or link on the site opens an email app; only the Book a demo page offers email, as a fallback', () => {
    const root = join(__dirname, '..');
    const offenders = [...sources(join(root, 'app')), ...sources(join(root, 'components')), ...sources(join(root, 'views'))]
      .filter((path) => /contactHref|mailto:/.test(readFileSync(path, 'utf8')))
      .map((path) => path.slice(root.length + 1));
    expect(offenders).toEqual(['views/demo.tsx']);
  });
});
