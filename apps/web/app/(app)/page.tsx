import {
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Glossed,
  IconTile,
  PageHeader,
  Section,
  Stat,
} from '@pactlab/ui';
import { BrandPrompt, brandPromptDue } from './_lib/brand-prompt';
import { needsYou } from './_lib/needs-you';
import { HomeFeatureCards } from './_lib/feature-cards/home-cards';
import {
  Activity,
  ArrowRight,
  Briefcase,
  Building2,
  Compass,
  Plus,
  Scale,
  Search,
} from 'lucide-react';
import Link from 'next/link';
import { getSessionContext, shownOrganization } from '../../lib/session';
import { BarChart, CHART_COLORS, DonutChart } from './_lib/charts';
import { apiGet, dealsApi, type DealListItem } from './deals/_lib/api';
import { partyLabel } from './deals/_lib/labels';
import { getI18n } from '../../lib/i18n/server';
import { formatMoney } from './metrics/_lib/format';
import type { ScenarioView } from './valuation/_lib/view';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const STAGE_COLORS: Record<string, string> = {
  SCREENING: CHART_COLORS.slate,
  DILIGENCE: CHART_COLORS.indigo,
  NEGOTIATION: CHART_COLORS.amber,
  SIGNED: CHART_COLORS.teal,
  CLOSED: CHART_COLORS.navy,
};

/** Sextant's headline value per deal: the approved scenario, else the latest run, after accepted risks. */
async function sextantValue(deal: DealListItem): Promise<string | null> {
  if (!deal.askingPrice) return null;
  const scenarios = await apiGet<{ items: ScenarioView[] }>(
    `/v1/deals/${deal.id}/valuation/scenarios`,
  );
  if (scenarios.kind !== 'ok') return null;
  const compared = scenarios.data.items.filter((view) => view.askingComparison?.comparable);
  const headline = compared.find((view) => view.scenario.status === 'APPROVED') ?? compared[0];
  return headline?.askingComparison?.comparable
    ? headline.askingComparison.afterRisks.value.amount
    : null;
}

/**
 * Home (T-213c, mock A4): what needs you today first, one prompt at a time, then your pacts; the pictures across
 * them come last. One Start a Pact, in the header.
 */
export default async function HomePage() {
  const session = await getSessionContext();
  const t = await getI18n();
  const c = t.m.appHome;
  const STAGE_LABELS = t.m.common.stages as Record<string, string>;
  const DEAL_TYPE_LABELS = t.m.common.dealTypes as Record<string, string>;
  if (session.kind !== 'signed-in') {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader tone="navy" title={c.welcome} description={c.tagline} />
        <EmptyState
          title={c.signInTitle}
          description={c.signInDescription}
          action={
            <a href="/login" className={buttonVariants()}>
              {c.signIn}
            </a>
          }
        />
      </div>
    );
  }
  // Counts come from every pact; the chart from the newest page.
  const [deals, summary] = await Promise.all([dealsApi.list({ limit: 50 }), dealsApi.summary()]);
  const items = deals.kind === 'ok' ? deals.data.items : [];
  const counts =
    summary.kind === 'ok'
      ? summary.data
      : { total: items.length, active: 0, byStage: {} as Record<string, number> };
  const firstName =
    session.displayName
      .replace(/\(.*?\)/g, '')
      .trim()
      .split(/\s+/)[0] ?? '';
  // One chart, one currency (T-170): the first priced deal's. Pacts priced in other currencies are named, never
  // converted or plotted on the same axis.
  const currency = items.find((deal) => deal.askingPrice)?.askingPrice?.currency ?? 'USD';
  const priced = items.filter((deal) => deal.askingPrice?.currency === currency).slice(0, 8);
  const otherCurrencies = [
    ...new Set(
      items.flatMap((deal) =>
        deal.askingPrice && deal.askingPrice.currency !== currency
          ? [deal.askingPrice.currency]
          : [],
      ),
    ),
  ];
  // A guest never sees Sextant (T-213c, item 4): it is the buyer's analysis.
  const sextant = session.guest ? [] : await Promise.all(priced.map(sextantValue));
  const stages = Object.entries(counts.byStage);
  const [todo, brandDue] = await Promise.all([
    needsYou(items, t),
    session.guest ? false : brandPromptDue(),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        tone="navy"
        eyebrow={shownOrganization(session).name ?? undefined}
        title={firstName ? t.fill(c.welcomeBackName, { name: firstName }) : c.welcomeBack}
        description={
          items.length === 0
            ? c.tagline2
            : todo.length > 0
              ? t.plural(todo.length, c.needsYouCount)
              : c.nothingNeedsYou
        }
        actions={
          session.guest ? null : (
            <Link href="/pacts/new" className={buttonVariants()}>
              <Plus aria-hidden className="h-4 w-4" />
              {c.start}
            </Link>
          )
        }
      />

      {/* One prompt at a time (T-213c): the brand setup ask while it is due, What's new otherwise. */}
      {session.guest ? null : brandDue ? <BrandPrompt /> : <HomeFeatureCards />}

      {todo.length > 0 ? (
        <Section title={c.needsYou}>
          <Card>
            <CardContent className="divide-y divide-border p-0">
              {todo.map((item) => (
                <div
                  key={item.dealId}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
                >
                  <span className="min-w-0">
                    <Link href={`/deals/${item.dealId}`} className="font-bold hover:underline">
                      {item.pact}
                    </Link>
                    <span className="text-muted-foreground">: </span>
                    {item.step.title}
                  </span>
                  <Link
                    href={item.step.href}
                    className={buttonVariants({ size: 'sm', variant: 'outline' })}
                  >
                    {item.step.action}
                  </Link>
                </div>
              ))}
            </CardContent>
          </Card>
        </Section>
      ) : null}

      <Section
        title={c.recent}
        actions={
          <Link
            href="/deals"
            className="flex items-center gap-1 text-sm font-bold text-indigo-ink hover:underline"
          >
            {c.allDeals} <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
        }
      >
        {items.length === 0 ? (
          <EmptyState
            title={c.noDeals}
            description={session.guest ? c.noDealsGuest : c.noDealsDescription}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.slice(0, 6).map((deal) => {
              const buyer = deal.parties?.find((party) => party.role === 'BUYER');
              const seller = deal.parties?.find((party) => party.role === 'SELLER');
              return (
                <Link key={deal.id} href={`/deals/${deal.id}`} className="group">
                  <Card className="h-full transition hover:-translate-y-0.5 hover:border-indigo hover:shadow-lg hover:shadow-indigo/10">
                    <CardContent className="flex h-full flex-col gap-4 p-5">
                      <div className="flex items-start gap-3">
                        <IconTile accent="navy">
                          <Building2 />
                        </IconTile>
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="font-bold group-hover:text-indigo-ink">{deal.name}</span>
                          <span className="truncate text-sm text-muted-foreground">
                            {buyer && seller
                              ? `${partyLabel(buyer)} → ${partyLabel(seller)}`
                              : deal.targetName}
                          </span>
                        </div>
                        <Badge>{STAGE_LABELS[deal.stage] ?? deal.stage}</Badge>
                      </div>
                      <div className="mt-auto flex items-end justify-between gap-2 border-t border-foreground/10 pt-3">
                        <span className="text-xs font-semibold text-slate-text">
                          {DEAL_TYPE_LABELS[deal.transactionType] ?? deal.transactionType}
                        </span>
                        {deal.askingPrice ? (
                          <span className="flex flex-col items-end">
                            <span className="text-label font-bold uppercase tracking-wide text-slate-text">
                              {c.asking}
                            </span>
                            <span className="font-mono text-base font-bold" data-numeric>
                              {formatMoney({
                                amount: deal.askingPrice.amount,
                                currency: deal.askingPrice.currency,
                              })}
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">{c.noAskingPrice}</span>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </Section>

      {items.length > 0 ? (
        <Section title={c.acrossPacts}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label={c.myDeals} value={counts.total} icon={<Briefcase />} accent="indigo" />
            <Stat label={c.active} value={counts.active} icon={<Activity />} accent="teal" />
            <Stat
              label={c.inDiligence}
              value={counts.byStage['DILIGENCE'] ?? 0}
              icon={<Search />}
              accent="amber"
            />
            {session.guest ? null : (
              <Stat
                label={c.pricesTested}
                value={priced.length}
                hint={c.pricesTestedHint}
                icon={<Scale />}
                accent="navy"
              />
            )}
          </div>

          {items.length > 0 ? (
            <div className={`grid gap-6 ${session.guest ? '' : 'lg:grid-cols-[1.6fr_1fr]'}`}>
              {session.guest ? null : (
                <Card>
                  <CardHeader className="flex flex-row items-center gap-3">
                    <IconTile accent="indigo">
                      <Compass />
                    </IconTile>
                    <div>
                      <CardTitle>{c.chartTitle}</CardTitle>
                      <p className="text-sm text-muted-foreground">
                        {t.fill(c.chartDescription, { currency })}
                        {otherCurrencies.length > 0
                          ? ` ${t.fill(c.otherCurrencies, { currencies: otherCurrencies.join(', ') })}`
                          : ''}
                      </p>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {priced.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{c.recordPrices}</p>
                    ) : (
                      <BarChart
                        label={c.chartLabel}
                        categories={priced.map((deal) => deal.name)}
                        currency={currency}
                        series={[
                          {
                            name: c.askingPrice,
                            values: priced.map((deal) => deal.askingPrice?.amount ?? null),
                            color: CHART_COLORS.amber,
                          },
                          {
                            name: c.sextantAfterRisks,
                            values: sextant,
                            color: CHART_COLORS.indigo,
                          },
                        ]}
                      />
                    )}
                  </CardContent>
                </Card>
              )}
              <Card>
                <CardHeader className="flex flex-row items-center gap-3">
                  <IconTile accent="teal">
                    <Activity />
                  </IconTile>
                  <CardTitle>{c.byStage}</CardTitle>
                </CardHeader>
                <CardContent>
                  <DonutChart
                    label={c.byStageLabel}
                    centerLabel={String(items.length)}
                    slices={stages.map(([stage, count]) => ({
                      name: STAGE_LABELS[stage] ?? stage,
                      value: count,
                      color: STAGE_COLORS[stage] ?? CHART_COLORS.slate,
                    }))}
                  />
                </CardContent>
              </Card>
            </div>
          ) : null}
        </Section>
      ) : null}

      {/* How Pactlab works, until the first pact exists. */}
      {items.length > 0 ? null : (
        <Section title={c.how} description={c.howDescription}>
          <ol className="flex flex-wrap items-center gap-2 text-sm">
            {Object.values(c.loop).map((step, index, steps) => (
              <li key={step} className="flex items-center gap-2">
                <span className="rounded-full border border-indigo/30 bg-card px-3 py-1.5 font-semibold text-foreground shadow-sm">
                  <Glossed text={step} />
                </span>
                {index < steps.length - 1 ? (
                  <ArrowRight aria-hidden className="h-3.5 w-3.5 text-indigo" />
                ) : null}
              </li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}
