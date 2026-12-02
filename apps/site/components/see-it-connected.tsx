import { site } from '../lib/i18n/catalog';
import type { Locale } from '../lib/i18n/locales';
import { DemoButton } from './cta';
import { Section } from './page-hero';

/**
 * "See it connected" (T-202): the connector showcase demo, in a few lines, with Book a demo.
 * It names only connectors that ship; the demo itself runs on synthetic data.
 */
export function SeeItConnected({ locale = 'en', tone = 'mist' }: { locale?: Locale; tone?: 'white' | 'mist' }) {
  const words = site(locale).ui.seeItConnected;
  return (
    <Section title={words.title} body={words.body} tone={tone}>
      <ul className="grid gap-3 sm:grid-cols-3">
        {words.points.map((point) => (
          <li key={point} className="rounded-lg border border-foreground/10 bg-card p-4 text-slate-text">
            {point}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-slate-text">{words.note}</p>
      <div className="mt-6">
        <DemoButton label={words.action} locale={locale} className="inline-flex items-center rounded-lg bg-navy px-5 py-3 font-bold text-white dark:ring-1 dark:ring-white/25 hover:bg-indigo hover:text-navy dark:ring-1 dark:ring-white/25" />
      </div>
    </Section>
  );
}
