import Link from 'next/link';
import { siteConfig } from '../lib/config';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';

/** The Book a demo page (T-214g): the form, in the page's language. Every main button opens it, never an email app. */
export const demoHref = (locale: Locale) => `${localeHref(locale, '/demo')}#book`;

/**
 * Primary call to action: opens the Book a demo form. It renders only when the site has a way to take
 * the request (the app's address for the form, or a contact address for the fallback).
 */
export function PilotButton({ label, locale = 'en', className = 'inline-flex items-center rounded-lg bg-indigo px-5 py-3 font-bold text-navy hover:bg-white' }: { label?: string; locale?: Locale; className?: string }) {
  if (!siteConfig().demoAvailable) return null;
  return (
    <Link href={demoHref(locale)} className={className}>
      {label ?? site(locale).ui.cta.requestPilot}
    </Link>
  );
}

/** Secondary call to action: create an organization in the app. */
export function SignUpLink({ tone = 'light', locale = 'en' }: { tone?: 'light' | 'dark'; locale?: Locale }) {
  const { signUpUrl } = siteConfig();
  if (!signUpUrl) return null;
  return (
    <a
      href={signUpUrl}
      className={
        tone === 'dark'
          ? 'inline-flex items-center rounded-lg border border-white/40 px-5 py-3 font-bold text-white hover:border-white'
          : 'inline-flex items-center rounded-lg border border-navy/25 px-5 py-3 font-bold text-navy hover:border-navy'
      }
    >
      {site(locale).ui.cta.signUp}
    </a>
  );
}

export function CtaBand({ title, body, label, locale = 'en' }: { title: string; body: string; label?: string; locale?: Locale }) {
  const words = site(locale).ui.cta;
  return (
    <section className="bg-mist">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-6 py-16 md:flex-row md:items-center md:justify-between">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-extrabold tracking-tight">{title}</h2>
          <p className="mt-3 text-lg text-slate-text">{body}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <PilotButton locale={locale} {...(label ? { label } : {})} />
          <SignUpLink locale={locale} />
          <Link href={localeHref(locale, '/pilot')} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
            {words.pilotIncludes}
          </Link>
        </div>
      </div>
    </section>
  );
}
