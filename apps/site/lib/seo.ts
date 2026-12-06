import type { Metadata } from 'next';
import { TRY_PACKS } from './try';
import { aiRoutingSummary } from './ai-routing';
import { DESCRIPTOR, INDUSTRY_CORE, MODULES, PILOT, PLANS, PRICING, TAGLINE, SECURITY } from './content';
import { COMPARISONS, FAQS, GUIDES } from './answers';
import { API_ORIGIN, API_PAGE } from './api-docs';
import { CASE_STUDIES } from './cases';
import { connectorGroups } from './connectors';
import { INDUSTRY_STORIES, PUBLISHED_INDUSTRIES } from './industry-stories';
import { PRICE_BOOKS } from './price-books';
import { SEGMENT_PAGES, SEGMENT_ROUTES } from './segments';
import { site } from './i18n/catalog';
import { isPublished, TRAINING_LISTED, TRAINING_PAGE, TRAINING_SERIES } from './training';
import { HTML_LANG, isLocalizedPath, LOCALE_NAMES, isPublishedLocale, localeHref, OG_LOCALE, PUBLISHED_LOCALES, type Locale } from './i18n/locales';

/**
 * Machine-readable surfaces for search engines and AI assistants (T-085
 * Part 1): page metadata, the route list behind the sitemap, robots rules,
 * llms.txt and schema.org JSON-LD. Everything is built from the site's own
 * content, so it cannot drift from the pages.
 */
export const SITE_URL = 'https://pactlab.ai';

/** Absolute URL for a site path, with the trailing slash the static export serves. */
export const absolute = (path: string) => new URL(path === '/' ? '/' : `${path.replace(/\/$/, '')}/`, SITE_URL).toString();

/** Every page on the site, in navigation order. */
export const SITE_ROUTES: readonly string[] = [
  '/',
  '/product',
  '/product/ai',
  ...MODULES.map((module) => `/product/${module.slug}`),
  '/industries',
  ...PUBLISHED_INDUSTRIES.map((industry) => `/industries/${industry.slug}`),
  '/rinse',
  '/connectors',
  '/guides',
  ...GUIDES.map((guide) => `/guides/${guide.slug}`),
  '/case-studies',
  ...CASE_STUDIES.map((study) => `/case-studies/${study.slug}`),
  '/faq',
  ...FAQS.map((page) => `/faq/${page.slug}`),
  ...COMPARISONS.map((comparison) => `/compare/${comparison.slug}`),
  '/security',
  '/api',
  '/pricing',
  '/try',
  ...TRY_PACKS.map((pack) => `/try/${pack.slug}`),
  '/training',
  '/demo',
  // The audience pages (T-088), published with the navigation (T-214 item 22).
  ...SEGMENT_ROUTES,
  '/resellers',
  '/about',
  '/about/story',
  '/privacy',
  '/terms',
];

/** Pages that exist but are kept out of the sitemap and llms.txt (and carry noindex) for now. */
export const UNLISTED_ROUTES: readonly string[] = TRAINING_LISTED ? [] : ['/training'];

/**
 * AI crawlers named explicitly so the intent is unambiguous: the marketing
 * site wants to be read and cited by assistants (OpenAI, Anthropic,
 * Perplexity, Google, Common Crawl, Apple, Meta, Amazon).
 */
export const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-User',
  'Claude-SearchBot',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'CCBot',
  'Applebot-Extended',
  'meta-externalagent',
  'Amazonbot',
] as const;

/**
 * hreflang for a page (T-171): every published language it exists in, plus
 * x-default (English). Search engines index from these links; country
 * detection never decides what is canonical.
 */
export function languageAlternates(path: string): Record<string, string> | undefined {
  if (!isLocalizedPath(path)) return undefined;
  const languages: Record<string, string> = {};
  for (const locale of PUBLISHED_LOCALES) languages[HTML_LANG[locale]] = absolute(localeHref(locale, path));
  if (Object.keys(languages).length < 2) return undefined;
  return { ...languages, 'x-default': absolute(path) };
}

/** What search shows of a title (T-214 item 11): about 60 characters, " · Pactlab" included. */
export const TITLE_MAX = 60;
/** What search shows of a description: about 155 characters. */
export const DESCRIPTION_MAX = 155;

/** The page title when it fits a search result with " · Pactlab", else the shorter one. */
export const shortTitle = (title: string, shorter: string) => (`${title} · Pactlab`.length <= TITLE_MAX ? title : shorter);

/** Title, description, canonical URL, hreflang and OpenGraph for one page, in one language. */
export function pageMetadata({
  title,
  description,
  path,
  image,
  locale = 'en',
}: {
  title?: string;
  description: string;
  /** The page's English (unprefixed) path. */
  path: string;
  image?: { url: string; alt: string };
  locale?: Locale;
}): Metadata {
  const url = absolute(localeHref(locale, path));
  const languages = isPublishedLocale(locale) ? languageAlternates(path) : undefined;
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: url, ...(languages ? { languages } : {}) },
    // A translation awaiting its native review is reachable by URL only, never indexed.
    ...(isPublishedLocale(locale) ? {} : { robots: { index: false, follow: false } }),
    openGraph: {
      title: title ? `${title} · Pactlab` : `Pactlab — ${site(locale).content.tagline}`,
      description,
      url,
      siteName: 'Pactlab',
      type: 'website',
      locale: OG_LOCALE[locale],
      images: [image ?? { url: '/brand/icon-512.png', width: 512, height: 512, alt: 'Pactlab' }],
    },
  };
}

export const organizationJsonLd = (locale: Locale = 'en') => ({
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Pactlab',
  url: SITE_URL,
  logo: absolute('/brand/pactlab-logo.svg').replace(/\/$/, ''),
  slogan: locale === 'en' ? TAGLINE : site(locale).content.tagline,
  description: site(locale).ui.home.line,
});

export const softwareApplicationJsonLd = (locale: Locale = 'en') => {
  const { content, modules, ui } = locale === 'en' ? { content: { descriptor: DESCRIPTOR }, modules: MODULES, ui: site('en').ui } : site(locale);
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Pactlab',
    url: SITE_URL,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: content.descriptor,
    operatingSystem: 'Web',
    inLanguage: HTML_LANG[locale],
    description: ui.home.line,
    featureList: modules.map((module) => `${module.name}: ${module.summary}`),
  };
};

export const faqPageJsonLd = (faq: readonly { readonly q: string; readonly a: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faq.map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
});

/**
 * The public plans as schema.org offers (ADR 0025), every figure from the price book (T-214 item 5): one deal
 * in each market's own book and currency, from its fixed fee, then Team in each book at its commitment. Only
 * these two are offers (T-215b): Firm and Enterprise are talk to us, with no figure to publish.
 */
export const offerCatalogJsonLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'OfferCatalog',
  name: 'Pactlab plans',
  url: absolute('/pricing'),
  itemListElement: [
    ...PRICE_BOOKS.books.map((book) => ({
      '@type': 'Offer',
      name: `One deal (${book.market})`,
      description: `One deal, priced in the ${book.market} book: the fixed fee plus basis points on enterprise value in declining bands, the variable capped at ${book.variableCap} ${book.currency}.`,
      priceSpecification: { '@type': 'PriceSpecification', minPrice: book.fixedFee, maxPrice: addAmounts(book.fixedFee, book.variableCap), priceCurrency: book.currency },
      price: book.fixedFee,
      priceCurrency: book.currency,
      eligibleRegion: book.market,
    })),
    // Team (T-215): priced in every market's book, so one offer per market at its prepaid commitment.
    ...PLANS.filter((plan) => plan.bookPlan !== undefined).flatMap((plan) =>
      PRICE_BOOKS.books.flatMap((book) => {
        const terms = book.plans?.find((entry) => entry.plan === plan.bookPlan);
        return terms
          ? [{
              '@type': 'Offer',
              name: `${plan.name} (${book.market})`,
              description: `${plan.audience}. ${terms.fixedDiscountPct}% off every deal in the ${book.market} book, with a ${terms.includedPacts}-deal yearly commitment prepaid as credit.`,
              price: terms.prepaidAmount,
              priceCurrency: book.currency,
              eligibleRegion: book.market,
            }]
          : [];
      }),
    ),
  ],
});

/** Two non-negative decimal amounts added exactly (no floating point for money). */
function addAmounts(a: string, b: string): string {
  const scale = Math.max(a.split('.')[1]?.length ?? 0, b.split('.')[1]?.length ?? 0);
  const scaled = (value: string) => BigInt(value.replace('.', '') + '0'.repeat(scale - (value.split('.')[1]?.length ?? 0)));
  const sum = (scaled(a) + scaled(b)).toString().padStart(scale + 1, '0');
  return scale === 0 ? sum : `${sum.slice(0, -scale)}.${sum.slice(-scale)}`;
}

/** JSON for a <script type="application/ld+json">, with "<" escaped so content can never close the tag. */
export const jsonLdScript = (data: object) => JSON.stringify(data).replace(/</g, '\\u003c');

/** The published translations of a page, for llms.txt: the same languages hreflang lists, so neither runs ahead of native review. */
function translationsNote(path: string): string {
  const translated = PUBLISHED_LOCALES.filter((locale) => locale !== 'en');
  return translated.length ? ` Also in ${translated.map((locale) => `${LOCALE_NAMES[locale]} (${absolute(localeHref(locale, path))})`).join(', ')}.` : '';
}

/** /llms.txt (llmstxt.org): what Pactlab is, in plain Markdown, with links to every page. */
export function llmsText(): string {
  const lines = [
    '# Pactlab',
    '',
    // The positioning first (T-120): who it is for and that it runs the whole deal.
    `> ${site('en').ui.home.line} ${TAGLINE}`,
    '',
    'Pactlab serves private equity firms, corporate development teams and their advisors running a deal from first look to close, and founders preparing a raise (Venture Raise) who want to see what an investor will find first. ' +
      'It runs one decision loop: source evidence, reviewable findings with citations, explicit assumptions, valuation scenarios, proposed deal terms. ' +
      'Calculations are deterministic and every finding is accepted or rejected by a named person.',
    '',
    '## Product modules',
    '',
    `- [How Pactlab works](${absolute('/product')}): four steps from source evidence to deal terms, with a person deciding every step that matters, and the nine modules.`,
    `- [How Pactlab routes AI](${absolute('/product/ai')}): ${aiRoutingSummary()}${translationsNote('/product/ai')}`,
    ...MODULES.map((module) => `- [${module.name}](${absolute(`/product/${module.slug}`)}): ${module.summary}${translationsNote(`/product/${module.slug}`)}`),
    '',
    '## Industries',
    '',
    `${INDUSTRY_CORE.body}`,
    '',
    ...PUBLISHED_INDUSTRIES.map((industry) => {
      const story = INDUSTRY_STORIES[industry.slug];
      return `- [${industry.name}](${absolute(`/industries/${industry.slug}`)}): ${story?.subhead ?? industry.summary}`;
    }),
    '',
    '## Connectors',
    '',
    `Every system Pactlab reads evidence from (${absolute('/connectors')}), by category. Live: on today; synthetic: built, live access pending at the provider; file import: the provider's standard export.`,
    '',
    ...connectorGroups('en').map((group) => `- ${group.title}: ${group.body} ${group.rows.map((row) => `${row.name} (${site('en').ui.connectors.statuses[row.status].toLowerCase()})`).join(', ')}.`),
    '',
    '## Guides',
    '',
    ...GUIDES.map((guide) => `- [${guide.title}](${absolute(`/guides/${guide.slug}`)}): ${guide.description}`),
    '',
    '## Case studies',
    '',
    'What Pactlab learns from good and bad deal outcomes, and how each lesson becomes a check that protects future deals.',
    '',
    ...CASE_STUDIES.map((study) => `- [${study.title}](${absolute(`/case-studies/${study.slug}`)}): ${study.description}${translationsNote(`/case-studies/${study.slug}`)}`),
    '',
    '## Questions and answers',
    '',
    ...FAQS.map((page) => `- [${page.title}](${absolute(`/faq/${page.slug}`)}): ${page.description}`),
    ...COMPARISONS.map((comparison) => `- [${comparison.title}](${absolute(`/compare/${comparison.slug}`)}): ${comparison.description}`),
    '',
    '## More',
    '',
    `- [Security](${absolute('/security')}): ${SECURITY.intro}${translationsNote('/security')}`,
    `- [API and MCP server](${absolute('/api')}): ${API_PAGE.metaDescription} Per-person OAuth (device flow or authorization code with PKCE), no shared keys; reference at ${API_ORIGIN}/v1/openapi.json.`,
    `- [Try it with synthetic data](${absolute('/try')}): pick a deal (${TRY_PACKS.map((pack) => pack.name).join(', ')}), download a synthetic data room and extracts, and follow the steps.${translationsNote('/try')}`,
    `- [Pricing](${absolute('/pricing')}): ${PRICING.title} ${PLANS.map((plan) => `${plan.name}: ${plan.price ? `${plan.price} ${plan.cadence}` : 'talk to us'}`).join('; ')}. Counterparty guests are free.${translationsNote('/pricing')}`,
    ...(TRAINING_LISTED
      ? [`- [${TRAINING_PAGE.title}](${absolute('/training')}): ${TRAINING_PAGE.description} Published: ${TRAINING_SERIES.entries.filter(isPublished).map((entry) => entry.title).join('; ') || 'none yet'}.`]
      : []),
    `- [Book a demo](${absolute('/demo')}): a short form (work email, name, company, buying, selling or advising, industry); Pactlab replies by email. ${PILOT.body}`,
    ...SEGMENT_PAGES.map((page) => `- [${page.eyebrow}](${absolute(`/for/${page.slug}`)}): ${page.description}${translationsNote(`/for/${page.slug}`)}`),
    `- [Partner program](${absolute('/resellers')}): advisory firms, consultants and ecosystem partners resell Pactlab with demo access, co-marketing and a partner portal; apply on the page.`,
    `- [About](${absolute('/about')}): why the company is called Pactlab, its story and its vision.`,
    '',
  ];
  return lines.join('\n');
}

export interface Crumb {
  readonly label: string;
  readonly href: string;
}

export const breadcrumbJsonLd = (crumbs: readonly Crumb[]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, name: crumb.label, item: absolute(crumb.href) })),
});
