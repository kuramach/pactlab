import { CtaBand } from '../components/cta';
import { EvidenceChainDiagram } from '../components/diagrams';
import { PageHero, Section } from '../components/page-hero';
import { SeeItConnected } from '../components/see-it-connected';
import { IconRow, ScreenFigure } from '../components/visuals';
import { site } from '../lib/i18n/catalog';
import type { Locale } from '../lib/i18n/locales';
import { pageMetadata } from '../lib/seo';

const OUTPUT_ICONS = ['ArrowLeftRight', 'ClipboardList', 'Snowflake', 'Handshake'] as const;

export function howItWorksMetadata(locale: Locale) {
  const words = site(locale).ui.howItWorks;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/how-it-works', locale });
}

/**
 * How it works (T-214h: show, then say): the evidence chain beside the promise, then each step as what it looks like
 * in the product, with the words cut to a caption.
 */
export function HowItWorksPage({ locale }: { locale: Locale }) {
  const { content, ui } = site(locale);
  const words = ui.howItWorks;
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} locale={locale} visual={<div className="rounded-2xl bg-white p-6"><EvidenceChainDiagram locale={locale} /></div>} />
      <Section title={words.connect} body={content.sources.body}>
        <IconRow items={content.sources.items.slice(0, 5).map((item) => ({ icon: item.icon, label: item.title }))} />
      </Section>
      <Section title={words.loop} body={words.loopBody} tone="mist">
        <div className="grid gap-10 lg:grid-cols-2">
          <ScreenFigure id="finding-citation" locale={locale} />
          <ScreenFigure id="evidence-trail" locale={locale} />
        </div>
      </Section>
      {/* T-133: best-of-breed model routing, in one short block. */}
      <Section title={content.modelRouting.howItWorks.title} body={content.modelRouting.howItWorks.body} />
      <Section title={words.decide} body={content.principles.body} tone="navy">
        <div className="flex flex-col gap-10">
          <IconRow items={content.principles.items.slice(0, 4).map((item) => ({ icon: item.icon, label: item.title }))} tone="dark" />
          <div className="max-w-3xl">
            <ScreenFigure id="valuation-bridge" locale={locale} tone="dark" />
          </div>
        </div>
      </Section>
      <Section title={words.leave}>
        <IconRow items={words.outputs.map((output, index) => ({ icon: OUTPUT_ICONS[index] ?? 'Handshake', label: output.title }))} />
      </Section>
      <SeeItConnected locale={locale} />
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
