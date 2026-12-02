import type { Metadata } from 'next';
import { IconRow } from '../../../components/visuals';
import type { IconName } from '../../../lib/icons';
import Link from 'next/link';
import { CtaBand, demoHref, SignUpLink } from '../../../components/cta';
import { Section } from '../../../components/page-hero';
import { PricingPlans, type PlanCard } from '../../../components/pricing-plans';
import { siteConfig } from '../../../lib/config';
import { PILOT, PLANS, PRICING, TEAM_YEAR } from '../../../lib/content';
import { MARKET_PRICING, teamSignUpUrl } from '../../../lib/pricing-page';
import { faqPageJsonLd, jsonLdScript, offerCatalogJsonLd, pageMetadata } from '../../../lib/seo';

export const metadata: Metadata = pageMetadata({ title: 'Pricing', description: PRICING.body, path: '/pricing' });

/**
 * Pricing (T-214 item 14, T-215b): three plans under a market switch, a worked table of what one deal costs,
 * then questions. One deal and Team are public and self-serve; Firm and Enterprise show only "from" their
 * discount and book a demo, never a commitment figure.
 */
/** What every plan includes: the icon row above the plans. */
const EVERY_PLAN = [
  { icon: 'Users', label: 'Unlimited users' },
  { icon: 'Layers', label: 'Every module and industry' },
  { icon: 'Handshake', label: 'Sellers and advisers join free' },
  { icon: 'Quote', label: 'Every finding cited' },
] as const satisfies readonly { icon: IconName; label: string }[];

export default function PricingPage() {
  // Get Team signs up on Team; Firm and Enterprise open the Book a demo form (T-214g) with the pricing
  // question already in its note, never an email app.
  const { demoAvailable, signUpUrl } = siteConfig();
  const plan = (id: (typeof PLANS)[number]['id']) => {
    const found = PLANS.find((entry) => entry.id === id);
    if (!found) throw new Error(`No ${id} plan`);
    return found;
  };
  const pact = plan('pact');
  const team = plan('team');
  const firm = plan('firm');
  const venture = plan('venture-raise');
  const getTeam = signUpUrl ? (
    <a href={teamSignUpUrl(signUpUrl)} className="inline-flex min-h-11 items-center rounded-lg bg-indigo px-5 py-3 font-bold text-navy hover:bg-indigo-soft">
      Get Team
    </a>
  ) : null;
  const bookDemo = demoAvailable ? (
    <Link href={demoHref('en', 'firm-pricing')} className="inline-flex min-h-11 items-center rounded-lg border border-foreground/25 px-5 py-3 font-bold text-foreground hover:border-foreground">
      Book a demo
    </Link>
  ) : null;
  const cards: PlanCard[] = [
    {
      id: pact.id,
      name: pact.name,
      audience: pact.audience,
      price: pact.price ?? '',
      note: 'plus a share of deal size, capped',
      includes: pact.includes.slice(1),
      action: <SignUpLink />,
    },
    // Team (T-215): the discount and the commitment come from the chosen market's book; the lines here
    // carry no money (the first, in US dollars, is the commitment the card shows per market).
    {
      id: team.id,
      name: team.name,
      audience: team.audience,
      price: team.price ?? '',
      note: '',
      includes: [team.includes[1] ?? '', ...team.includes.slice(3)],
      action: getTeam,
      highlighted: true,
    },
    // Firm and Enterprise (T-215b): "from" the book's Firm discount and talk to us; no commitment figure.
    { id: firm.id, name: firm.name, audience: firm.audience, price: firm.price ?? '', note: 'Talk to us', includes: firm.includes, action: bookDemo },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(offerCatalogJsonLd()) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPageJsonLd(PRICING.questions)) }} />
      <section className="bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-6 pb-16 pt-12 md:pt-16">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-foreground md:text-5xl">{PRICING.title}</h1>
            <p className="mt-4 text-lg leading-relaxed text-slate-text md:text-xl">{PRICING.subhead}</p>
          </div>
          {/* What every plan includes, shown before the prices (T-214h). */}
          <div className="mx-auto w-full max-w-4xl">
            <IconRow items={EVERY_PLAN} />
          </div>
          <PricingPlans
            markets={MARKET_PRICING}
            plans={cards}
            marketLabel="Show prices for"
            dealCostTitle="What one deal costs"
            columns={{ size: 'Deal size (enterprise value)', fixed: 'Fixed fee', share: 'Share of deal size', total: 'Price', team: 'On Team' }}
            capNote="cap"
          />
          <p className="text-center text-slate-text">
            {TEAM_YEAR.size} deals, a year of them: <strong className="text-foreground">{TEAM_YEAR.single}</strong> one at a time, <strong className="text-foreground">{TEAM_YEAR.plan}</strong> on Team ({TEAM_YEAR.creditUsed} prepaid credit used, {TEAM_YEAR.billed} billed at the Team rate).
          </p>
          <p className="text-center text-slate-text">
            Founders raising a round: <strong className="text-foreground">{venture.name}</strong>, {venture.price} {venture.cadence} ({venture.alternatives.join(' or ')}).{' '}
            {venture.includes[0]}.
          </p>
        </div>
      </section>
      <Section title="Questions">
        <div className="flex max-w-3xl flex-col divide-y divide-foreground/10 rounded-2xl border border-foreground/10">
          {PRICING.questions.map((item) => (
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
      <CtaBand title={PILOT.title} body={PILOT.body} />
    </>
  );
}
