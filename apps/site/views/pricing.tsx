import Link from 'next/link';
import type { ReactNode } from 'react';
import { CtaBand, demoHref, SignUpLink } from '../components/cta';
import { Section } from '../components/page-hero';
import { PricingPlans, type PlanCard } from '../components/pricing-plans';
import { IconRow } from '../components/visuals';
import { siteConfig } from '../lib/config';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import type { Locale } from '../lib/i18n/locales';
import type { IconName } from '../lib/icons';
import { pricingCopy } from '../lib/pricing-copy';
import { marketPricings, teamSignUpUrl } from '../lib/pricing-page';
import { faqPageJsonLd, jsonLdScript, offerCatalogJsonLd, pageMetadata } from '../lib/seo';

/** What every plan includes: the icons of the row above the plans, in the catalog's order. */
const EVERY_PLAN_ICONS = ['Users', 'Layers', 'Handshake', 'Quote'] as const satisfies readonly IconName[];

export function pricingMetadata(locale: Locale) {
  const words = site(locale).ui.pricing;
  return pageMetadata({ title: words.metaTitle, description: pricingCopy(words).body, path: '/pricing', locale });
}

/** A line with `*…*` set in bold, after its placeholders are filled. */
function Emphasis({ text }: { text: string }): ReactNode {
  return text.split(/\*([^*]+)\*/).map((part, index) =>
    index % 2 === 1 ? (
      <strong key={index} className="text-foreground">
        {part}
      </strong>
    ) : (
      part
    ),
  );
}

/**
 * Pricing (T-214 item 14, T-215b; every language since T-214l): three plans under a market switch, a worked table of
 * what one deal costs, then questions. One deal and Team are public and self-serve; Firm and Enterprise show only
 * "from" their discount and book a demo, never a commitment figure. Every figure is the price book's.
 */
export function PricingPage({ locale }: { locale: Locale }) {
  const { content, ui } = site(locale);
  const words = ui.pricing;
  const copy = pricingCopy(words);
  // Get Team signs up on Team; Firm and Enterprise open the Book a demo form (T-214g) with the pricing
  // question already in its note, never an email app.
  const { demoAvailable, signUpUrl } = siteConfig();
  const { pact, team, firm } = copy.plans;
  const venture = copy.plans['venture-raise'];
  const getTeam = signUpUrl ? (
    <a href={teamSignUpUrl(signUpUrl)} className="inline-flex min-h-11 items-center rounded-lg bg-indigo px-5 py-3 font-bold text-navy hover:bg-indigo-soft">
      {words.getTeam}
    </a>
  ) : null;
  const bookDemo = demoAvailable ? (
    <Link href={demoHref(locale, 'firm-pricing')} className="inline-flex min-h-11 items-center rounded-lg border border-foreground/25 px-5 py-3 font-bold text-foreground hover:border-foreground">
      {ui.cta.bookDemo}
    </Link>
  ) : null;
  const cards: PlanCard[] = [
    { id: 'pact', name: pact.name, audience: pact.audience, price: pact.price ?? '', note: words.pactNote, includes: pact.includes.slice(1), action: <SignUpLink locale={locale} /> },
    // Team (T-215): the discount and the commitment come from the chosen market's book; the lines here
    // carry no money (the first, in US dollars, is the commitment the card shows per market).
    { id: 'team', name: team.name, audience: team.audience, price: team.price ?? '', note: '', includes: [team.includes[1] ?? '', ...team.includes.slice(3)], action: getTeam, highlighted: true },
    // Firm and Enterprise (T-215b): "from" the book's Firm discount and talk to us; no commitment figure.
    { id: 'firm', name: firm.name, audience: firm.audience, price: firm.price ?? '', note: words.firmNote, includes: firm.includes, action: bookDemo },
  ];
  const year = copy.teamYear;

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(offerCatalogJsonLd()) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPageJsonLd(copy.questions)) }} />
      <section className="bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-6 pb-16 pt-12 md:pt-16">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-foreground md:text-5xl">{copy.title}</h1>
            <p className="mt-4 text-lg leading-relaxed text-slate-text md:text-xl">{copy.subhead}</p>
          </div>
          {/* What every plan includes, shown before the prices (T-214h). */}
          <div className="mx-auto w-full max-w-4xl">
            <IconRow items={EVERY_PLAN_ICONS.map((icon, index) => ({ icon, label: words.everyPlan[index] ?? '' }))} />
          </div>
          <PricingPlans
            markets={marketPricings(words.market)}
            plans={cards}
            marketLabel={words.marketLabel}
            dealCostTitle={words.dealCostTitle}
            columns={words.columns}
            capNote={words.capNote}
            everyDeal={words.everyDeal}
          />
          <p className="text-center text-slate-text">
            <Emphasis text={fill(words.teamYear, { size: year.size, single: year.single, plan: year.plan, creditUsed: year.creditUsed, billed: year.billed })} />
          </p>
          <p className="text-center text-slate-text">
            <Emphasis
              text={fill(words.venture, { name: venture.name, price: venture.price ?? '', cadence: venture.cadence, alternatives: venture.alternatives.join(words.or), first: venture.includes[0] ?? '' })}
            />
          </p>
        </div>
      </section>
      <Section title={words.questionsTitle}>
        <div className="flex max-w-3xl flex-col divide-y divide-foreground/10 rounded-2xl border border-foreground/10">
          {copy.questions.map((item) => (
            <details key={item.q} className="group p-5 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex min-h-6 cursor-pointer list-none items-center justify-between gap-4 font-bold">
                {item.q}
                <span aria-hidden className="text-indigo-ink transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 leading-relaxed text-slate-text">{item.a}</p>
            </details>
          ))}
        </div>
      </Section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
