import Link from 'next/link';
import { Breadcrumbs } from '../components/breadcrumbs';
import { CtaBand, DemoButton } from '../components/cta';
import { Icon } from '../components/icon';
import { PageHero, Section } from '../components/page-hero';
import { ExampleFinding, FactTable, Questions } from '../components/sections';
import { ScreenFigure } from '../components/visuals';
import { industryArt, industryIcon } from '../lib/content';
import { landedLensesFor } from '../lib/lenses';
import { industryScreen } from '../lib/screens';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { faqPageJsonLd, jsonLdScript, pageMetadata, shortTitle } from '../lib/seo';
import { findTryPack } from '../lib/try';

/** The checks table's rows: the screen and the example carry the rest (T-214h cut it from six). */
const MAX_CHECKS = 4;

export function industriesMetadata(locale: Locale) {
  const words = site(locale).ui.industries;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/industries', locale });
}

export function IndustriesPage({ locale }: { locale: Locale }) {
  const { content, ui, industries, stories } = site(locale);
  const words = ui.industries;
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} locale={locale} />
      {/* A compact list with small icons (T-214d, item 12): the long cards and their 640 px art left the index. */}
      <Section title={words.where}>
        <ul className="grid gap-x-8 gap-y-2 md:grid-cols-2">
          {industries.map((industry) => (
            <li key={industry.slug}>
              <Link
                href={localeHref(locale, `/industries/${industry.slug}`)}
                className="group flex min-h-11 items-center gap-4 rounded-xl p-3 hover:bg-mist"
              >
                <img src={industryIcon(industry.slug)} alt="" width={48} height={48} loading="lazy" className="h-12 w-12 shrink-0 rounded-lg bg-mist" />
                <span className="flex flex-col">
                  <span className="font-bold group-hover:text-indigo-ink">{industry.name}</span>
                  <span className="text-sm text-slate-text">{stories[industry.slug]?.headline}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}

export const industryParams = () => site('en').industries.map((industry) => ({ slug: industry.slug }));
const findIndustry = (locale: Locale, slug: string) => {
  const { industries, stories } = site(locale);
  const industry = industries.find((entry) => entry.slug === slug);
  const story = industry ? stories[industry.slug] : undefined;
  return industry && story ? { industry, story } : undefined;
};

export function industryMetadata(locale: Locale, slug: string) {
  const found = findIndustry(locale, slug);
  if (!found) return {};
  const { ui } = site(locale);
  const { industry } = found;
  return pageMetadata({
    title: shortTitle(fill(ui.industry.metaTitle, { name: industry.name }), industry.name),
    // The one-line summary, not the subhead: search shows about 155 characters (T-214 item 11).
    description: industry.summary,
    path: `/industries/${industry.slug}`,
    image: { url: industryArt(industry.slug), alt: fill(ui.industries.illustration, { name: industry.name }) },
    locale,
  });
}

/**
 * One industry (T-214d, item 8): five sections, about 450 words. The hero with a real product screen where one exists,
 * what Pactlab checks as one table, one example finding, how it reaches the price, and the questions, collapsed.
 */
export function IndustryPage({ locale, slug }: { locale: Locale; slug: string }) {
  const found = findIndustry(locale, slug);
  if (!found) return null;
  const { content, ui } = site(locale);
  const words = ui.industry;
  const { industry, story } = found;
  const href = (path: string) => localeHref(locale, path);
  const planned = industry.status === 'PLANNED';
  const screen = industryScreen(industry.slug);
  const sample = findTryPack(industry.slug);
  const checks = [...industry.adds, ...industry.transfers].slice(0, MAX_CHECKS);
  const example = story.findings[0];
  const lenses = planned ? [] : landedLensesFor(industry.slug);
  const pricing = story.walkthrough.find((entry) => entry.step === 'Valuation');

  return (
    <>
      <section className="bg-navy text-white">
        <div className={`mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 md:py-20 ${screen ? 'lg:grid-cols-[1fr_1.1fr]' : ''}`}>
          <div className="flex flex-col gap-6">
            <Breadcrumbs
              tone="dark"
              locale={locale}
              crumbs={[
                { label: ui.crumbs.home, href: '/' },
                { label: ui.crumbs.industries, href: '/industries' },
                { label: industry.name, href: `/industries/${industry.slug}` },
              ]}
            />
            <p className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-indigo">
              <Icon name={industry.icon} className="h-4 w-4" />
              {fill(words.eyebrow, { name: industry.name })}
            </p>
            <h1 className="max-w-3xl text-4xl font-extrabold leading-[1.08] tracking-tight md:text-5xl">{story.headline}</h1>
            <p className="max-w-2xl text-lg leading-relaxed text-white/85">{story.subhead}</p>
            {planned ? <p className="max-w-md text-sm text-white/70">{content.plannedNote}</p> : null}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <DemoButton locale={locale} label={planned ? ui.cta.designPartner : ui.cta.bookDemo} />
              {sample && !planned ? (
                <Link href={localeHref(locale, `/try/${sample.slug}`)} className="inline-flex min-h-11 items-center font-bold text-indigo underline-offset-4 hover:underline">
                  {words.trySample}
                </Link>
              ) : null}
            </div>
          </div>
          {screen ? <ScreenFigure id={screen} locale={locale} tone="dark" priority name={industry.name} /> : null}
        </div>
      </section>

      <Section title={words.checksTitle} body={industry.dealShape}>
        <FactTable
          columns={[words.checkColumn, words.doesColumn]}
          rows={checks.map((check) => ({ label: check.title, value: check.body }))}
        />
        <p className="mt-4 text-sm text-slate-text">{words.checksNote}</p>
        {industry.slug === 'multifamily' ? (
          <p className="mt-3 text-sm text-slate-text">
            {words.connectorsLine}{' '}
            <Link href={href('/connectors')} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
              {words.connectorsLink}
            </Link>
          </p>
        ) : null}
        {/* T-261: the registry's own introductions, English until the registry's help is translated (ADR 0083). Inside the
            checks section, so an industry page keeps its five sections (T-214d) however many lenses land. */}
        {lenses.length ? (
          <div className="mt-8 flex flex-col gap-3">
            <h3 className="text-lg font-bold">{words.lensesTitle}</h3>
            <p className="text-slate-text">{words.lensesBody}</p>
            <ul className="flex flex-col gap-4">
              {lenses.map((lens) => (
                <li key={lens.id} lang="en" className="flex flex-col gap-1">
                  <span className="font-bold">{lens.title}</span>
                  <span className="text-slate-text">{lens.introduction}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Section>

      {example ? (
        <Section title={words.exampleTitle} body={words.exampleBody} tone="navy">
          <ExampleFinding
            title={example.title}
            evidence={example.evidence}
            term={example.term}
            high={example.severity === 'High'}
            words={{ label: words.example, severity: words.severityLabel[example.severity], restsOn: words.restsOn, becomes: words.becomes }}
          />
        </Section>
      ) : null}

      {pricing ? <Section title={words.priceTitle} body={pricing.text} tone="mist" /> : null}

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPageJsonLd(story.faq)) }} />
      <Section title={words.buyersAsk}>
        <Questions items={story.faq} />
        <Link href={href('/industries')} className="mt-8 inline-flex min-h-11 items-center font-semibold text-indigo-ink underline-offset-4 hover:underline">
          {words.allIndustries}
        </Link>
      </Section>

      <CtaBand
        title={planned ? fill(words.buyingIn, { name: industry.name }) : content.pilot.title}
        body={planned ? words.designPartners : content.pilot.body}
        locale={locale}
        {...(planned ? { label: ui.cta.designPartner } : {})}
      />
    </>
  );
}
