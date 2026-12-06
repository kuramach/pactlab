import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isTranslatedLocale } from '../../../../lib/i18n/locales';
import { tryPackMetadata, TryPackPage, tryPackParams } from '../../../../views/try';

export const dynamicParams = false;

export const generateStaticParams = tryPackParams;

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  return isTranslatedLocale(locale) ? tryPackMetadata(locale, slug) : {};
}

export default async function Page({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isTranslatedLocale(locale) || !tryPackParams().some((entry) => entry.slug === slug)) notFound();
  return <TryPackPage locale={locale} slug={slug} />;
}
