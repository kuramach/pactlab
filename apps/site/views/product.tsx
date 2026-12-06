import Link from 'next/link';
import { CtaBand, PrimaryActions } from '../components/cta';
import { EvidenceChainDiagram } from '../components/diagrams';
import { ModuleMark } from '../components/icon';
import { PageHero, Section } from '../components/page-hero';
import { SeeItConnected } from '../components/see-it-connected';
import { IconRow, ScreenFigure } from '../components/visuals';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { pageMetadata } from '../lib/seo';

const OUTPUT_ICONS = ['ArrowLeftRight', 'ClipboardList', 'Snowflake', 'Handshake'] as const;
const LENS_ICONS = ['ClipboardCheck', 'Building', 'EyeOff'] as const;

export function productMetadata(locale: Locale) {
  const words = site(locale).ui.product;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/product', locale });
}

/**
 * The Product page (T-214 item 6): how Pactlab works, in four numbered steps, then the nine modules as a short list
 * linking to their pages. It absorbs the old How it works page, whose address answers a 301 here (lib/redirects.ts).
 * Show, then say (T-214h): the evidence chain beside the promise, each step as what it looks like in the product, and the
 * words cut to a caption.
 */
export function ProductPage({ locale }: { locale: Locale }) {
  const { content, ui, modules } = site(locale);
  const words = ui.product;
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} locale={locale} visual={<div className="rounded-2xl bg-card p-6"><EvidenceChainDiagram locale={locale} /></div>}>
        <PrimaryActions locale={locale} />
      </PageHero>
      <Section title={words.connect} body={content.sources.body}>
        <IconRow items={content.sources.items.slice(0, 5).map((item) => ({ icon: item.icon, label: item.title }))} />
      </Section>
      <Section title={words.loop} body={words.loopBody} tone="mist">
        <div className="grid gap-10 lg:grid-cols-2">
          <ScreenFigure id="finding-citation" locale={locale} />
          <ScreenFigure id="evidence-trail" locale={locale} />
        </div>
      </Section>
      <Section title={words.decide} body={content.principles.body} tone="navy">
        <div className="flex flex-col gap-10">
          <IconRow items={content.principles.items.slice(0, 4).map((item) => ({ icon: item.icon, label: item.title }))} tone="dark" />
          <div className="max-w-3xl">
            <ScreenFigure id="valuation-bridge" locale={locale} tone="dark" />
          </div>
        </div>
      </Section>
      <Section title={words.leave}>
        <div className="grid items-start gap-10 lg:grid-cols-[1fr_1.2fr]">
          <IconRow items={words.outputs.map((output, index) => ({ icon: OUTPUT_ICONS[index] ?? 'Handshake', label: output.title }))} narrow />
          <ScreenFigure id="confirmation-pass" locale={locale} />
        </div>
      </Section>
      <Section id="modules" title={words.modulesTitle} body={words.modulesBody} tone="mist">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((module) => (
            <li key={module.slug}>
              <Link
                href={localeHref(locale, `/product/${module.slug}`)}
                className="flex h-full flex-col gap-3 rounded-2xl border border-foreground/10 bg-card p-6 transition hover:border-indigo hover:shadow-lg hover:shadow-indigo/10"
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
      {/* T-261: the lens idea, once; the industry pages name each pack's lenses. */}
      <Section id="lenses" title={words.lensesTitle} body={words.lensesBody}>
        <IconRow items={words.lenses.map((lens, index) => ({ icon: LENS_ICONS[index] ?? 'ClipboardCheck', label: lens.title }))} />
      </Section>
      {/* T-133: best-of-breed model routing, in one short block, after the numbered steps. */}
      <Section title={content.modelRouting.howItWorks.title} body={content.modelRouting.howItWorks.body}>
        <Link href={localeHref(locale, '/product/ai')} className="inline-flex min-h-6 items-center font-bold text-indigo-ink underline-offset-4 hover:underline">
          {ui.aiPage.link}
        </Link>
      </Section>
      <SeeItConnected locale={locale} tone="mist" />
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
