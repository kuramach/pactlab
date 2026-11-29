import { z } from 'zod';
import { emailAssets } from '../email-login/branded-email';

/**
 * The marketing switches (T-088, docs/runbooks/marketing.md), validated at startup: an invalid value stops
 * the API rather than half-enabling anything.
 * - MARKETING_ENABLED: `on` takes guide requests from the website; unset or `off` (the default) takes none.
 * - MARKETING_POSTAL_ADDRESS: the physical address every marketing email carries (CAN-SPAM). Unset: no
 *   nurture email is ever sent; the confirmation (the download) still is.
 * - SITE_ORIGIN: the website, for the downloads and "Run a pact"; defaults to the site beside the app.
 */
const schema = z.object({
  MARKETING_ENABLED: z.enum(['on', 'off']).default('off'),
  MARKETING_POSTAL_ADDRESS: z.string().trim().min(10).max(300).regex(/^[^\r\n<>]+$/, 'one line, no markup').optional(),
  SITE_ORIGIN: z.url().optional(),
});

const blank = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);

export function marketingSettings(env: Record<string, string | undefined>, origins: { webOrigin: string; apiOrigin: string }) {
  const parsed = schema.parse({
    MARKETING_ENABLED: blank(env['MARKETING_ENABLED']),
    MARKETING_POSTAL_ADDRESS: blank(env['MARKETING_POSTAL_ADDRESS']),
    SITE_ORIGIN: blank(env['SITE_ORIGIN']),
  });
  return {
    capture: parsed.MARKETING_ENABLED === 'on',
    postalAddress: parsed.MARKETING_POSTAL_ADDRESS ?? null,
    siteOrigin: new URL(parsed.SITE_ORIGIN ?? emailAssets(origins.webOrigin).siteUrl).origin,
    apiOrigin: new URL(origins.apiOrigin).origin,
    scheduled: true,
  };
}
