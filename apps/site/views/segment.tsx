import Link from 'next/link';
import { FeatureGrid } from '../components/features';
import { GuideForm } from '../components/guide-form';
import { Icon } from '../components/icon';
import { PageHero, Section } from '../components/page-hero';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { pageMetadata } from '../lib/seo';

export const segmentParams = () => site('en').segments.map((page) => ({ slug: page.slug }));

const findSegment = (locale: Locale, slug: string) => site(locale).segments.find((page) => page.slug === slug);

export function segmentMetadata(locale: Locale, slug: string) {
  const page = findSegment(locale, slug);
  // Published with the navigation (T-214 item 22): in the sitemap, llms.txt and the footer, and indexed.
  return page ? pageMetadata({ title: page.eyebrow, description: page.description, path: `/for/${page.slug}`, locale }) : {};
}

/** An audience page (T-088; every language since T-214l): the pain, the product truths that answer it, one action, the price, the guide. */
export function SegmentPage({ locale, slug }: { locale: Locale; slug: string }) {
  const page = findSegment(locale, slug);
  if (!page) return null;
  const words = site(locale).ui.segmentPage;
  const href = (path: string) => localeHref(locale, path);
  return (
    <>
      <PageHero eyebrow={page.eyebrow} title={page.title} body={page.body} icon="Target" locale={locale}>
        <div className="flex flex-wrap items-center gap-4">
          <Link href={href('/try')} className="inline-flex items-center rounded-lg bg-indigo px-5 py-3 font-bold text-navy hover:bg-indigo-soft">
            {words.trySample}
          </Link>
          <Link href={href('/pricing')} className="inline-flex items-center rounded-lg border border-white/40 px-5 py-3 font-bold text-white hover:border-white">
            {words.seePricing}
          </Link>
        </div>
      </PageHero>
      <Section title={page.painTitle}>
        <FeatureGrid features={page.pains} />
      </Section>
      <Section title={page.truthTitle} tone="mist">
        <ul className="grid gap-4 sm:grid-cols-2">
          {page.truths.map((truth) => (
            <li key={truth.title}>
              <Link href={href(truth.href)} className="flex h-full gap-4 rounded-2xl border border-foreground/10 bg-card p-6 hover:border-indigo">
                <span className="mt-0.5 text-indigo-ink">
                  <Icon name={truth.icon} className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-bold text-foreground">{truth.title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-slate-text">{truth.body}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={words.tryTitle} body={words.tryBody}>
        <div className="flex flex-wrap items-center gap-4">
          <Link href={href('/try')} className="inline-flex items-center rounded-lg bg-navy px-5 py-3 font-bold text-white dark:ring-1 dark:ring-white/25 hover:bg-navy/90">
            {words.trySample}
          </Link>
          <Link href={href('/pricing')} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
            {words.pricing}
          </Link>
        </div>
      </Section>
      <Section id="guide" title={page.guideTitle} body={locale === 'en' ? page.magnetPitch : `${page.magnetPitch} ${words.guideInEnglish}`} tone="cloud">
        <GuideForm segment={page.segment} magnet={page.magnet} locale={locale} title={page.guideTitle} />
      </Section>
    </>
  );
}
