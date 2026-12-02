import { LOCALES, localeHref, type Locale } from './i18n/locales';

/**
 * Pages that moved (T-214 stage 2, slice b): the old address answers a permanent 301 at the edge, in every
 * language, so a link, a bookmark or a search result never lands on a 404. English paths, no trailing slash.
 * The CloudFront Function reads the expanded list from /locales.json, so the build and the edge cannot disagree.
 */
export const MOVED_PAGES: Readonly<Record<string, string>> = {
  /** How it works is the first half of the Product page now (review item 6). */
  '/how-it-works': '/product',
  /** Trust is called Security (item 13). */
  '/trust': '/security',
  /** One button name, Book a demo (items 1 and 2). */
  '/pilot': '/demo',
  /** About is one page: the vision with the story linked (item 16). */
  '/about/vision': '/about',
};

/** The address in one language: `/de/how-it-works` for German, the English path for English. */
const inLocale = (locale: Locale, path: string) => (locale === 'en' ? path : `/${locale}${path}`);

/** With the trailing slash the static export serves. */
const slashed = (path: string) => (path === '/' ? path : `${path}/`);

/**
 * Every old address, in every language, and where it now lives. The target follows the page's language where the
 * page is translated (`/de/how-it-works` → `/de/product/`) and is the English page otherwise (`/de/trust` → `/security/`).
 */
export function redirectMap(): Readonly<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const [from, to] of Object.entries(MOVED_PAGES)) {
    for (const locale of LOCALES) map[inLocale(locale, from)] = slashed(localeHref(locale, to));
  }
  return map;
}
