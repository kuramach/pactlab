import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FeatureGrid } from '../../../../components/features';
import { GuideForm } from '../../../../components/guide-form';
import { Icon } from '../../../../components/icon';
import { PageHero, Section } from '../../../../components/page-hero';
import { SEGMENT_PAGES, segmentMagnet, segmentPage } from '../../../../lib/segments';
import { MARKETING_PUBLISHED, pageMetadata } from '../../../../lib/seo';

export const dynamicParams = false;

export function generateStaticParams() {
  return SEGMENT_PAGES.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = segmentPage((await params).slug);
  if (!page) return {};
  const metadata = pageMetadata({ title: page.eyebrow, description: page.description, path: `/for/${page.slug}` });
  // Built for review, not published (T-088): reachable by direct URL only, never indexed.
  return MARKETING_PUBLISHED ? metadata : { ...metadata, robots: { index: false, follow: false } };
}

/** An audience page (T-088): the pain, the product truths that answer it, one action, the price, the guide. */
export default async function SegmentLandingPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = segmentPage((await params).slug);
  if (!page) notFound();
  const guide = segmentMagnet(page);
  return (
    <>
      <PageHero eyebrow={page.eyebrow} title={page.title} body={page.body} icon="Target">
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/try" className="inline-flex items-center rounded-lg bg-indigo px-5 py-3 font-bold text-navy hover:bg-white">
            Run a pact
          </Link>
          <Link href="/pricing" className="inline-flex items-center rounded-lg border border-white/40 px-5 py-3 font-bold text-white hover:border-white">
            See pricing
          </Link>
        </div>
      </PageHero>
      <Section title={page.painTitle}>
        <FeatureGrid features={page.pains} />
      </Section>
      <Section title={page.truthTitle} tone="mist">
        <ul className="grid gap-4 sm:grid-cols-2">
          {page.truths.map((truth) => (
            <li key={truth.title}>
              <Link href={truth.href} className="flex h-full gap-4 rounded-2xl border border-navy/10 bg-white p-6 hover:border-indigo">
                <span className="mt-0.5 text-indigo-ink">
                  <Icon name={truth.icon} className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-bold text-navy">{truth.title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-slate-text">{truth.body}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Run a pact on synthetic data" body="Pick a fictional company, download its data room and extracts, and follow the steps from evidence to deal terms. Every name and figure is invented.">
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/try" className="inline-flex items-center rounded-lg bg-navy px-5 py-3 font-bold text-white hover:bg-navy/90">
            Run a pact
          </Link>
          <Link href="/pricing" className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
            Pricing →
          </Link>
        </div>
      </Section>
      <Section id="guide" title={guide.title} body={page.magnetPitch} tone="cloud">
        <GuideForm segment={page.segment} magnet={page.magnet} />
      </Section>
    </>
  );
}
