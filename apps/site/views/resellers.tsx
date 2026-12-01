import { RESELLER_MARKET_CODES } from '@pactlab/domain';
import { FeatureGrid } from '../components/features';
import { PageHero, Section } from '../components/page-hero';
import { ResellerReceived } from '../components/reseller-received';
import { siteConfig } from '../lib/config';
import { site } from '../lib/i18n/catalog';
import type { Locale } from '../lib/i18n/locales';
import { pageMetadata } from '../lib/seo';

/**
 * The partner program page (T-093 Part 4). Generic on purpose: no commission rate, discount or payout
 * figure appears here or in any language (the public-surface test sweeps every locale). The form posts
 * to the app, which records the application and sends the visitor back here.
 */
const WHO_ICONS = ['Briefcase', 'UserRound', 'Plug'] as const;
const GET_ICONS = ['Award', 'AppWindow', 'Sparkles', 'Wallet'] as const;
const RESELLER_PARTNER_TYPES = ['ADVISORY', 'CONSULTANT', 'ECOSYSTEM', 'OTHER'] as const;
const RESELLER_COUNTRIES = RESELLER_MARKET_CODES;
const RESELLER_LANGUAGES = ['en', 'de', 'fr', 'ja'] as const;
const LANGUAGE_NAMES: Record<(typeof RESELLER_LANGUAGES)[number], string> = { en: 'English', de: 'Deutsch', fr: 'Français', ja: '日本語' };

export function resellersMetadata(locale: Locale) {
  const words = site(locale).ui.resellers;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/resellers', locale });
}

const field = 'mt-1 w-full rounded-lg border border-navy/20 bg-white px-3 py-2 text-navy';
const label = 'block text-sm font-semibold text-navy';

export function ResellersPage({ locale }: { locale: Locale }) {
  const words = site(locale).ui.resellers;
  const action = siteConfig().resellerApplyUrl;
  const region = new Intl.DisplayNames([locale], { type: 'region' });
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} locale={locale} action={false} />
      <Section title={words.whoTitle}>
        <FeatureGrid features={words.who.map((item, index) => ({ ...item, icon: WHO_ICONS[index] ?? 'Briefcase' }))} />
      </Section>
      <Section title={words.getTitle} tone="mist">
        <FeatureGrid features={words.get.map((item, index) => ({ ...item, icon: GET_ICONS[index] ?? 'Award' }))} columns={2} />
      </Section>
      <Section title={words.stepsTitle} body={words.strategic}>
        <ol className="grid gap-4 md:grid-cols-3">
          {words.steps.map((step, index) => (
            <li key={step.title} className="flex flex-col gap-3 rounded-2xl border border-navy/10 bg-white p-6">
              <span className="text-xs font-bold uppercase tracking-widest text-indigo-ink">{String(index + 1).padStart(2, '0')}</span>
              <h3 className="text-lg font-bold text-navy">{step.title}</h3>
              <p className="text-sm leading-relaxed text-slate-text">{step.body}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Section title={words.formTitle} body={words.formBody} tone="cloud">
        <div id="apply">
          <ResellerReceived message={words.received} />
          {action ? (
            <form method="post" action={action} className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <input type="hidden" name="locale" value={locale} />
              <label className={label}>
                {words.firm}
                <input className={field} name="firmName" required minLength={2} maxLength={200} autoComplete="organization" />
              </label>
              <label className={label}>
                {words.contact}
                <input className={field} name="contactName" required maxLength={120} autoComplete="name" />
              </label>
              <label className={label}>
                {words.email}
                <input className={field} name="email" type="email" required maxLength={254} autoComplete="email" />
              </label>
              <label className={label}>
                {words.website}
                <input className={field} name="website" type="url" maxLength={300} autoComplete="url" />
              </label>
              <label className={label}>
                {words.partnerType}
                <select className={field} name="partnerType" required defaultValue="ADVISORY">
                  {RESELLER_PARTNER_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {words.partnerTypes[type]}
                    </option>
                  ))}
                </select>
              </label>
              <label className={label}>
                {words.country}
                <select className={field} name="country" required>
                  {RESELLER_COUNTRIES.map((code) => (
                    <option key={code} value={code}>
                      {region.of(code) ?? code}
                    </option>
                  ))}
                </select>
              </label>
              <label className={label}>
                {words.language}
                <select className={field} name="language" required defaultValue={locale}>
                  {RESELLER_LANGUAGES.map((code) => (
                    <option key={code} value={code}>
                      {LANGUAGE_NAMES[code]}
                    </option>
                  ))}
                </select>
              </label>
              <label className={label}>
                {words.payoutCountry}
                <select className={field} name="payoutCountry" required>
                  {RESELLER_COUNTRIES.map((code) => (
                    <option key={code} value={code}>
                      {region.of(code) ?? code}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`${label} sm:col-span-2`}>
                {words.message}
                <textarea className={field} name="message" rows={4} maxLength={2000} />
              </label>
              {/* Never shown: filled only by bots, and dropped. */}
              <input type="text" name="website2" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
              <button type="submit" className="inline-flex items-center justify-center rounded-lg bg-navy px-5 py-3 font-bold text-white hover:bg-navy/90 sm:col-span-2 sm:justify-self-start">
                {words.submit}
              </button>
            </form>
          ) : (
            <p className="text-slate-text">{words.unavailable}</p>
          )}
        </div>
      </Section>
    </>
  );
}
