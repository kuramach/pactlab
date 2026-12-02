import type { Metadata } from 'next';
import Link from 'next/link';
import { CtaBand } from '../../../components/cta';
import { FourStepsDiagram } from '../../../components/diagrams';
import { ModuleMark } from '../../../components/icon';
import { PageHero, Section } from '../../../components/page-hero';
import { SeeItConnected } from '../../../components/see-it-connected';
import { IconRow, ScreenFigure } from '../../../components/visuals';
import { MODULES, PILOT } from '../../../lib/content';
import { hasScreen, type ScreenId } from '../../../lib/screens';
import { pageMetadata } from '../../../lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Product',
  description: 'Nine modules, one decision loop: revenue, technology, delivery, documents, findings, valuation, close, reports and your AI assistant.',
  path: '/product',
});

/** Each module shown by the screen that answers its question, where the walk has one (T-214h). */
const MODULE_SCREENS: Readonly<Record<string, ScreenId>> = {
  documents: 'evidence-trail',
  findings: 'finding-citation',
  valuation: 'valuation-bridge',
  close: 'confirmation-pass',
};

/**
 * The product page (T-214h: show, then say): the four steps beside the promise, then each module as its question,
 * its screen and its features as an icon row; the features' sentences live on each module's own page.
 */
export default function ProductPage() {
  return (
    <>
      <PageHero
        eyebrow="Product"
        title="Nine modules. One decision loop."
        body="Each module answers a question before signing, and hands its answer on with the evidence attached."
        visual={<FourStepsDiagram locale="en" />}
      />
      {MODULES.map((module, index) => {
        const screen = MODULE_SCREENS[module.slug];
        return (
          <Section key={module.slug} title={module.name} body={module.question} tone={index % 2 === 0 ? 'white' : 'mist'}>
            <div className={`grid items-start gap-10 ${screen && hasScreen(screen) ? 'lg:grid-cols-[1fr_1.2fr]' : ''}`}>
              <div className="flex flex-col gap-6">
                <ModuleMark name={module.icon} size="lg" />
                <IconRow items={module.features.slice(0, 4).map((feature) => ({ icon: feature.icon, label: feature.title }))} narrow />
                <Link href={`/product/${module.slug}`} className="inline-flex min-h-6 items-center font-semibold text-indigo-ink hover:underline">
                  Read more →
                </Link>
              </div>
              {screen && hasScreen(screen) ? <ScreenFigure id={screen} locale="en" /> : null}
            </div>
          </Section>
        );
      })}
      <SeeItConnected locale="en" tone="white" />
      <CtaBand title={PILOT.title} body={PILOT.body} />
    </>
  );
}
