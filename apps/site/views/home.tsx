import Link from 'next/link';
import { DemoButton } from '../components/cta';
import { EvidenceChainDiagram } from '../components/diagrams';
import { LinkList, StepsDiagram } from '../components/sections';
import { ScreenFigure } from '../components/visuals';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { PUBLISHED_INDUSTRIES } from '../lib/industry-stories';
import type { ScreenId } from '../lib/screens';
import { jsonLdScript, pageMetadata, softwareApplicationJsonLd } from '../lib/seo';

export const homeMetadata = (locale: Locale) => {
  const { ui } = site(locale);
  return { ...pageMetadata({ description: ui.home.metaDescription, path: '/', locale }), title: { absolute: ui.home.metaTitle } };
};

/** The hero's screen: a real finding on a synthetic hotel deal, in the reader's language (T-214h). */
export const HOME_SCREEN = 'finding-citation' as const satisfies ScreenId;

/** Where the proof strip's facts link, in the catalog's order. */
const PROOF_LINKS = ['/industries', '/product', '/security', '/case-studies/kroger-albertsons'] as const;
/** The audience doors (T-088's pages), in the catalog's order. */
const DOOR_LINKS = ['/for/pe-firms', '/for/corp-dev', '/for/founders'] as const;

/** The page's one primary action: the Book a demo form (T-214g). */
function PrimaryAction({ locale }: { locale: Locale }) {
  return <DemoButton locale={locale} className="inline-flex items-center rounded-lg bg-navy px-5 py-3 font-bold text-white dark:ring-1 dark:ring-white/25 transition-colors hover:bg-indigo hover:text-navy" />;
}

function SampleLink({ locale }: { locale: Locale }) {
  return (
    <Link href={localeHref(locale, '/try')} className="inline-flex min-h-11 items-center font-bold text-indigo-ink underline-offset-4 hover:underline">
      {site(locale).ui.home.trySample}
    </Link>
  );
}

/**
 * The home page (T-214c, items 3, 4, 9, 12; T-214h): one message and a real product screen in the reader's language,
 * a proof strip, the evidence chain, the audience doors, the four steps as a diagram and the industries as a compact
 * list. No carousel.
 */
export function HomePage({ locale }: { locale: Locale }) {
  const { ui, industries } = site(locale);
  const words = ui.home;
  const href = (path: string) => localeHref(locale, path);
  const count = PUBLISHED_INDUSTRIES.length;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(softwareApplicationJsonLd(locale)) }} />

      <section aria-labelledby="home-title" className="bg-mist">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-14 md:py-20 lg:grid-cols-[1fr_1.2fr]">
          <div className="flex flex-col gap-5">
            <p className="text-sm font-bold uppercase tracking-widest text-indigo-ink">{words.eyebrow}</p>
            <h1 id="home-title" className="text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">
              {words.title}
            </h1>
            <p className="max-w-xl text-lg leading-relaxed text-slate-text">{words.line}</p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <PrimaryAction locale={locale} />
              <SampleLink locale={locale} />
            </div>
            <ul className="flex flex-col gap-1 text-sm text-slate-text sm:flex-row sm:flex-wrap sm:gap-x-5">
              {words.promises.map((promise) => (
                <li key={promise} className="flex items-center gap-2">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-indigo" />
                  {promise}
                </li>
              ))}
            </ul>
          </div>
          <ScreenFigure id={HOME_SCREEN} locale={locale} priority />
        </div>
      </section>

      <section aria-labelledby="proof-title" className="border-b border-foreground/10 bg-card">
        <h2 id="proof-title" className="sr-only">
          {words.proofTitle}
        </h2>
        <ul className="mx-auto grid max-w-6xl gap-6 px-6 py-10 sm:grid-cols-2 lg:grid-cols-4">
          {words.proof.map((fact, index) => (
            <li key={fact.label}>
              <Link href={href(PROOF_LINKS[index] ?? '/')} className="group flex h-full flex-col gap-1 rounded-xl p-2 hover:bg-mist">
                <span className="text-2xl font-extrabold tracking-tight">{fill(fact.figure, { count })}</span>
                <span className="text-sm text-slate-text group-hover:text-foreground">{fact.label}{'\u00a0→'}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="chain-title" className="bg-mist">
        <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
          <h2 id="chain-title" className="text-3xl font-extrabold tracking-tight">
            {words.chainTitle}
          </h2>
          <div className="mt-8">
            <EvidenceChainDiagram locale={locale} />
          </div>
        </div>
      </section>

      <section aria-labelledby="doors-title" className="bg-card">
        <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
          <h2 id="doors-title" className="text-3xl font-extrabold tracking-tight">
            {words.doorsTitle}
          </h2>
          <ul className="mt-8 grid gap-5 md:grid-cols-3">
            {words.doors.map((door, index) => (
              <li key={door.title}>
                <Link
                  href={href(DOOR_LINKS[index] ?? '/')}
                  className="flex h-full flex-col gap-3 rounded-2xl border border-foreground/10 bg-mist p-7 transition-colors hover:border-indigo"
                >
                  <h3 className="text-xl font-bold">{door.title}</h3>
                  <span className="mt-auto pt-3 text-sm font-bold text-indigo-ink">{door.link}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-6">
            <Link href={href('/rinse')} className="inline-flex min-h-6 items-center font-semibold text-indigo-ink underline-offset-4 hover:underline">
              {words.sellers}
            </Link>
          </p>
        </div>
      </section>

      <section aria-labelledby="steps-title" className="bg-navy text-white">
        <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
          <h2 id="steps-title" className="text-3xl font-extrabold tracking-tight">
            {words.stepsTitle}
          </h2>
          <div className="mt-10">
            <StepsDiagram steps={words.steps} />
          </div>
          <div className="mt-8 flex flex-wrap gap-x-8 gap-y-2">
            <Link href={href('/product')} className="inline-flex min-h-6 items-center font-bold text-indigo underline-offset-4 hover:underline">
              {words.seeHow}
            </Link>
            {/* The Check step's AI: which model does which job (T-214k). */}
            <Link href={href('/product/ai')} className="inline-flex min-h-6 items-center font-bold text-indigo underline-offset-4 hover:underline">
              {ui.aiPage.link}
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="industries-title" className="bg-card">
        <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
          <h2 id="industries-title" className="text-3xl font-extrabold tracking-tight">
            {words.industriesTitle}
          </h2>
          <div className="mt-8">
            <LinkList
              links={industries.map((industry) => ({ href: href(`/industries/${industry.slug}`), label: industry.name }))}
              more={{ href: href('/industries'), label: fill(words.allPacts, { count }) }}
            />
          </div>
        </div>
      </section>

      <section aria-labelledby="closing-title" className="bg-mist">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-6 py-16 text-center md:py-20">
          <h2 id="closing-title" className="text-3xl font-extrabold tracking-tight">
            {words.closingTitle}
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
            <PrimaryAction locale={locale} />
            <SampleLink locale={locale} />
          </div>
        </div>
      </section>
    </>
  );
}
