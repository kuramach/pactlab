import type { BillingView } from '@pactlab/contracts';
import Link from 'next/link';
import { apiGet } from '../deals/_lib/api';
import { getI18n } from '../../../lib/i18n/server';
import { Notice } from '@pactlab/ui';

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
    <aside aria-label={m.notices.pastDue.label} className="mb-4">
      <Notice
        tone="warning"
        title={m.notices.pastDue.title}
        action={
          <Link href="/settings/billing" className="font-medium underline">
            {m.notices.pastDue.link}
          </Link>
        }
      >
        {m.notices.pastDue.body}
      </Notice>
    </aside>
  );
}
