import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SECURITY } from './content';
import { site } from './i18n/catalog';
import { isLocalizedPath, LOCALES, TRANSLATED_LOCALES } from './i18n/locales';
import { securityFactsText } from './security';
import { languageAlternates, llmsText } from './seo';

const PAGE = fileURLToPath(new URL('../views/security.tsx', import.meta.url));

describe('the security facts table (T-214 item 13, review C-6)', () => {
  it('answers what a security reviewer asks first, one row each', () => {
    const labels = SECURITY.facts.map((fact) => fact.label);
    for (const area of ['Where it runs', 'Encryption', 'Tenant isolation', 'Audit trail', 'AI providers', 'People data', 'Sign-in', 'Uploads']) {
      expect(labels, area).toContain(area);
    }
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('states only what ships: no certification, guarantee or customer claim', () => {
    const copy = JSON.stringify(SECURITY).toLowerCase();
    for (const claim of ['certified', 'soc 2', 'iso 27001', 'guarantee', 'trusted by', 'our customers', 'compliant', 'military-grade', 'bank-grade']) {
      expect(copy, claim).not.toContain(claim);
    }
    // The region the privacy policy names, and the scanner live runs (T-103).
    expect(SECURITY.facts.find((fact) => fact.label === 'Where it runs')?.value).toContain('US East, Ohio');
    expect(SECURITY.facts.find((fact) => fact.label === 'Uploads')?.value).toContain('GuardDuty');
  });

  it('copies as one "Area: fact" line per row, with absolute links', () => {
    const text = securityFactsText().split('\n');
    expect(text).toHaveLength(SECURITY.facts.length);
    expect(text[0]).toMatch(/^Where it runs: /);
    expect(text.at(-1)).toContain('https://pactlab.ai/privacy/');
  });

  it('is a facts table on the page, not a grid of cards', () => {
    const page = readFileSync(PAGE, 'utf8');
    expect(page).toContain('<FactTable');
    expect(page).not.toContain('FeatureGrid');
  });

  it('keeps its meta description short enough for search (T-214 item 11)', () => {
    expect(SECURITY.intro.length).toBeLessThanOrEqual(155);
  });
});

/** The security page in every language (T-214f2): the same table, the facts in each catalog. */
describe('the security page in every language', () => {
  it('is a translated page: hreflang once a translation is published, the sitemap and llms.txt', () => {
    expect(isLocalizedPath('/security')).toBe(true);
    expect(isLocalizedPath('/security/')).toBe(true);
    expect(llmsText()).toContain('https://pactlab.ai/security/');
    expect(languageAlternates('/security') ?? {}).not.toHaveProperty('es');
  });

  for (const locale of TRANSLATED_LOCALES) {
    it(`${locale}: every fact translated, one row each, the same areas in the same order`, () => {
      const words = site(locale).content.security;
      expect(words.facts).toHaveLength(SECURITY.facts.length);
      words.facts.forEach((fact, index) => {
        const source = SECURITY.facts[index];
        expect(fact.value).not.toBe(source?.value);
        // The facts that must not drift in translation: the region, the scanner, the retention.
        for (const literal of ['US East', 'GuardDuty', '35', 'KMS', 'Bedrock', 'BoldSign', 'Stripe']) {
          if (source?.value.includes(literal)) expect(fact.value, `${locale} ${source.label}`).toContain(literal);
        }
      });
      expect(new Set(words.facts.map((fact) => fact.label)).size).toBe(words.facts.length);
      expect(words.intro.length).toBeLessThanOrEqual(155);
    });

    it(`${locale}: copies in its own language, the English-only privacy policy linked as English`, () => {
      const text = securityFactsText(locale).split('\n');
      expect(text).toHaveLength(SECURITY.facts.length);
      expect(text[0]?.startsWith(`${site(locale).content.security.facts[0]?.label}: `)).toBe(true);
      expect(text.at(-1)).toContain('https://pactlab.ai/privacy/');
    });
  }

  it('states only what ships, in every language: no certification or guarantee', () => {
    for (const locale of LOCALES) {
      const copy = JSON.stringify(site(locale).content.security).toLowerCase();
      for (const claim of ['certified', 'zertifiziert', 'certifié', '認証取得', 'soc 2', 'iso 27001', 'guarantee', 'garantie', 'garant', '保証', 'compliant', 'konform', 'conforme', '準拠']) {
        expect(copy, `${locale} ${claim}`).not.toContain(claim);
      }
    }
  });
});
