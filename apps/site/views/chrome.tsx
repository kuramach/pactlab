import type { ComponentProps } from 'react';
import { demoHref } from '../components/cta';
import type { Menus, SiteHeader } from '../components/site-header';
import { siteConfig } from '../lib/config';
import { industryArt, RESOURCES_MENU } from '../lib/content';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import { isEnglishOnlyPath, PUBLISHED_LOCALES, TRANSLATED_LOCALES, type Locale, type TranslatedLocale } from '../lib/i18n/locales';

/**
 * The page chrome's props, in one language (split from the shell, which loads the web font, so tests can render the
 * header beside every page: i18n/links.test.ts).
 */
/** "This page is available in English only.", in each translation. */
export const englishOnlyNotes = () => Object.fromEntries(TRANSLATED_LOCALES.map((locale) => [locale, site(locale).ui.shell.englishOnlyNote])) as Record<TranslatedLocale, string>;

/** The menus, in the page's language. Hrefs are English paths; the header prefixes them. */
export function menus(locale: Locale): Menus {
  const { content, ui, modules, industries } = site(locale);
  return {
    '/product': {
      title: content.nav.find((item) => item.href === '/product')?.label ?? ui.footer.product,
      items: [
        // How Pactlab routes AI (T-214k), first: it explains every module's AI.
        { href: '/product/ai', label: ui.footer.aiRouting, detail: ui.aiPage.body, icon: 'Layers' },
        ...modules.map((module) => ({ href: `/product/${module.slug}`, label: module.name, detail: module.summary, icon: module.icon })),
      ],
    },
    '/industries': {
      title: content.nav.find((item) => item.href === '/industries')?.label ?? ui.footer.industries,
      items: industries.map((industry) => ({
        href: `/industries/${industry.slug}`,
        label: industry.name,
        detail: industry.status === 'AVAILABLE' ? ui.shell.fullPack : ui.shell.industryPack,
        icon: industry.icon,
        image: industryArt(industry.slug),
      })),
    },
    [RESOURCES_MENU]: {
      title: content.nav.find((item) => item.href === RESOURCES_MENU)?.label ?? ui.footer.resources,
      // A page kept in English (the API reference) carries the "English" marker from a translation (T-214l).
      items: content.resources.map((page) => ({
        href: page.href,
        label: locale !== 'en' && isEnglishOnlyPath(page.href) ? fill(ui.shell.englishOnlyLink, { label: page.label }) : page.label,
        detail: page.detail,
        icon: page.icon,
      })),
      hub: false,
    },
  };
}

/** The header for one language: the announcement, the menus, the language switcher and the actions. */
export function headerProps(locale: Locale): ComponentProps<typeof SiteHeader> {
  const { loginUrl, demoAvailable } = siteConfig();
  const { content, ui } = site(locale);
  return {
    loginUrl,
    demo: demoAvailable ? { href: demoHref(locale), label: ui.cta.bookDemo } : null,
    locale,
    words: ui.shell,
    nav: content.nav,
    menus: menus(locale),
    announcement: content.announcement,
    tagline: content.tagline,
    languages: PUBLISHED_LOCALES,
  };
}
