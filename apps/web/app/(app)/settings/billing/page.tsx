import { EmptyState, PageHeader } from '@pactlab/ui';
import { getSessionContext } from '../../../../lib/session';
import { getI18n } from '../../../../lib/i18n/server';
import { BillingCard } from '../billing-card';
import { PartnerCodeCard } from '../partner-code-card';

// Per-organization data: never prerender.
export const dynamic = 'force-dynamic';

/** Settings → Billing (T-213d): the plan, what's left and how to pay, and the partner code. Stripe hosts every payment page. */
export default async function BillingSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const billingOutcome = search['billing'];
  const partnerOutcome = search['partner'];
  const session = await getSessionContext();
  const c = (await getI18n()).m.appSettings.page;
  const crumbs = [{ href: '/', label: c.home }, { href: '/settings', label: c.title }, { label: c.billingPage.title }];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader breadcrumbs={crumbs} title={c.billingPage.title} description={c.billingPage.description} />
      {session.kind !== 'signed-in' ? (
        <EmptyState title={c.signInRequired} description={c.signInDescription} />
      ) : session.organization ? (
        <>
          <BillingCard outcome={typeof billingOutcome === 'string' ? billingOutcome : undefined} />
          <PartnerCodeCard outcome={typeof partnerOutcome === 'string' ? partnerOutcome : undefined} />
        </>
      ) : (
        <EmptyState title={c.organization.none} description={c.organization.description} />
      )}
    </div>
  );
}
