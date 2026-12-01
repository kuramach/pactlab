import Link from 'next/link';
import { siteConfig } from '../lib/config';
import { site } from '../lib/i18n/catalog';
import { HTML_LANG, localeHref, type Locale } from '../lib/i18n/locales';
import { PilotRequest } from './pilot-request';

/** Where Book a demo leads when no contact address is configured: the page that explains the demo (was /pilot). */
export const DEMO_PATH = '/demo';
/** Where Try a sample deal leads: the synthetic sample deals. */
export const SAMPLE_PATH = '/try';

const PRIMARY = 'inline-flex items-center rounded-lg bg-indigo px-5 py-3 font-bold text-navy hover:bg-white';

/**
 * The primary call to action, named the same everywhere (T-214 item 2): Book a demo. It opens the demo request
 * email when a contact address is configured, and the demo page otherwise. `self` is the demo page itself, where
 * the email is the only thing a link could do.
 */
export function DemoButton({ label, locale = 'en', className = PRIMARY, self = false }: { label?: string; locale?: Locale; className?: string; self?: boolean }) {
  const { contactHref } = siteConfig();
  const words = site(locale).ui.cta;
  const text = label ?? words.bookDemo;
  if (!contactHref) {
    return self ? null : (
      <Link href={localeHref(locale, DEMO_PATH)} className={className}>
        {text}
      </Link>
    );
  }
  return <PilotRequest href={contactHref} className={className} label={text} countryLabel={words.country} language={HTML_LANG[locale]} />;
}

/** The secondary call to action (T-214 item 2): Try a sample deal. */
export function SampleLink({ tone = 'light', locale = 'en' }: { tone?: 'light' | 'dark'; locale?: Locale }) {
  return (
    <Link
      href={localeHref(locale, SAMPLE_PATH)}
      className={
        tone === 'dark'
          ? 'inline-flex items-center rounded-lg border border-white/40 px-5 py-3 font-bold text-white hover:border-white'
          : 'inline-flex items-center rounded-lg border border-navy/25 px-5 py-3 font-bold text-navy hover:border-navy'
      }
    >
      {site(locale).ui.cta.trySample}
    </Link>
  );
}

/** Book a demo and Try a sample deal, side by side, for a navy page header. */
export function PrimaryActions({ locale = 'en' }: { locale?: Locale }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <DemoButton locale={locale} />
      <SampleLink tone="dark" locale={locale} />
    </div>
  );
}

/** Create an organization in the app: offered on Pricing and the sample deals only (T-214 item 2). */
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

/** The closing band: one message, then Book a demo and Try a sample deal. */
export function CtaBand({ title, body, label, locale = 'en' }: { title: string; body: string; label?: string; locale?: Locale }) {
  return (
    <section className="bg-mist">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-6 py-16 md:flex-row md:items-center md:justify-between">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-extrabold tracking-tight">{title}</h2>
          <p className="mt-3 text-lg text-slate-text">{body}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <DemoButton locale={locale} className="inline-flex items-center rounded-lg bg-navy px-5 py-3 font-bold text-white hover:bg-indigo hover:text-navy" {...(label ? { label } : {})} />
          <SampleLink locale={locale} />
        </div>
      </div>
    </section>
  );
}
