import { DEMO_REQUEST_ROLES } from '@pactlab/contracts';
import Link from 'next/link';
import { DemoNote } from '../components/demo-note';
import { DemoOutcome } from '../components/demo-outcome';
import { PageHero, Section } from '../components/page-hero';
import { siteConfig } from '../lib/config';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { pageMetadata } from '../lib/seo';

/**
 * Book a demo (T-214g, site review item 21 and B-3): five questions and an optional note, in the page's
 * language. The form posts to the app (the static site cannot call the API), which records the request,
 * tells Pactlab and sends the visitor back here. Nothing else about the visitor is asked or kept; the
 * privacy policy says so. Without the app's address the page offers the email address instead.
 */
export function demoMetadata(locale: Locale) {
  const words = site(locale).ui.demo;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/demo', locale });
}

const field = 'mt-1 w-full rounded-lg border border-foreground/20 bg-card px-3 py-2 text-foreground';
const label = 'block text-sm font-semibold text-foreground';

export function DemoPage({ locale }: { locale: Locale }) {
  const { ui, industries } = site(locale);
  const words = ui.demo;
  const { demoRequestUrl, contactHref } = siteConfig();
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} locale={locale} action={false} />
      <Section title={words.formTitle} tone="cloud">
        <div id="book" className="scroll-mt-24">
          <DemoOutcome messages={{ received: words.received, check: words.check, retry: words.retry }} />
          {demoRequestUrl ? (
            <form method="post" action={demoRequestUrl} className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <input type="hidden" name="locale" value={locale} />
              <label className={label}>
                {words.email}
                <input className={field} name="email" type="email" required maxLength={254} autoComplete="email" />
              </label>
              <label className={label}>
                {words.name}
                <input className={field} name="name" required maxLength={120} autoComplete="name" />
              </label>
              <label className={label}>
                {words.company}
                <input className={field} name="company" required maxLength={200} autoComplete="organization" />
              </label>
              <label className={label}>
                {words.role}
                <select className={field} name="role" required defaultValue="BUYING">
                  {DEMO_REQUEST_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {words.roles[role]}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`${label} sm:col-span-2`}>
                {words.industry}
                <select className={field} name="industry" defaultValue="">
                  <option value="">{words.industryNone}</option>
                  {industries.map((industry) => (
                    <option key={industry.slug} value={industry.slug}>
                      {industry.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`${label} sm:col-span-2`}>
                {words.note}
                <DemoNote className={field} about={{ 'firm-pricing': words.aboutFirmPricing }} />
              </label>
              {/* Never shown: filled only by bots, and dropped. */}
              <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
              <p className="text-sm text-slate-text sm:col-span-2">
                {words.privacy}{' '}
                <Link href={localeHref(locale, '/privacy')} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
                  {ui.footer.privacy}
                </Link>
              </p>
              <button type="submit" className="inline-flex items-center justify-center rounded-lg bg-navy px-5 py-3 font-bold text-white dark:ring-1 dark:ring-white/25 hover:bg-navy/90 sm:col-span-2 sm:justify-self-start">
                {words.submit}
              </button>
            </form>
          ) : (
            <p className="max-w-2xl text-lg text-slate-text">
              {words.unavailable}{' '}
              {contactHref ? (
                <a href={contactHref} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
                  {words.emailInstead}
                </a>
              ) : null}
            </p>
          )}
          <p className="mt-8 text-slate-text">
            <Link href={localeHref(locale, '/try')} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
              {words.tryInstead}
            </Link>
          </p>
        </div>
      </Section>
    </>
  );
}
