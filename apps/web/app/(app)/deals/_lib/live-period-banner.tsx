import type { I18n } from '../../../../lib/i18n';
import type { DealListItem } from './api';

/**
 * A pact past its live period (T-087b) is read-only: reads and exports work, every change is refused by
 * the API (PACT_READ_ONLY). Said once, under the pact's header, to everyone on it.
 */
export function LivePeriodBanner({ deal, t }: { deal: Pick<DealListItem, 'liveUntil' | 'readOnly'>; t: I18n }) {
  if (!deal.readOnly) return null;
  const words = t.m.notices.livePeriod;
  return (
    <aside aria-label={words.label} className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      <span className="font-semibold">{deal.liveUntil ? t.fill(words.title, { date: t.date(deal.liveUntil) }) : words.label}</span> {words.body}
    </aside>
  );
}
