import { leakedProgramFigures, type ProgramTerms } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { CATALOGS, site } from './i18n/catalog';
import { isLocalizedPath, LOCALES } from './i18n/locales';
import { llmsText, SITE_ROUTES } from './seo';

/**
 * The public-surface guard (T-093): the reseller program's figures never appear on /resellers in any
 * language, in llms.txt, or in any public copy about partners. The figures are the stored program terms
 * (migration 20270201000000_reseller_program); this fixture mirrors them so the guard looks for exactly those.
 */
const TERMS: ProgramTerms = {
  version: 1,
  ratesByCustomerYear: ['15', '10', '5'],
  customerDiscount: { percent: '10', months: 12 },
  clearanceDays: 30,
  dealRegistrationDays: 90,
  payoutMinimum: {},
};

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((entry) => strings(entry, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((entry) => strings(entry, out));
  return out;
}

const PARTNER_WORDS = /partner|reseller|resell|wiederverk|revend|パートナー|再販|commission|provision|紹介/i;

describe('reseller program: no figures on any public surface', () => {
  it('/resellers is a localized page and an entry for country routing', () => {
    expect(SITE_ROUTES).toContain('/resellers');
    expect(isLocalizedPath('/resellers')).toBe(true);
  });

  for (const locale of LOCALES) {
    it(`/resellers in ${locale} carries no commission or discount figure`, () => {
      const copy = strings(site(locale).ui.resellers).join('\n');
      expect(copy.length).toBeGreaterThan(500);
      expect(leakedProgramFigures(copy, TERMS)).toEqual([]);
      expect(copy).not.toMatch(/\d\s?(%|％|percent|Prozent|pour\s?cent)/i);
    });
  }

  it('llms.txt names the program and none of its figures', () => {
    const text = llmsText();
    expect(text).toContain('/resellers');
    expect(leakedProgramFigures(text, TERMS)).toEqual([]);
  });

  it('no public sentence about partners, in any catalog, states a figure', () => {
    const catalogs = [site('en'), ...Object.values(CATALOGS)];
    const sentences = catalogs.flatMap((catalog) => strings(catalog)).filter((text) => PARTNER_WORDS.test(text));
    const leaks = sentences.filter((text) => leakedProgramFigures(text, TERMS).length > 0);
    expect(leaks).toEqual([]);
  });

  it('the guard itself catches a leak in every language', () => {
    expect(leakedProgramFigures('Partners earn 15% in year one', TERMS)).not.toEqual([]);
    expect(leakedProgramFigures('Kunden erhalten 10 % Rabatt', TERMS)).not.toEqual([]);
  });
});
