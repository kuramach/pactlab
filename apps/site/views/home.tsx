import Link from 'next/link';
import { PilotRequest } from '../components/pilot-request';
import { siteConfig } from '../lib/config';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import { HTML_LANG, localeHref, type Locale } from '../lib/i18n/locales';
import { PUBLISHED_INDUSTRIES } from '../lib/industry-stories';
import { jsonLdScript, pageMetadata, softwareApplicationJsonLd } from '../lib/seo';

export const homeMetadata = (locale: Locale) => {
  const { ui } = site(locale);
  return { ...pageMetadata({ description: ui.home.metaDescription, path: '/', locale }), title: { absolute: ui.home.metaTitle } };
};

/** A real product screen on synthetic data (the T-213 capture of the hotel demo), cropped, never retouched. */
export const HOME_SCREEN = { src: '/product/hotel-finding.webp', width: 784, height: 252 } as const;

/** Where the proof strip's facts link, in the catalog's order. */
const PROOF_LINKS = ['/industries', '/how-it-works', '/trust', '/case-studies/kroger-albertsons'] as const;
/** The audience doors (T-088's pages), in the catalog's order. */
const DOOR_LINKS = ['/for/pe-firms', '/for/corp-dev', '/for/founders'] as const;

/** The page's one primary action: the pilot request, with the visitor's country pre-filled (T-171). */
function PrimaryAction({ locale }: { locale: Locale }) {
  const { contactHref } = siteConfig();
  const { ui } = site(locale);
  if (!contactHref) return null;
  return (
    <PilotRequest
      href={contactHref}
      className="inline-flex items-center rounded-lg bg-navy px-5 py-3 font-bold text-white transition-colors hover:bg-indigo hover:text-navy"
      label={ui.cta.requestPilot}
      countryLabel={ui.cta.country}
      language={HTML_LANG[locale]}
    />
  );
}

function SampleLink({ locale }: { locale: Locale }) {
  return (
    <Link href={localeHref(locale, '/try')} className="inline-flex min-h-11 items-center font-bold text-indigo-ink underline-offset-4 hover:underline">
      {site(locale).ui.home.trySample}
    </Link>
  );
}

/**
 * The home page (T-214c, items 3, 4, 9, 12): one message and a real product screen, a proof strip,
 * the audience doors, the four steps and the industries as a compact list. No carousel.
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
          <figure className="flex flex-col gap-3">
            <div className="overflow-hidden rounded-2xl border border-navy/10 bg-white shadow-xl shadow-navy/10">
              <div aria-hidden="true" className="flex gap-1.5 bg-navy px-4 py-3">
                <span className="h-2.5 w-2.5 rounded-full bg-white/40" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/40" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/40" />
              </div>
              <img
                src={HOME_SCREEN.src}
                alt={words.screenAlt}
                width={HOME_SCREEN.width}
                height={HOME_SCREEN.height}
                fetchPriority="high"
                className="h-auto w-full"
              />
            </div>
            <figcaption className="text-sm text-slate-text">{words.screenCaption}</figcaption>
          </figure>
        </div>
      </section>

      <section aria-labelledby="proof-title" className="border-b border-navy/10 bg-white">
        <h2 id="proof-title" className="sr-only">
          {words.proofTitle}
        </h2>
        <ul className="mx-auto grid max-w-6xl gap-6 px-6 py-10 sm:grid-cols-2 lg:grid-cols-4">
          {words.proof.map((fact, index) => (
            <li key={fact.label}>
              <Link href={href(PROOF_LINKS[index] ?? '/')} className="group flex h-full flex-col gap-1 rounded-xl p-2 hover:bg-mist">
                <span className="text-2xl font-extrabold tracking-tight">{fill(fact.figure, { count })}</span>
                <span className="text-sm text-slate-text group-hover:text-navy">{fact.label}{'\u00a0→'}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="doors-title" className="bg-white">
        <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
          <h2 id="doors-title" className="text-3xl font-extrabold tracking-tight">
            {words.doorsTitle}
          </h2>
          <ul className="mt-8 grid gap-5 md:grid-cols-3">
            {words.doors.map((door, index) => (
              <li key={door.title}>
                <Link
                  href={href(DOOR_LINKS[index] ?? '/')}
                  className="flex h-full flex-col gap-3 rounded-2xl border border-navy/10 bg-mist p-7 transition-colors hover:border-indigo"
                >
                  <h3 className="text-xl font-bold">{door.title}</h3>
                  <p className="leading-relaxed text-slate-text">{door.body}</p>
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
          <ol className="mt-10 grid gap-5 md:grid-cols-4">
            {words.steps.map((step, index) => (
              <li key={step.title} className="flex flex-col gap-2 rounded-2xl border border-indigo/60 bg-white/5 p-6">
                <span className="font-extrabold">
                  <span className="mr-2 text-indigo">{index + 1}</span>
                  {step.title}
                </span>
                <span className="leading-relaxed text-white/80">{step.body}</span>
              </li>
            ))}
          </ol>
          <Link href={href('/how-it-works')} className="mt-8 inline-flex min-h-6 items-center font-bold text-indigo underline-offset-4 hover:underline">
            {words.seeHow}
          </Link>
        </div>
      </section>

      <section aria-labelledby="industries-title" className="bg-white">
        <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
          <h2 id="industries-title" className="text-3xl font-extrabold tracking-tight">
            {words.industriesTitle}
          </h2>
          <ul className="mt-8 grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
            {industries.map((industry) => (
              <li key={industry.slug}>
                <Link href={href(`/industries/${industry.slug}`)} className="inline-flex min-h-8 items-center font-semibold hover:text-indigo-ink hover:underline">
                  {industry.name}
                </Link>
              </li>
            ))}
            <li>
              <Link href={href('/industries')} className="inline-flex min-h-8 items-center font-bold text-indigo-ink hover:underline">
                {fill(words.allPacts, { count })} →
              </Link>
            </li>
          </ul>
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
