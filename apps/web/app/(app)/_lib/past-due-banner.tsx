import type { BillingView } from '@pactlab/contracts';
import Link from 'next/link';
import { apiGet } from '../deals/_lib/api';
import { getI18n } from '../../../lib/i18n/server';

/**
 * Past due (T-087b): for the organization's owners and admins, every page says so at the top with a
 * link to billing. Existing pacts stay open; only new pacts wait. It goes away once Stripe reports the
 * payment. Visibility only: the API decides what is allowed.
 */
export async function PastDueBanner() {
  const billing = await apiGet<BillingView>('/v1/billing');
  if (billing.kind !== 'ok' || billing.data.status !== 'PAST_DUE' || !billing.data.canManage) return null;
  const { m } = await getI18n();
  return (
    <aside aria-label={m.notices.pastDue.label} className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      <span className="font-semibold">{m.notices.pastDue.title}</span> {m.notices.pastDue.body}{' '}
      <Link href="/settings#billing" className="font-medium underline">
        {m.notices.pastDue.link}
      </Link>
    </aside>
  );
}
