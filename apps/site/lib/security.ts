import { site } from './i18n/catalog';
import { isEnglishOnlyPath, localeHref, type Locale } from './i18n/locales';
import { absolute } from './seo';

/**
 * The security facts as plain text, as the copy button writes them: absolute links, so they still work in a questionnaire.
 * In the reader's language (T-214f2); a link to an English-only page stays English.
 */
export const securityFactsText = (locale: Locale = 'en') =>
  site(locale)
    .content.security.facts.map((fact) => `${fact.label}: ${fact.value}${'link' in fact ? ` ${fact.link.label}: ${absolute(isEnglishOnlyPath(fact.link.href) ? fact.link.href : localeHref(locale, fact.link.href))}` : ''}`)
    .join('\n');
