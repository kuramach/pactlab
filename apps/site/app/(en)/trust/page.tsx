import type { Metadata } from 'next';
import { CtaBand } from '../../../components/cta';
import { TrustLadderDiagram } from '../../../components/diagrams';
import { FeatureGrid } from '../../../components/features';
import { PageHero, Section } from '../../../components/page-hero';
import { IconRow, ScreenFigure } from '../../../components/visuals';
import { PILOT, PRINCIPLES, TRUST } from '../../../lib/content';
import { pageMetadata } from '../../../lib/seo';

export const metadata: Metadata = pageMetadata({ title: 'Trust', description: TRUST.intro, path: '/trust' });

/** Security and trust (T-214h: show, then say): a verified source beside the promise, the trust ladder, then the controls. */
export default function TrustPage() {
  return (
    <>
      <PageHero eyebrow="Trust" title={TRUST.title} body={TRUST.intro} icon="Lock" visual={<ScreenFigure id="trust-badge" locale="en" tone="dark" priority />} />
      <Section title="Every figure says where it came from" body="The higher the level, the less anyone had to type or trust.">
        <TrustLadderDiagram locale="en" />
      </Section>
      <Section title="Controls enforced where they cannot be bypassed" tone="mist">
        <FeatureGrid features={TRUST.items} />
      </Section>
      <Section title={PRINCIPLES.title} tone="navy">
        <IconRow items={PRINCIPLES.items.slice(0, 4).map((item) => ({ icon: item.icon, label: item.title }))} tone="dark" />
      </Section>
      <CtaBand title={PILOT.title} body={PILOT.body} />
    </>
  );
}
