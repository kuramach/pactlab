import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { tryPackMetadata, TryPackPage, tryPackParams } from '../../../../views/try';

export const dynamicParams = false;

export const generateStaticParams = tryPackParams;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return tryPackMetadata('en', (await params).slug);
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!tryPackParams().some((entry) => entry.slug === slug)) notFound();
  return <TryPackPage locale="en" slug={slug} />;
}
