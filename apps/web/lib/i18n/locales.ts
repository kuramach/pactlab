/**
 * The app's languages and how a reader's is chosen (T-172, ADR 0064). The same launch set as the site (T-171):
 * English (the source), German, French and Japanese. Plain data and pure functions, so the server, settings and
 * tests read one definition.
 */
export const APP_LOCALES = ['en', 'de', 'fr', 'ja'] as const;
export type AppLocale = (typeof APP_LOCALES)[number];
export type TranslatedAppLocale = Exclude<AppLocale, 'en'>;

export const isAppLocale = (value: unknown): value is AppLocale => typeof value === 'string' && (APP_LOCALES as readonly string[]).includes(value);

/** Each language named in itself, for the language setting. */
export const APP_LOCALE_NAMES: Readonly<Record<AppLocale, string>> = { en: 'English', de: 'Deutsch', fr: 'Français', ja: '日本語' };

/**
 * The locale numbers and dates are formatted in. English is `null`: the shared formatter then keeps its own
 * defaults (en-US, and en-IN for rupee amounts), so English screens read exactly as before.
 */
export const FORMAT_LOCALE: Readonly<Record<AppLocale, string | null>> = { en: null, de: 'de-DE', fr: 'fr-FR', ja: 'ja-JP' };

/**
 * Whether a name is lower-cased inside running text ("Run fintech checks"). German capitalizes nouns, so it keeps
 * the name as written. A property of the language, not of any one message.
 */
export const LOWER_NAMES_IN_TEXT: Readonly<Record<AppLocale, boolean>> = { en: true, de: false, fr: true, ja: false };

/** The BCP 47 tag for `<html lang>` and plural rules. */
export const HTML_LANG: Readonly<Record<AppLocale, string>> = { en: 'en', de: 'de', fr: 'fr', ja: 'ja' };

/**
 * The languages offered when `APP_OFFERED_LOCALES` is unset: English and the German pilot (T-172).
 */
export const DEFAULT_OFFERED_LOCALES: readonly AppLocale[] = ['en', 'de'];

/**
 * Which languages a person can choose, read from `APP_OFFERED_LOCALES` (a comma-separated list, e.g. `en,de,fr,ja`)
 * each time it is asked, so enabling a language once its native-review checklist is complete is a config flip, not
 * a deploy (T-173). English is always offered; unknown tags are ignored. A language needs a catalog (the
 * completeness test checks every one), so any of them can be switched on.
 */
export function offeredLocales(raw: string | undefined = process.env['APP_OFFERED_LOCALES']): readonly AppLocale[] {
  if (raw === undefined || raw.trim() === '') return DEFAULT_OFFERED_LOCALES;
  const listed = raw
    .split(',')
    .map((tag) => tag.trim())
    .filter(isAppLocale);
  return APP_LOCALES.filter((locale) => locale === 'en' || listed.includes(locale));
}
export const isOfferedLocale = (value: unknown): value is AppLocale => isAppLocale(value) && offeredLocales().includes(value);

/** The reader's choice on this device; set only from Settings → Language, alongside the one stored on the person. */
export const APP_LOCALE_COOKIE = 'pactlab_locale';
export const APP_LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The reader's time zone, as their browser reports it (T-213e); set by `TimeZoneCookie`, read for every date shown. */
export const APP_TIME_ZONE_COOKIE = 'pactlab_tz';

export const DEFAULT_APP_LOCALE: AppLocale = 'en';

/**
 * The person over the organization over English (ADR 0064, T-172b). The person's choice is the one stored on them
 * (it follows them across devices), else the one on this device (kept for signed-out pages and for a person who
 * has stored none). A choice that is not offered (a language not yet translated, or a value someone typed into a
 * cookie) is skipped, never shown half-translated.
 */
export function resolveLocale(choices: { readonly user?: unknown; readonly device?: unknown; readonly organization?: unknown }): AppLocale {
  for (const choice of [choices.user, choices.device, choices.organization]) if (isOfferedLocale(choice)) return choice;
  return DEFAULT_APP_LOCALE;
}
