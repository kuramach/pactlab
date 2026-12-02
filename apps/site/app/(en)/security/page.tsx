import type { Metadata } from 'next';
import { CopyFacts } from '../../../components/copy-facts';
import { CtaBand } from '../../../components/cta';
import { TrustLadderDiagram } from '../../../components/diagrams';
import { PageHero, Section } from '../../../components/page-hero';
import { FactTable } from '../../../components/sections';
import { ScreenFigure } from '../../../components/visuals';
import { PILOT, SECURITY } from '../../../lib/content';
import { securityFactsText } from '../../../lib/security';
import { pageMetadata } from '../../../lib/seo';

export const metadata: Metadata = pageMetadata({ title: 'Security', description: SECURITY.intro, path: '/security' });

/**
 * Security (T-214 item 13): the hero, one facts table a reviewer can copy, and the closing band. Show, then say
 * (T-214h): a verified source beside the promise, and the trust ladder before the facts.
 */
export default function SecurityPage() {
  return (
    <>
      <PageHero eyebrow="Security" title={SECURITY.title} body={SECURITY.intro} icon="Lock" visual={<ScreenFigure id="trust-badge" locale="en" tone="dark" priority />} />
      <Section title="Every figure says where it came from" body="The higher the level, the less anyone had to type or trust.">
        <TrustLadderDiagram locale="en" />
      </Section>
      <Section title={SECURITY.factsTitle} body={SECURITY.factsBody} tone="mist">
        <FactTable columns={SECURITY.columns} rows={SECURITY.facts} caption={SECURITY.factsTitle} />
        <div className="mt-6">
          <CopyFacts text={securityFactsText()} label={SECURITY.copyLabel} copied={SECURITY.copiedLabel} />
        </div>
      </Section>
      <CtaBand title={PILOT.title} body={PILOT.body} />
    </>
  );
}
