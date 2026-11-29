/**
 * Stripe's keys (T-087), when both are set. A deployed secret starts as the placeholder `unset`
 * (T-087b), which counts as not set: no Stripe until the keys are put in.
 */
export function stripeKeys(env: { readonly STRIPE_SECRET_KEY?: string | undefined; readonly STRIPE_WEBHOOK_SECRET?: string | undefined }): { secretKey: string; webhookSecret: string } | null {
  const value = (raw: string | undefined) => (raw && raw.trim() !== '' && raw.trim() !== 'unset' ? raw.trim() : null);
  const secretKey = value(env.STRIPE_SECRET_KEY);
  const webhookSecret = value(env.STRIPE_WEBHOOK_SECRET);
  return secretKey && webhookSecret ? { secretKey, webhookSecret } : null;
}
