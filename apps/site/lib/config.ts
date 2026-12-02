import { z } from 'zod';

/**
 * Build-time, public settings. Calls to action that need them render only
 * when they are set: the site never ships a placeholder address or URL.
 */
const schema = z.object({
  NEXT_PUBLIC_APP_URL: z.url().optional(),
  NEXT_PUBLIC_CONTACT_EMAIL: z.email().optional(),
  /**
   * `public` (default): the production site, open to search engines and AI assistants.
   * `none`: an environment's copy (dev, qa, stage), never indexed.
   */
  NEXT_PUBLIC_SITE_INDEXING: z.enum(['public', 'none']).default('public'),
  /**
   * Cloudflare Web Analytics site token (T-085): public, cookieless, no personal data.
   * Letters and digits only, since it is written into an HTML attribute.
   */
  NEXT_PUBLIC_CF_BEACON_TOKEN: z.string().regex(/^[A-Za-z0-9]{16,64}$/).optional(),
  /**
   * T-088, docs/runbooks/marketing.md. `on` publishes the three audience pages (/for/...): navigation,
   * sitemap, llms.txt and indexing. Unset (the default): they build and open by direct URL, noindex.
   */
  SITE_MARKETING_PAGES: z.enum(['on', 'off']).default('off'),
  /** `on` opens the guide request form on those pages (the API's MARKETING_ENABLED must be on too). */
  MARKETING_ENABLED: z.enum(['on', 'off']).default('off'),
});

export interface SiteConfig {
  /** The app's /login: existing organizations sign in. */
  loginUrl: string | null;
  /** The app's /signup: a new organization is created and picks its sign-in method. */
  signUpUrl: string | null;
  /** mailto: link to Pactlab: the fallback on the Book a demo page when the form cannot post (no app address). */
  contactHref: string | null;
  /** T-214g: where the Book a demo form posts (the app's /demo/request); null when the app's address is not set. */
  demoRequestUrl: string | null;
  /** T-214g: the site has a way to book a demo (the form, or the email fallback): the main button opens /demo. */
  demoAvailable: boolean;
  /** False on an environment's copy of the site: robots.txt disallows everything and pages carry noindex. */
  indexed: boolean;
  /** The help chat (T-175), served by the app at /assistant; null when the app's address is not set. */
  assistantUrl: string | null;
  /** Cloudflare Web Analytics token; null means no analytics script at all. */
  analyticsToken: string | null;
  /** Where the reseller application form posts (T-093): the app's /partners/apply; null when the app's address is not set. */
  resellerApplyUrl: string | null;
  /** T-088: the audience pages are published (in navigation, sitemap and llms.txt, and indexed). */
  marketingPages: boolean;
  /** T-088: where the guide form posts (the app's /guides/request); null while marketing is off or the app's address is not set. */
  guideRequestUrl: string | null;
}

export function siteConfig(source: Record<string, string | undefined> = process.env): SiteConfig {
  const blankToUndefined = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);
  const parsed = schema.parse({
    NEXT_PUBLIC_APP_URL: blankToUndefined(source['NEXT_PUBLIC_APP_URL']),
    NEXT_PUBLIC_CONTACT_EMAIL: blankToUndefined(source['NEXT_PUBLIC_CONTACT_EMAIL']),
    NEXT_PUBLIC_SITE_INDEXING: blankToUndefined(source['NEXT_PUBLIC_SITE_INDEXING']),
    NEXT_PUBLIC_CF_BEACON_TOKEN: blankToUndefined(source['NEXT_PUBLIC_CF_BEACON_TOKEN']),
    SITE_MARKETING_PAGES: blankToUndefined(source['SITE_MARKETING_PAGES']),
    MARKETING_ENABLED: blankToUndefined(source['MARKETING_ENABLED']),
  });
  return {
    loginUrl: parsed.NEXT_PUBLIC_APP_URL ? new URL('/login', parsed.NEXT_PUBLIC_APP_URL).toString() : null,
    signUpUrl: parsed.NEXT_PUBLIC_APP_URL ? new URL('/signup', parsed.NEXT_PUBLIC_APP_URL).toString() : null,
    contactHref: parsed.NEXT_PUBLIC_CONTACT_EMAIL
      ? `mailto:${parsed.NEXT_PUBLIC_CONTACT_EMAIL}?subject=${encodeURIComponent('Pactlab pilot')}`
      : null,
    demoRequestUrl: parsed.NEXT_PUBLIC_APP_URL ? new URL('/demo/request', parsed.NEXT_PUBLIC_APP_URL).toString() : null,
    demoAvailable: Boolean(parsed.NEXT_PUBLIC_APP_URL || parsed.NEXT_PUBLIC_CONTACT_EMAIL),
    indexed: parsed.NEXT_PUBLIC_SITE_INDEXING === 'public',
    assistantUrl: parsed.NEXT_PUBLIC_APP_URL ? new URL('/assistant', parsed.NEXT_PUBLIC_APP_URL).toString() : null,
    analyticsToken: parsed.NEXT_PUBLIC_CF_BEACON_TOKEN ?? null,
    resellerApplyUrl: parsed.NEXT_PUBLIC_APP_URL ? new URL('/partners/apply', parsed.NEXT_PUBLIC_APP_URL).toString() : null,
    marketingPages: parsed.SITE_MARKETING_PAGES === 'on',
    guideRequestUrl: parsed.NEXT_PUBLIC_APP_URL && parsed.MARKETING_ENABLED === 'on' ? new URL('/guides/request', parsed.NEXT_PUBLIC_APP_URL).toString() : null,
  };
}
