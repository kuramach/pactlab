'use client';

import { BadgeCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { fill } from '../lib/i18n/localize';
import type { MarketPricing } from '../lib/pricing-page';

export interface PlanCard {
  id: string;
  name: string;
  audience: string;
  /** The price as shown; for one deal, the market's fixed fee replaces it. */
  price: string;
  /** Under the price: the cadence, or what the price leaves out. */
  note: string;
  includes: readonly string[];
  /** The card's one action, rendered on the server. */
  action: ReactNode;
  highlighted?: boolean;
}

const MARKET_PARAM = 'market';

/**
 * The Pricing page's plans and worked table (T-214 item 14, the review's pricing mock): a market switch over
 * three plans (one deal, Team and Firm and Enterprise; T-215b), one highlighted, and a table of what one deal costs in the chosen market, alone and on Team. Every figure is
 * worked out at build time from the market's price book (lib/pricing-page.ts); the switch only chooses.
 * The chosen market is kept in the address (`?market=GB`), so a link opens it.
 */
export function PricingPlans({
  markets,
  plans,
  marketLabel,
  dealCostTitle,
  columns,
  capNote,
  everyDeal = 'every deal · {commitment}',
}: {
  markets: readonly MarketPricing[];
  plans: readonly PlanCard[];
  marketLabel: string;
  dealCostTitle: string;
  columns: { size: string; fixed: string; share: string; total: string; team: string };
  capNote: string;
  /** Team's line under its price: `every deal · {commitment}`. */
  everyDeal?: string;
}) {
  const [market, setMarket] = useState(markets[0]?.market ?? 'US');
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get(MARKET_PARAM)?.toUpperCase();
    if (asked && markets.some((entry) => entry.market === asked)) setMarket(asked);
  }, [markets]);
  const choose = (next: string) => {
    setMarket(next);
    const url = new URL(window.location.href);
    if (next === markets[0]?.market) url.searchParams.delete(MARKET_PARAM);
    else url.searchParams.set(MARKET_PARAM, next);
    window.history.replaceState(null, '', url);
  };
  const chosen = markets.find((entry) => entry.market === market) ?? markets[0];
  if (!chosen) return null;
  // One deal shows the market's fixed fee, Team its commitment (T-215), and Firm and Enterprise only the floor
  // of their discount (T-215b), all from the market's book.
  const figures = (plan: PlanCard): { price: string; note: string } => {
    if (plan.id === 'pact') return { price: chosen.fixed, note: plan.note };
    if (plan.id === 'team') return { price: chosen.team.discount, note: fill(everyDeal, { commitment: chosen.team.commitment }) };
    if (plan.id === 'firm') return { price: chosen.firmFrom, note: plan.note };
    return { price: plan.price, note: plan.note };
  };

  return (
    <div className="flex flex-col gap-12">
      <fieldset className="mx-auto">
        <legend className="sr-only">{marketLabel}</legend>
        <div className="flex flex-wrap justify-center gap-1 rounded-3xl border border-foreground/10 bg-mist p-1">
          {markets.map((entry) => (
            <label
              key={entry.market}
              className="group relative inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 text-sm font-bold text-foreground has-[:checked]:bg-navy has-[:checked]:text-white dark:has-[:checked]:bg-indigo dark:has-[:checked]:text-navy has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-indigo"
            >
              <input type="radio" name="pricing-market" value={entry.market} checked={entry.market === chosen.market} onChange={() => choose(entry.market)} className="sr-only" />
              {entry.name}
              <span className="font-semibold opacity-70 dark:group-has-[:checked]:opacity-100">{entry.currency}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <ul className="grid gap-6 lg:grid-cols-3 lg:items-stretch">
        {plans.map((plan) => (
          <li
            key={plan.id}
            className={`relative flex flex-col gap-5 rounded-2xl bg-card p-7 ${plan.highlighted ? 'border-[3px] border-indigo shadow-lg lg:-my-4 lg:py-11' : 'border border-foreground/10'}`}
          >
            <div>
              <h3 className="text-xl font-extrabold text-foreground">{plan.name}</h3>
              <p className="text-sm text-slate-text">{plan.audience}</p>
            </div>
            <div>
              <p className="text-4xl font-extrabold tracking-tight text-foreground">{figures(plan).price}</p>
              <p className="mt-1 text-sm text-slate-text">{figures(plan).note}</p>
            </div>
            <ul className="flex flex-col gap-2 text-sm">
              {plan.includes.map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <BadgeCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-indigo-ink" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-2 [&>*]:w-full [&>*]:justify-center">{plan.action}</div>
          </li>
        ))}
      </ul>

      {/* On a phone the table keeps the size and the price; the sentence above it gives the fixed fee and the share. */}
      <section aria-labelledby="deal-cost" className="mt-6">
        <h2 id="deal-cost" className="text-3xl font-extrabold tracking-tight text-foreground">
          {dealCostTitle}
        </h2>
        <p className="mt-3 max-w-3xl text-lg leading-relaxed text-slate-text">{chosen.schedule}</p>
        <div className="mt-8 overflow-x-auto rounded-2xl border border-foreground/10">
          <table className="w-full text-left">
            <caption className="sr-only">
              {dealCostTitle} ({chosen.name}, {chosen.currency})
            </caption>
            <thead className="bg-navy text-sm text-white">
              <tr>
                <th scope="col" className="px-5 py-3 font-bold">{columns.size}</th>
                <th scope="col" className="hidden px-5 py-3 text-right font-bold sm:table-cell">{columns.fixed}</th>
                <th scope="col" className="hidden px-5 py-3 text-right font-bold sm:table-cell">{columns.share}</th>
                <th scope="col" className="px-5 py-3 text-right font-bold">{columns.total}</th>
                <th scope="col" className="px-5 py-3 text-right font-bold">{columns.team}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {chosen.rows.map((row) => (
                <tr key={row.size} className="border-t border-foreground/10 odd:bg-mist">
                  <th scope="row" className="px-5 py-3 font-semibold">{row.size}</th>
                  <td className="hidden px-5 py-3 text-right text-slate-text sm:table-cell">{row.fixed}</td>
                  <td className="hidden px-5 py-3 text-right text-slate-text sm:table-cell">
                    {row.share}
                    {row.capped ? <span className="ml-1 text-xs font-bold text-indigo-ink">{capNote}</span> : null}
                  </td>
                  <td className="px-5 py-3 text-right font-extrabold text-foreground">{row.total}</td>
                  <td className="px-5 py-3 text-right font-semibold text-indigo-ink">{row.team}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
