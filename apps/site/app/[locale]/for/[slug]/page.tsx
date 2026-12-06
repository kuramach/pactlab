import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isTranslatedLocale } from '../../../../lib/i18n/locales';
import { segmentMetadata, SegmentPage, segmentParams } from '../../../../views/segment';

export const dynamicParams = false;

export const generateStaticParams = segmentParams;

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  return isTranslatedLocale(locale) ? segmentMetadata(locale, slug) : {};
}

export default async function Page({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isTranslatedLocale(locale) || !segmentParams().some((entry) => entry.slug === slug)) notFound();
  return <SegmentPage locale={locale} slug={slug} />;
}
