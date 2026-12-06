import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { caseStudyMetadata, CaseStudyPage, caseStudyParams } from '../../../../views/case-studies';

export const dynamicParams = false;

export const generateStaticParams = caseStudyParams;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return caseStudyMetadata('en', (await params).slug);
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!caseStudyParams().some((entry) => entry.slug === slug)) notFound();
  return <CaseStudyPage locale="en" slug={slug} />;
}
