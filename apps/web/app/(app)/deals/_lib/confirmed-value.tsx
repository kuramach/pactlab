import { Badge } from '@pactlab/ui';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { EN, type I18n } from '../../../../lib/i18n';
import type { ConfirmedValueView } from '../../valuation/_lib/view';

/**
 * Accepted cushions beside the price: what the diligence confirmed. Buyer-only
 * (IC memo, walk-away confidence); it adds nothing to the price or the bridge.
 */
export function ConfirmedValue({ dealId, ledger, t = EN }: { dealId: string; ledger: ConfirmedValueView | undefined; t?: I18n }) {
  if (!ledger || ledger.items.length === 0) return null;
  const c = t.m.dealsHub.confirmed;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-teal/30 bg-teal/5 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheck aria-hidden className="h-4 w-4 text-teal" />
        <span className="font-bold">{c.title}</span>
        <Badge variant="neutral">{c.buyerOnly}</Badge>
      </div>
      <ul className="flex flex-col gap-1">
        {ledger.items.map((item) => (
          <li key={item.findingId} className="flex flex-wrap justify-between gap-2">
            <Link href={`/deals/${dealId}/findings/${item.findingId}`} className="text-indigo-ink hover:underline">
              {item.valueDriver}: {item.label}
            </Link>
            <span className="font-mono text-xs text-muted-foreground">
              {item.impliedValue
                ? `${t.money({ amount: item.impliedValue.low, currency: item.impliedValue.currency })}–${t.money({ amount: item.impliedValue.high, currency: item.impliedValue.currency })}`
                : c.driverConfirmed}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {ledger.totals.length > 0
          ? `${t.fill(ledger.unquantified ? c.confirmedPlus : c.confirmed, { amounts: ledger.totals.map((total) => `${t.money(total.low)}–${t.money(total.high)}`).join(', '), count: ledger.unquantified })} `
          : ''}
        {c.note}
      </p>
    </div>
  );
}
