import type { Metadata } from 'next';
import { CtaBand } from '../../../components/cta';
import { FeatureGrid } from '../../../components/features';
import { PageHero, Section } from '../../../components/page-hero';
import { PILOT, PRINCIPLES, SECURITY } from '../../../lib/content';
import { pageMetadata } from '../../../lib/seo';

/** Security (was Trust, T-214 item 13: the rename; the facts table is its own slice). /trust answers a 301 here. */
export const metadata: Metadata = pageMetadata({ title: 'Security', description: SECURITY.intro, path: '/security' });

export default function SecurityPage() {
  return (
    <>
      <PageHero eyebrow="Security" title={SECURITY.title} body={SECURITY.intro} icon="Lock" />
      <Section title="Controls enforced where they cannot be bypassed">
        <FeatureGrid features={SECURITY.items} />
      </Section>
      <Section title={PRINCIPLES.title} body={PRINCIPLES.body} tone="navy">
        <FeatureGrid features={PRINCIPLES.items} columns={2} tone="dark" />
      </Section>
      <CtaBand title={PILOT.title} body={PILOT.body} />
    </>
  );
}
