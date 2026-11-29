/**
 * Re-mirror every subscription from Stripe (T-087): the nightly reconciliation, scheduled on stage and
 * live (T-087b, the BillingReconcile task), and safe to run any time. Stripe is the source of truth;
 * this corrects anything a missed webhook left behind. Reads only what it needs (the database, as the
 * runtime role and the schema owner, and Stripe's keys), so it runs on the reconcile task as it is.
 * Exits non-zero when a subscription could not be read, so a failed night shows in the task's exit code.
 */
import { applyDatabaseUrls } from '@pactlab/config';
import { StripeBillingProvider } from '@pactlab/connectors';
import { billing, createPrismaClient } from '@pactlab/db';
import pg from 'pg';
import { stripeKeys } from '../billing/stripe-keys';

applyDatabaseUrls();
const keys = stripeKeys(process.env);
if (!keys) {
  process.stdout.write('Stripe is not configured here; nothing to reconcile.\n');
  process.exit(0);
}
const runtimeUrl = process.env['DATABASE_URL'];
const ownerUrl = process.env['DATABASE_MIGRATION_URL'];
if (!runtimeUrl || !ownerUrl) {
  process.stderr.write('DATABASE_URL and DATABASE_MIGRATION_URL are required (the account list is operator-only)\n');
  process.exit(1);
}
const provider = new StripeBillingProvider(keys.secretKey, keys.webhookSecret);
const owner = new pg.Client({ connectionString: ownerUrl, options: '-c TimeZone=UTC' });
const prisma = createPrismaClient({ connectionString: runtimeUrl });
await owner.connect();
let unread = 0;
try {
  const { rows } = await owner.query<{ organization_id: string; subscription_id: string }>(
    'SELECT organization_id::text, subscription_id FROM app_billing_admin_accounts(NULL) WHERE subscription_id IS NOT NULL',
  );
  const plans = await billing.plans(prisma);
  let synced = 0;
  for (const row of rows) {
    // handled: counted, reported below and in the exit code; the other subscriptions still reconcile
    const snapshot = await provider.subscription(row.subscription_id).catch(() => null);
    if (!snapshot) {
      unread += 1;
      continue;
    }
    const planKey = plans.find((plan) => plan.stripePriceId === snapshot.priceId)?.key ?? null;
    if (await billing.setSubscription(prisma, { organizationId: row.organization_id, customerId: snapshot.customerId || null, subscriptionId: row.subscription_id, planKey, status: snapshot.status, periodStart: snapshot.periodStart, periodEnd: snapshot.periodEnd, newPeriod: snapshot.status === 'ACTIVE' })) synced += 1;
  }
  process.stdout.write(`Reconciled ${synced} of ${rows.length} subscriptions from Stripe; ${unread} could not be read.\n`);
} finally {
  await owner.end();
  await prisma.$disconnect();
}
if (unread > 0) process.exit(1);
