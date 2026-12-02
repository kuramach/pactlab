import Link from 'next/link';
import { CtaBand, PrimaryActions } from '../components/cta';
import { FeatureGrid } from '../components/features';
import { Flow } from '../components/flow';
import { ModuleMark } from '../components/icon';
import { PageHero, Section } from '../components/page-hero';
import { SeeItConnected } from '../components/see-it-connected';
import { site } from '../lib/i18n/catalog';
import type { Locale } from '../lib/i18n/locales';
import { pageMetadata } from '../lib/seo';

const OUTPUT_ICONS = ['ArrowLeftRight', 'ClipboardList', 'Snowflake', 'Handshake'] as const;

export function productMetadata(locale: Locale) {
  const words = site(locale).ui.product;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/product', locale });
}

/**
 * The Product page (T-214 item 6): how Pactlab works, in four numbered steps, then the nine modules as a short list
 * linking to their pages. It absorbs the old How it works page, whose address answers a 301 here (lib/redirects.ts).
 */
export function ProductPage({ locale }: { locale: Locale }) {
  const { content, ui, modules } = site(locale);
  const words = ui.product;
  const outputs = words.outputs.map((output, index) => ({ ...output, icon: OUTPUT_ICONS[index] ?? 'Handshake' }));
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} locale={locale}>
        <PrimaryActions locale={locale} />
      </PageHero>
      <Section title={words.connect} body={content.sources.body}>
        <FeatureGrid features={content.sources.items} />
      </Section>
      <Section title={words.loop} body={words.loopBody} tone="mist">
        <Flow locale={locale} />
      </Section>
      <Section title={words.decide} body={content.principles.body} tone="navy">
        <FeatureGrid features={content.principles.items} columns={2} tone="dark" />
      </Section>
      <Section title={words.leave}>
        <FeatureGrid features={outputs} columns={2} />
      </Section>
      <Section id="modules" title={words.modulesTitle} body={words.modulesBody} tone="mist">
        {/* The module pages are English: their links stay unprefixed in every language. */}
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((module) => (
            <li key={module.slug}>
              <Link
                href={`/product/${module.slug}`}
                className="flex h-full flex-col gap-3 rounded-2xl border border-navy/10 bg-white p-6 transition hover:border-indigo hover:shadow-lg hover:shadow-indigo/10"
              >
                <ModuleMark name={module.icon} />
                <span className="text-lg font-bold">{module.name}</span>
                <span className="text-slate-text">{module.summary}</span>
                <span className="mt-auto text-sm font-bold text-indigo-ink">{words.readMore}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      {/* T-133: best-of-breed model routing, in one short block, after the numbered steps. */}
      <Section title={content.modelRouting.howItWorks.title} body={content.modelRouting.howItWorks.body} />
      <SeeItConnected locale={locale} tone="mist" />
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
