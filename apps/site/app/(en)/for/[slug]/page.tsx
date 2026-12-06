import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { segmentMetadata, SegmentPage, segmentParams } from '../../../../views/segment';

export const dynamicParams = false;

export const generateStaticParams = segmentParams;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return segmentMetadata('en', (await params).slug);
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!segmentParams().some((entry) => entry.slug === slug)) notFound();
  return <SegmentPage locale="en" slug={slug} />;
}
