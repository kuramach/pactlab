import Link from 'next/link';
import { siteConfig } from '../lib/config';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { PilotButton } from './cta';
import { Section } from './page-hero';

/**
 * "See it connected" (T-202): the connector showcase demo, in a few lines, with the demo request.
 * It names only connectors that ship; the demo itself runs on synthetic data.
 */
export function SeeItConnected({ locale = 'en', tone = 'mist' }: { locale?: Locale; tone?: 'white' | 'mist' }) {
  const words = site(locale).ui.seeItConnected;
  return (
    <Section title={words.title} body={words.body} tone={tone}>
      <ul className="grid gap-3 sm:grid-cols-3">
        {words.points.map((point) => (
          <li key={point} className="rounded-lg border border-navy/10 bg-white p-4 text-slate-text">
            {point}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-slate-text">{words.note}</p>
      <div className="mt-6">
        {siteConfig().contactHref ? (
          <PilotButton label={words.action} locale={locale} />
        ) : (
          // No contact address configured: the pilot page, which carries the request.
          <Link href={localeHref(locale, '/pilot')} className="inline-flex items-center rounded-lg bg-navy px-5 py-3 font-bold text-white hover:bg-indigo-ink">
            {words.action}
          </Link>
        )}
      </div>
    </Section>
  );
}
