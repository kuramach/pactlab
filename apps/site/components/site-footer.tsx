import Link from 'next/link';
import { siteConfig } from '../lib/config';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import { isEnglishOnlyPath, localeHref, type Locale } from '../lib/i18n/locales';
import { LEGAL_ENTITY } from '../lib/legal';
import { TRAINING_LISTED } from '../lib/training';
import { demoHref } from './cta';
import { Lockup } from './lockup';

/**
 * Every footer link is a 32 px tall target, above WCAG 2.2's 24 px minimum (2.5.8, T-214 item 19). The bottom bar
 * leaves room for the chat button, so it never sits over the last line (item 17).
 */
const TARGET = 'inline-flex min-h-8 min-w-6 items-center hover:text-white';

type FooterLink = { readonly href: string; readonly label: string };

/** The resource pages the footer lists in a group of their own, and the ones it lists under Product. */
const PRODUCT_RESOURCES = ['/connectors', '/api', '/rinse'];

/**
 * The footer in five groups (T-214 item 1, approved by Kumar 2026-12-01): Product, Industries (two columns),
 * Company, Resources and Legal. Log in and Sign up are in the top bar and on Pricing, not here.
 */
export function SiteFooter({ locale = 'en' }: { locale?: Locale }) {
  const { demoAvailable } = siteConfig();
  const { content, ui, modules, industries, segments } = site(locale);
  const words = ui.footer;
  const href = (path: string) => localeHref(locale, path);
  // A page kept in English (the API reference) carries the "English" marker from a translation (T-214l).
  const marked = (path: string, label: string) => (locale !== 'en' && isEnglishOnlyPath(path) ? fill(ui.shell.englishOnlyLink, { label }) : label);
  const resource = (path: string): FooterLink[] => content.resources.filter((page) => page.href === path).map((page) => ({ href: href(page.href), label: marked(page.href, page.label) }));
  const groups: readonly { title: string; links: readonly FooterLink[]; wide?: boolean }[] = [
    {
      title: words.product,
      links: [
        { href: href('/product'), label: words.overview },
        { href: href('/product/ai'), label: words.aiRouting },
        ...modules.map((m) => ({ href: href(`/product/${m.slug}`), label: m.name })),
        ...PRODUCT_RESOURCES.flatMap(resource),
      ],
    },
    { title: words.industries, links: industries.map((i) => ({ href: href(`/industries/${i.slug}`), label: i.name })), wide: true },
    {
      title: words.company,
      links: [
        { href: href('/about'), label: words.about },
        { href: href('/about/story'), label: words.story },
        { href: href('/resellers'), label: words.resellers },
        ...(demoAvailable ? [{ href: demoHref(locale), label: ui.cta.bookDemo }] : []),
      ],
    },
    {
      title: words.resources,
      links: [
        ...resource('/try'),
        // The audience pages (T-088), published with the navigation (item 22); in every language since T-214l.
        ...segments.map((page) => ({ href: href(`/for/${page.slug}`), label: page.eyebrow })),
        ...resource('/case-studies'),
        ...resource('/guides'),
        ...resource('/faq'),
        { href: href('/compare/valuation-software'), label: words.compare },
        { href: href('/compare/datasite'), label: words.compareDatasite },
        { href: href('/compare/excel-and-copilot'), label: words.compareExcel },
        // The Academy, once it is listed (T-185).
        ...(TRAINING_LISTED ? [{ href: href('/training'), label: words.academy }] : []),
      ],
    },
    {
      title: words.legal,
      links: [
        { href: href('/privacy'), label: words.privacy },
        { href: href('/terms'), label: words.terms },
        { href: href('/security'), label: words.security },
      ],
    },
  ];
  return (
    <footer className="bg-navy text-white/75 hyphens-auto">
      <div className="mx-auto grid max-w-7xl gap-10 px-6 py-14 md:grid-cols-2 lg:grid-cols-[0.9fr_1.1fr_1.8fr_1fr_1.1fr_1fr]">
        <div className="flex flex-col gap-4">
          <Lockup tone="onDark" size="sm" withTagline tagline={content.tagline} />
          <p className="max-w-xs text-sm">{words.blurb}</p>
        </div>
        {groups.map((group) => (
          <nav key={group.title} aria-label={group.title} className="flex flex-col text-sm">
            <p className="font-bold text-white">{group.title}</p>
            <ul className={group.wide ? 'columns-2 gap-x-6' : 'flex flex-col'}>
              {group.links.map((link) => (
                <li key={`${link.href}:${link.label}`} className="break-inside-avoid">
                  {link.href.startsWith('/') ? (
                    <Link href={link.href} className={TARGET}>
                      {link.label}
                    </Link>
                  ) : (
                    <a href={link.href} className={TARGET}>
                      {link.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 pb-20 pt-6 text-xs min-[1600px]:pb-6">
          <p>© {new Date().getFullYear()} {LEGAL_ENTITY}</p>
        </div>
      </div>
    </footer>
  );
}
