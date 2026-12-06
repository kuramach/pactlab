import Link from 'next/link';
import { CtaBand } from '../components/cta';
import { PageHero, Section } from '../components/page-hero';
import type { CitedFact } from '../lib/cases';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { absolute, jsonLdScript, pageMetadata } from '../lib/seo';

export function caseStudiesMetadata(locale: Locale) {
  const words = site(locale).ui.cases;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/case-studies', locale });
}

/** The case-studies index: every study in the reader's language (T-214l). */
export function CaseStudiesIndexPage({ locale }: { locale: Locale }) {
  const { content, ui, cases } = site(locale);
  const words = ui.cases;
  return (
    <>
      <PageHero
        eyebrow={words.eyebrow}
        title={words.title}
        body={words.body}
        icon="ListChecks"
        locale={locale}
        crumbs={[
          { label: ui.crumbs.home, href: '/' },
          { label: ui.crumbs.caseStudies, href: '/case-studies' },
        ]}
      />
      <Section title={words.all}>
        <ul className="grid gap-4 md:grid-cols-2">
          {cases.map((study) => (
            <li key={study.slug}>
              <Link
                href={localeHref(locale, `/case-studies/${study.slug}`)}
                className="flex h-full flex-col gap-2 rounded-2xl border border-foreground/10 p-6 hover:border-indigo hover:bg-mist"
              >
                <span className="text-sm font-bold uppercase tracking-widest text-slate-text">{fill(words.case, { number: study.number, outcome: study.outcome.label })}</span>
                <span className="text-lg font-bold">{study.title}</span>
                <span className="text-sm text-slate-text">{study.line}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}

export const caseStudyParams = () => site('en').cases.map((study) => ({ slug: study.slug }));

const findCase = (locale: Locale, slug: string) => site(locale).cases.find((study) => study.slug === slug);

export function caseStudyMetadata(locale: Locale, slug: string) {
  const study = findCase(locale, slug);
  return study ? pageMetadata({ title: study.title, description: study.description, path: `/case-studies/${study.slug}`, locale }) : {};
}

/** A cited sentence: superscript links to the numbered sources below. */
function Fact({ fact }: { fact: CitedFact }) {
  return (
    <p className="leading-relaxed text-slate-text">
      {fact.text}
      {fact.sources.map((id) => (
        <sup key={id} className="ml-0.5">
          <a href={`#source-${id}`} className="font-bold text-indigo hover:underline">
            [{id}]
          </a>
        </sup>
      ))}
    </p>
  );
}

/**
 * A case study (T-092; every language since T-214l): the deal, each lesson beside the check Pactlab runs, where it
 * stands, and the sources, listed as published.
 */
export function CaseStudyPage({ locale, slug }: { locale: Locale; slug: string }) {
  const study = findCase(locale, slug);
  if (!study) return null;
  const { content, ui } = site(locale);
  const words = ui.casePage;
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: study.title,
    description: study.description,
    url: absolute(localeHref(locale, `/case-studies/${study.slug}`)),
    publisher: { '@type': 'Organization', name: 'Pactlab', url: absolute('/') },
    citation: study.sources.map((source) => ({ '@type': 'CreativeWork', name: source.title, publisher: source.publisher, url: source.url })),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(article) }} />
      <PageHero
        eyebrow={fill(words.eyebrow, { number: study.number, outcome: study.outcome.label })}
        title={study.title}
        body={study.line}
        icon="ListChecks"
        locale={locale}
        crumbs={[
          { label: ui.crumbs.home, href: '/' },
          { label: ui.crumbs.caseStudies, href: '/case-studies' },
          { label: study.title, href: `/case-studies/${study.slug}` },
        ]}
      />
      <section className="bg-card">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 px-6 py-16">
          <h2 className="text-2xl font-extrabold tracking-tight">{words.learns}</h2>
          <p className="leading-relaxed text-slate-text">{study.lesson}</p>
          <h2 className="mt-8 text-2xl font-extrabold tracking-tight">{words.deal}</h2>
          {study.deal.map((fact) => (
            <Fact key={fact.text} fact={fact} />
          ))}
        </div>
      </section>
      <Section title={words.lessonsTitle} body={words.lessonsBody} tone="mist">
        {/* Each lesson beside its check, two columns: not a StepsDiagram (T-214l). */}
        <ol className="mt-8 flex flex-col gap-6">
          {study.defects.map((defect, index) => (
            <li key={defect.name} className="grid gap-6 rounded-2xl border border-foreground/10 bg-card p-6 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <span className="text-sm font-bold uppercase tracking-widest text-slate-text">{fill(words.lesson, { number: index + 1 })}</span>
                <h3 className="text-lg font-bold">{defect.name}</h3>
                <Fact fact={defect.record} />
              </div>
              <div className="flex flex-col gap-2 border-foreground/10 md:border-l md:pl-6">
                <span className="text-sm font-bold uppercase tracking-widest text-slate-text">{defect.phase}</span>
                <h3 className="text-lg font-bold">
                  <Link href={localeHref(locale, defect.href)} className="hover:text-indigo">
                    {defect.check}
                  </Link>
                </h3>
                <p className="leading-relaxed text-slate-text">{defect.how}</p>
              </div>
            </li>
          ))}
        </ol>
      </Section>
      <section className="bg-card">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 px-6 py-16">
          <h2 className="text-2xl font-extrabold tracking-tight">{words.standing}</h2>
          <p className="text-sm font-bold uppercase tracking-widest text-slate-text">{fill(words.asOf, { date: study.status.asOf })}</p>
          {study.status.facts.map((fact) => (
            <Fact key={fact.text} fact={fact} />
          ))}
          <h2 className="mt-8 text-2xl font-extrabold tracking-tight">{words.runTitle}</h2>
          <p className="leading-relaxed text-slate-text">
            {words.runBefore}
            <em>{study.dataset.name}</em>
            {words.runAfter}
            <a href={study.dataset.href} className="font-bold text-indigo hover:underline">
              {words.github}
            </a>
            .
          </p>
          <h2 className="mt-8 text-2xl font-extrabold tracking-tight">{words.sources}</h2>
          {locale === 'en' ? null : <p className="text-sm text-slate-text">{words.sourcesInEnglish}</p>}
          {/* The numbered sources the facts cite: not a StepsDiagram (T-214l). */}
          <ol className="flex flex-col gap-2 text-sm text-slate-text">
            {study.sources.map((source) => (
              <li key={source.id} id={`source-${source.id}`}>
                [{source.id}]{' '}
                <a href={source.url} rel="noopener" {...(locale === 'en' ? {} : { hrefLang: 'en' })} className="font-bold text-foreground hover:text-indigo hover:underline">
                  {source.title}
                </a>
                , {source.publisher}, {source.date}.
              </li>
            ))}
          </ol>
        </div>
      </section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
