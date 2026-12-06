import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isTranslatedLocale } from '../../../../lib/i18n/locales';
import { moduleMetadata, ModulePage, moduleParams } from '../../../../views/module';

export const dynamicParams = false;

export const generateStaticParams = moduleParams;

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  return isTranslatedLocale(locale) ? moduleMetadata(locale, slug) : {};
}

export default async function Page({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isTranslatedLocale(locale) || !moduleParams().some((entry) => entry.slug === slug)) notFound();
  return <ModulePage locale={locale} slug={slug} />;
}
