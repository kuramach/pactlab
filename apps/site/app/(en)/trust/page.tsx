import type { Metadata } from 'next';
import { CopyFacts } from '../../../components/copy-facts';
import { CtaBand } from '../../../components/cta';
import { PageHero, Section } from '../../../components/page-hero';
import { FactTable } from '../../../components/sections';
import { PILOT, TRUST } from '../../../lib/content';
import { securityFactsText } from '../../../lib/security';
import { pageMetadata } from '../../../lib/seo';

export const metadata: Metadata = pageMetadata({ title: 'Security', description: TRUST.intro, path: '/trust' });

/** Security (T-214 item 13): the hero, one facts table a reviewer can copy, and the closing band. */
export default function TrustPage() {
  return (
    <>
      <PageHero eyebrow="Security" title={TRUST.title} body={TRUST.intro} icon="Lock" />
      <Section title={TRUST.factsTitle} body={TRUST.factsBody}>
        <FactTable columns={TRUST.columns} rows={TRUST.facts} caption={TRUST.factsTitle} />
        <div className="mt-6">
          <CopyFacts text={securityFactsText()} label={TRUST.copyLabel} copied={TRUST.copiedLabel} />
        </div>
      </Section>
      <CtaBand title={PILOT.title} body={PILOT.body} />
    </>
  );
}
