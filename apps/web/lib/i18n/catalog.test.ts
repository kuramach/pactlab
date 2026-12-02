import { CatalogError, localize, placeholders, stringPaths, type Localized } from '@pactlab/ui';
import { describe, expect, it } from 'vitest';
import { en, type Messages } from '../../messages/en';
import { APP_LOCALES, EN, i18nFor, offeredLocales, resolveLocale, TRANSLATIONS } from './index';

const at = (value: unknown, path: string): unknown =>
  path
    .replace(/^\$\.?/, '')
    .split('.')
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], value);

// Walks every key of four full catalogs; on a busy CI runner it took 5.4 s against the 5 s default (2026-11-30).
describe('the app catalogs (T-172)', { timeout: 30_000 }, () => {
  it('has a complete catalog for every language, with the same placeholders (T-173)', () => {
    // Every language the app knows, offered or not: a catalog behind the pilot flag must still be whole, so enabling it is a config flip.
    for (const locale of APP_LOCALES) {
      if (locale === 'en') continue;
      const overlay = TRANSLATIONS[locale];
      expect(overlay, `${locale} has no catalog`).toBeDefined();
      expect(() => localize(en, overlay as Localized<Messages>, locale)).not.toThrow();
      for (const path of stringPaths(en)) {
        const source = at(en, path) as string;
        const translated = at(overlay, path) as string;
        expect(placeholders(translated), `${locale} ${path}`).toEqual(placeholders(source));
      }
    }
  });

  it('offers a language only when it has a catalog', () => {
    for (const locale of offeredLocales('en,de,fr,ja')) if (locale !== 'en') expect(TRANSLATIONS[locale], `${locale} is offered without a catalog`).toBeDefined();
  });

  it('reads the offered languages from config, always with English, ignoring unknown tags (T-173)', () => {
    expect(offeredLocales(undefined)).toEqual(['en', 'de']);
    expect(offeredLocales('')).toEqual(['en', 'de']);
    expect(offeredLocales('fr, ja ,xx')).toEqual(['en', 'fr', 'ja']);
    expect(offeredLocales('de,fr,ja')).toEqual(['en', 'de', 'fr', 'ja']);
  });

  it('keeps ICU-style tokens other than {name} out of every catalog', () => {
    for (const locale of ['de', 'fr', 'ja'] as const) {
      for (const path of stringPaths(TRANSLATIONS[locale])) {
        const text = at(TRANSLATIONS[locale], path) as string;
        expect(text, `${locale} ${path}`).not.toMatch(/\{[^}\w][^}]*\}|\{\w+,/);
      }
    }
  });

  it('refuses a translation with a missing or empty string, or a key the source does not have', () => {
    const source = { a: 'One', b: { c: 'Two' } };
    expect(() => localize(source, { a: 'Eins', b: { c: '' } })).toThrow(CatalogError);
    expect(() => localize(source, { a: 'Eins' } as unknown as Localized<typeof source>)).toThrow(CatalogError);
    expect(() => localize(source, { a: 'Eins', b: { c: 'Zwei' }, d: 'x' } as Localized<typeof source>)).toThrow(CatalogError);
    // @ts-expect-error A renamed or missing key fails typecheck: `b` is required.
    const typed: Localized<typeof source> = { a: 'Eins' };
    expect(typed).toBeDefined();
  });

  it('resolves the user over the organization over English, and never a language that is not offered', () => {
    expect(resolveLocale({ user: 'de', organization: 'en' })).toBe('de');
    expect(resolveLocale({ user: undefined, organization: 'de' })).toBe('de');
    expect(resolveLocale({ user: 'xx', organization: undefined })).toBe('en');
    expect(resolveLocale({ user: 'ja', organization: 'de' })).toBe(offeredLocales().includes('ja') ? 'ja' : 'de');
    expect(resolveLocale({})).toBe('en');
  });

  it('puts the language stored on the person over this device’s, and the device’s over the organization’s (T-172b)', () => {
    expect(resolveLocale({ user: 'en', device: 'de', organization: 'de' })).toBe('en');
    expect(resolveLocale({ user: null, device: 'de', organization: 'en' })).toBe('de');
    expect(resolveLocale({ user: null, device: undefined, organization: 'de' })).toBe('de');
    // A tampered cookie is skipped, never shown.
    expect(resolveLocale({ user: null, device: 'xx', organization: 'de' })).toBe('de');
  });

  it('formats in the reader’s locale while money keeps the pact’s currency', () => {
    const de = i18nFor('de');
    expect(de.money({ amount: '150000000', currency: 'JPY' })).toBe('150.000.000 JPY');
    expect(de.money({ amount: '1234.50', currency: 'EUR' })).toBe('1.234,50 EUR');
    expect(EN.money({ amount: '150000000', currency: 'JPY' })).toBe('JPY 150,000,000');
    expect(de.number(12345)).toBe('12.345');
    expect(de.date('2026-11-27T10:00:00Z')).toBe('27.11.2026');
    expect(EN.date('2026-11-27T10:00:00Z')).toBe('27 Nov 2026');
  });

  it('chooses plural forms by the language’s rules', () => {
    const de = i18nFor('de');
    expect(de.plural(1, de.m.pact.nextStep.steps.stale.title)).toBe('1 veraltetes Szenario neu berechnen');
    expect(de.plural(1200, de.m.pact.nextStep.steps.stale.title)).toBe('1.200 veraltete Szenarien neu berechnen');
    expect(EN.plural(1, EN.m.pact.nextStep.steps.review.title)).toBe('Review 1 draft finding');
    expect(EN.plural(0, EN.m.pact.nextStep.steps.review.title)).toBe('Review 0 draft findings');
  });

  it('keeps names as German writes them and lower-cases them in English running text', () => {
    expect(EN.inText('Fintech')).toBe('fintech');
    // Acronyms and brands keep their capitals inside a sentence (T-213b item 18).
    expect(EN.inText('Profit and loss (P&L)')).toBe('profit and loss (P&L)');
    expect(EN.inText('Software & SaaS')).toBe('software & SaaS');
    expect(EN.inText('Quality of earnings (QoE)')).toBe('quality of earnings (QoE)');
    expect(i18nFor('de').inText('Gesundheitswesen')).toBe('Gesundheitswesen');
  });
});

describe('dates in the reader’s language and time zone (T-213e, review item 19)', () => {
  it('writes a day in the reader’s language', () => {
    expect(i18nFor('en').date('2026-12-01')).toBe('1 Dec 2026');
    expect(i18nFor('de').date('2026-12-01')).toBe('01.12.2026');
  });

  it('keeps a calendar date on its day in every zone, and moves a moment to the reader’s zone', () => {
    const la = i18nFor('en', 'America/Los_Angeles');
    expect(la.date('2026-12-01')).toBe('1 Dec 2026');
    expect(la.date('2026-12-01T03:00:00Z')).toBe('30 Nov 2026');
    expect(la.dateTime('2026-12-01T03:00:00Z')).toBe('30 Nov 2026, 19:00 GMT-8');
    expect(i18nFor('en').dateTime('2026-12-01T03:00:00Z')).toBe('1 Dec 2026, 03:00 UTC');
  });

  it('reads a deadline typed in the reader’s zone as the right instant, and shows it back the same way', () => {
    const berlin = i18nFor('de', 'Europe/Berlin');
    expect(berlin.fromLocalInput('2026-12-01T14:30')?.toISOString()).toBe('2026-12-01T13:30:00.000Z');
    expect(berlin.fromLocalInput('2026-07-01T14:30')?.toISOString()).toBe('2026-07-01T12:30:00.000Z');
    expect(berlin.toLocalInput('2026-12-01T13:30:00.000Z')).toBe('2026-12-01T14:30');
    expect(berlin.fromLocalInput('not a date')).toBeNull();
  });
});
