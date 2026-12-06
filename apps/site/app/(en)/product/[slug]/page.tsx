import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { moduleMetadata, ModulePage, moduleParams } from '../../../../views/module';

export const dynamicParams = false;

export const generateStaticParams = moduleParams;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return moduleMetadata('en', (await params).slug);
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!moduleParams().some((entry) => entry.slug === slug)) notFound();
  return <ModulePage locale="en" slug={slug} />;
}
