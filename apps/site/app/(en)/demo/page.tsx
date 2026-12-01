import type { Metadata } from 'next';
import { DemoButton, SampleLink } from '../../../components/cta';
import { FeatureGrid } from '../../../components/features';
import { PageHero, Section } from '../../../components/page-hero';
import { siteConfig } from '../../../lib/config';
import { DEMO } from '../../../lib/content';
import { pageMetadata } from '../../../lib/seo';

/**
 * Book a demo (was /pilot, which answers a 301 here). Until the demo form ships (T-214 item 21, its own task) the
 * button opens the request email; the page says what a pilot on a live deal includes.
 */
export const metadata: Metadata = pageMetadata({ title: DEMO.title, description: DEMO.description, path: '/demo' });

export default function DemoPage() {
  const { contactHref } = siteConfig();
  return (
    <>
      <PageHero eyebrow={DEMO.title} title={DEMO.headline} body={DEMO.body} icon="Handshake">
        <div className="flex flex-wrap gap-4">
          <DemoButton self />
          <SampleLink tone="dark" />
        </div>
      </PageHero>
      <Section title={DEMO.includesTitle}>
        <FeatureGrid features={DEMO.includes} columns={2} />
      </Section>
      {!contactHref ? (
        <Section title="Get in touch" tone="mist">
          <p className="text-lg text-slate-text">Contact details will be published here shortly.</p>
        </Section>
      ) : null}
    </>
  );
}
