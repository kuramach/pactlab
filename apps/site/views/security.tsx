import Link from 'next/link';
import { CopyFacts } from '../components/copy-facts';
import { CtaBand } from '../components/cta';
import { TrustLadderDiagram } from '../components/diagrams';
import { PageHero, Section } from '../components/page-hero';
import { FactTable } from '../components/sections';
import { ScreenFigure } from '../components/visuals';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { securityFactsText } from '../lib/security';
import { pageMetadata } from '../lib/seo';

export function securityMetadata(locale: Locale) {
  const words = site(locale).content.security;
  return pageMetadata({ title: words.eyebrow, description: words.intro, path: '/security', locale });
}

/**
 * Security (T-214 item 13; every language since T-214f2): the hero, one facts table a reviewer can copy, and the
 * closing band. Show, then say (T-214h): a verified source beside the promise, and the trust ladder before the facts.
 */
export function SecurityPage({ locale }: { locale: Locale }) {
  const { content, ui } = site(locale);
  const words = content.security;
  // A fact's link goes to the page in this language where one exists (the privacy policy is English only).
  const rows = words.facts.map((fact) => ('link' in fact ? { ...fact, link: { ...fact.link, href: localeHref(locale, fact.link.href) } } : fact));
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.intro} icon="Lock" locale={locale} visual={<ScreenFigure id="trust-badge" locale={locale} tone="dark" priority />} />
      <Section title={words.ladderTitle} body={words.ladderBody}>
        <TrustLadderDiagram locale={locale} />
      </Section>
      <Section title={words.factsTitle} body={words.factsBody} tone="mist">
        <FactTable columns={words.columns} rows={rows} caption={words.factsTitle} />
        <div className="mt-6">
          <CopyFacts text={securityFactsText(locale)} label={words.copyLabel} copied={words.copiedLabel} />
        </div>
        {/* Which model does which job, and where it runs (T-214k). */}
        <p className="mt-6">
          <Link href={localeHref(locale, '/product/ai')} className="inline-flex min-h-6 items-center font-bold text-indigo-ink underline-offset-4 hover:underline">
            {ui.aiPage.link}
          </Link>
        </p>
      </Section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
