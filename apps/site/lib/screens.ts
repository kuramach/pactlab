import type { Locale } from './i18n/locales';
import manifestJson from './screens.manifest.json';

/**
 * The site's product screens (T-214h): real app screens on synthetic data, one thing each, captured in every
 * language by the app walk (apps/e2e/site-screens) and encoded by scripts/screens.ts. Pages show only these;
 * `screens.test.ts` fails a page that names a screen the manifest does not hold, in any language.
 *
 * A screen is a fixed 16:10 frame (800 × 500 CSS pixels in the app, 1600 × 1000 captured). The site serves it at
 * 800 and 1600 pixels wide, as AVIF and WebP with a PNG fallback.
 */
export const SCREEN_LOCALES = ['en', 'de', 'fr', 'ja'] as const satisfies readonly Locale[];
export const SCREEN_WIDTHS = [800, 1600] as const;

/** Every screen the walk knows how to take. A page may use one only once the manifest holds it. */
export const SCREEN_IDS = [
  'finding-citation',
  'evidence-trail',
  'valuation-bridge',
  'trust-badge',
  'rent-roll',
  'forensics',
  'disclosure-before-nda',
  'disclosure-after-nda',
  'rinse-window',
  'confirmation-pass',
  'excel-export',
  'raise-offers',
  'industry-hotels',
  'industry-software-saas',
  'industry-fintech',
  'industry-healthcare',
  'industry-small-clinics',
  'industry-hospitals',
  'industry-commercial-property',
  'industry-telecom-media',
  'industry-professional-services',
  'industry-pharma-biotech',
  'industry-ecommerce-dtc',
  'industry-music-rights',
  'industry-energy-generation',
  'industry-startup-spv',
] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

export interface ScreenShot {
  /** Captured pixel size (twice the frame). */
  readonly width: number;
  readonly height: number;
  /** Each callout's point on the frame, as shares of its width and height. */
  readonly callouts: readonly (readonly [number, number])[];
  /** Where in the app it was taken (ids replaced), for the record. */
  readonly path: string;
  readonly capturedAt: string;
  /** Encoded size per `<format>-<width>`. */
  readonly bytes: Readonly<Record<string, number>>;
}
export type ScreenManifest = Partial<Record<string, Partial<Record<string, ScreenShot>>>>;

export const SCREEN_MANIFEST = manifestJson as unknown as ScreenManifest;

/** The screen in this language; every language is captured, so a missing one is a build error, not a fallback. */
export function screenShot(id: ScreenId, locale: Locale): ScreenShot {
  const shot = SCREEN_MANIFEST[id]?.[locale];
  if (!shot) throw new Error(`Screen ${id} has not been captured in ${locale}: run pnpm --filter @pactlab/site site:screens`);
  return shot;
}

/** Whether every language holds this screen. */
export const hasScreen = (id: string): id is ScreenId => SCREEN_LOCALES.every((locale) => Boolean(SCREEN_MANIFEST[id]?.[locale]));

export const screenFile = (id: ScreenId, locale: Locale, width: number, format: 'avif' | 'webp' | 'png') => `/screens/${locale}/${id}-${width}.${format}`;

/** The industry pages' own screens: an industry shows its demo's screen once the walk has taken it. */
export function industryScreen(slug: string): ScreenId | null {
  const id = INDUSTRY_SCREEN_OVERRIDES[slug] ?? `industry-${slug}`;
  return hasScreen(id) ? id : null;
}

/**
 * Industries whose screen is one of the product screens: multifamily's is its rent roll, read from the seller's system;
 * a venture raise's is its investors' offers through the round model (the founder's side has no figures card).
 */
const INDUSTRY_SCREEN_OVERRIDES: Readonly<Record<string, ScreenId>> = { multifamily: 'rent-roll', 'venture-raise': 'raise-offers' };

/** The product screens with their own words (the industry screens share one set, filled with the industry's name). */
export type ProductScreenId = Exclude<ScreenId, `industry-${string}`>;
export const isIndustryScreen = (id: ScreenId): id is Exclude<ScreenId, ProductScreenId> => id.startsWith('industry-');
