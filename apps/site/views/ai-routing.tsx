import Link from 'next/link';
import { CtaBand } from '../components/cta';
import { RoutingDiagram } from '../components/diagrams';
import { PageHero, Section } from '../components/page-hero';
import { LinkList, Questions, StepsDiagram } from '../components/sections';
import { IconRow } from '../components/visuals';
import { AI_ROUTING, AI_ROUTING_PATH, aiRoutingWords } from '../lib/ai-routing';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { faqPageJsonLd, jsonLdScript, pageMetadata } from '../lib/seo';

export function aiRoutingMetadata(locale: Locale) {
  const words = site(locale).ui.aiPage;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: AI_ROUTING_PATH, locale });
}

/**
 * How Pactlab routes AI (T-214k, `/product/ai`): show, then say. The routing diagram the registry draws, how a model earns
 * a job as four steps, where we look and when we last looked, the data facts as one icon row, the controls, the
 * questions (with their structured data) and the closing band. No score, rank or vendor comparison, by construction.
 */
export function AiRoutingPage({ locale }: { locale: Locale }) {
  const { content, ui } = site(locale);
  const words = ui.aiPage;
  const derived = aiRoutingWords(locale);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPageJsonLd(derived.questions)) }} />
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} icon="Layers" locale={locale} action>
        <p className="text-sm text-white/75">
          {derived.reviewed} {derived.families}
        </p>
      </PageHero>
      <Section title={words.diagramTitle}>
        <RoutingDiagram locale={locale} />
      </Section>
      <Section title={words.earnTitle} tone="navy">
        <StepsDiagram steps={words.earnSteps} />
      </Section>
      <Section title={words.boardsTitle} body={words.boardsBody} tone="mist">
        <LinkList links={AI_ROUTING.boards.map((board) => ({ href: board.url, label: board.name }))} />
      </Section>
      <Section title={words.monthlyTitle} body={words.monthlyBody}>
        <p className="text-lg font-semibold">{derived.reviewed}</p>
        <p className="mt-2 text-slate-text">{derived.families}</p>
      </Section>
      <Section title={words.dataTitle} tone="mist">
        <IconRow items={derived.data} />
        <p className="mt-8">
          <Link href={localeHref(locale, '/security')} className="inline-flex min-h-6 items-center font-bold text-indigo-ink underline-offset-4 hover:underline">
            {words.securityLink}
          </Link>
        </p>
      </Section>
      <Section title={words.controlTitle} tone="cloud">
        <IconRow items={words.control.map((item, index) => ({ icon: index === 0 ? 'Quote' : 'SlidersHorizontal', label: `${item.title}. ${item.body}` }))} narrow />
      </Section>
      <Section title={words.questionsTitle} tone="mist">
        <Questions items={derived.questions} />
      </Section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
