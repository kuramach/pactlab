import type { BillingView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { CreditCard } from 'lucide-react';
import { COMPANY_TYPE_LABELS, type CompanyType, formatAmount } from '@pactlab/domain';
import { apiGet } from '../deals/_lib/api';
import { getI18n } from '../../../lib/i18n/server';
import type { Messages } from '../../../lib/i18n';
import { openPortal, redeemPromo, startCheckout } from './billing-actions';

const STATUS_VARIANT: Record<BillingView['status'], 'calculation' | 'danger' | 'draft' | 'neutral'> = { NONE: 'neutral', ACTIVE: 'calculation', PAST_DUE: 'danger', CANCELED: 'draft' };
const STATUS_KEY: Record<BillingView['status'], keyof Messages['appSettings']['billing']['status']> = { NONE: 'none', ACTIVE: 'active', PAST_DUE: 'pastDue', CANCELED: 'canceled' };
/** Pactlab's own price book, in its currency, by symbol: `$2,500` (shared formatter, T-170). */
const usd = (amount: string, currency: string) => formatAmount(amount, currency, { display: 'symbol', fraction: 'none' });

/** Settings → Billing (T-087): plan, what's left, and the ways to pay. Stripe hosts every payment page. */
export async function BillingCard({ outcome }: { outcome?: string }) {
  const result = await apiGet<BillingView>('/v1/billing');
  if (result.kind !== 'ok') return null;
  const view = result.data;
  const t = await getI18n();
  const c = t.m.appSettings.billing;
  const KIND: Record<string, string> = { PACT: c.kinds.pact, VENTURE_ROUND: c.kinds.ventureRound, SELL_SIDE: c.kinds.sale };
  const credits = Object.entries(
    view.credits.reduce<Record<string, number>>((all, credit) => {
      const label = `${KIND[credit.kind] ?? credit.kind}${credit.packs.length ? ` (${credit.packs.map((pack) => COMPANY_TYPE_LABELS[pack as CompanyType] ?? pack).join(', ')})` : ''}`;
      return { ...all, [label]: (all[label] ?? 0) + 1 };
    }, {}),
  );
  const message = outcome ? (c.messages as Record<string, string>)[outcome] : undefined;
  return (
    <Card id="billing" section="billing">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="h-4 w-4" aria-hidden /> {c.title}
        </CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {message ? (
          <p role="status" className="rounded-md border border-border bg-muted px-3 py-2">
            {message}
          </p>
        ) : null}
        {view.status === 'PAST_DUE' ? (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-900">
            {c.pastDue} {view.canManage ? c.pastDueManage : c.pastDueAsk}
          </p>
        ) : null}
        <dl className="grid gap-2 sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted-foreground">{c.plan}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {view.pilot ? <Badge variant="calculation">{c.pilot}</Badge> : view.plan ? view.plan.name : c.payPerPact}
            {!view.pilot ? <Badge variant={STATUS_VARIANT[view.status]}>{c.status[STATUS_KEY[view.status]]}</Badge> : null}
            {view.periodEnd ? <span className="text-xs text-muted-foreground">{t.fill(c.renews, { date: view.periodEnd.slice(0, 10) })}</span> : null}
          </dd>
          <dt className="text-muted-foreground">{c.pactsLeft}</dt>
          <dd data-testid="pacts-left">
            {view.pilot
              ? c.unlimited
              : [view.allowanceLeft !== null ? t.fill(c.thisPeriod, { count: view.allowanceLeft }) : null, ...credits.map(([label, count]) => t.plural(count, c.prepaid, { label }))].filter(Boolean).join(' · ') || c.none}
          </dd>
          {view.pendingPromo ? (
            <>
              <dt className="text-muted-foreground">{c.promoCode}</dt>
              <dd>
                <Badge variant="neutral" className="font-mono">
                  {view.pendingPromo}
                </Badge>{' '}
                {c.appliesNext}
              </dd>
            </>
          ) : null}
        </dl>
        {!view.enforced ? <p className="text-xs text-muted-foreground">{c.notCharged}</p> : null}
        {view.canManage && !view.pilot ? (
          <>
            <ul className="grid gap-3 sm:grid-cols-2" aria-label={c.plans}>
              {view.plans.map((plan) => (
                <li key={plan.key} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                  <span className="font-semibold">{plan.name}</span>
                  <span className="text-lg font-bold">
                    {usd(plan.price.amount, plan.price.currency)}
                    <span className="text-sm font-normal text-muted-foreground">{plan.price.interval ? ` / ${plan.price.interval}` : ` ${c.oneTime}`}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{plan.summary}</span>
                  <form action={startCheckout.bind(null, plan.key)} className="mt-auto">
                    <Button type="submit" size="sm" variant={plan.key === 'PACT' ? 'default' : 'outline'} aria-label={t.fill(c.buyLabel, { plan: plan.name })}>
                      {plan.price.interval ? c.subscribe : c.buy}
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-end gap-3">
              <form action={redeemPromo} className="flex items-end gap-2">
                <label className="flex flex-col gap-1 font-medium">
                  {c.havePromo}
                  <input name="code" required maxLength={40} pattern="[A-Za-z0-9-]{4,40}" className="w-48 rounded-md border border-border bg-background px-3 py-2 uppercase" />
                </label>
                <Button type="submit" size="sm" variant="outline">
                  {c.apply}
                </Button>
              </form>
              {view.hasCustomer ? (
                <form action={openPortal}>
                  <Button type="submit" size="sm" variant="ghost">
                    {c.manage}
                  </Button>
                </form>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{c.firm}</p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
