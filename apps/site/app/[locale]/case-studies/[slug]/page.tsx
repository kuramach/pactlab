import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isTranslatedLocale } from '../../../../lib/i18n/locales';
import { caseStudyMetadata, CaseStudyPage, caseStudyParams } from '../../../../views/case-studies';

export const dynamicParams = false;

export const generateStaticParams = caseStudyParams;

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  return isTranslatedLocale(locale) ? caseStudyMetadata(locale, slug) : {};
}

export default async function Page({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isTranslatedLocale(locale) || !caseStudyParams().some((entry) => entry.slug === slug)) notFound();
  return <CaseStudyPage locale={locale} slug={slug} />;
}
