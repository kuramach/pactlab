/**
 * Appearance (T-213h, review item 28): Pactlab follows the device's light or dark setting unless the person chose
 * one. The choice is kept on the device (a cookie the app reads when it renders), and becomes `data-theme` on <html>;
 * with no choice there is no attribute and the stylesheet follows `prefers-color-scheme`.
 */
export const APPEARANCES = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCES)[number];

export const APPEARANCE_COOKIE = 'pactlab_theme';
/** A year, like the language cookie. */
export const APPEARANCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isAppearance(value: unknown): value is Appearance {
  return typeof value === 'string' && (APPEARANCES as readonly string[]).includes(value);
}

/** The `data-theme` attribute for a stored choice: none for "system" or anything unrecognised. */
export function themeAttribute(choice: string | null | undefined): 'light' | 'dark' | undefined {
  return choice === 'light' || choice === 'dark' ? choice : undefined;
}
