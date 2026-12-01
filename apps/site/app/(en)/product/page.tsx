import type { Metadata } from 'next';
import Link from 'next/link';
import { CtaBand } from '../../../components/cta';
import { Icon, ModuleMark } from '../../../components/icon';
import { PageHero, Section } from '../../../components/page-hero';
import { SeeItConnected } from '../../../components/see-it-connected';
import { MODULES, PILOT } from '../../../lib/content';
import { pageMetadata } from '../../../lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Product',
  description: 'Nine modules, one decision loop: revenue, technology, delivery, documents, findings, valuation, close, reports and your AI assistant.',
  path: '/product',
});

export default function ProductPage() {
  return (
    <>
      <PageHero
        eyebrow="Product"
        title="Nine modules. One decision loop."
        body="Each module answers a question a deal team has to answer before signing — and hands its answer to the next step with the evidence attached."
      />
      {MODULES.map((module, index) => (
        <Section key={module.slug} title={module.name} body={module.intro} tone={index % 2 === 0 ? 'white' : 'mist'}>
          <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
            <div className="flex flex-col gap-4">
              <ModuleMark name={module.icon} size="lg" />
              <p className="text-xl font-bold italic text-indigo-ink">“{module.question}”</p>
              <Link href={`/product/${module.slug}`} className="font-semibold text-indigo-ink hover:underline">
                Read more →
              </Link>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {module.features.map((feature) => (
                <li key={feature.title} className="flex items-start gap-3">
                  <span className="mt-0.5 text-indigo-ink">
                    <Icon name={feature.icon} />
                  </span>
                  <span>
                    <span className="font-semibold">{feature.title}.</span>{' '}
                    <span className="text-slate-text">{feature.body}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      ))}
      <SeeItConnected locale="en" tone="white" />
      <CtaBand title={PILOT.title} body={PILOT.body} />
    </>
  );
}
