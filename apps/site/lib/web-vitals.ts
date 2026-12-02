/**
 * The site's speed budget (T-214 item 24): Google's "good" Core Web Vitals, for phones, at the 75th percentile
 * of real visits. The field figures come from Cloudflare Web Analytics (docs/runbooks/site-analytics.md, "Core
 * Web Vitals"); the site's end-to-end checks hold a lab version of the same numbers on a phone-sized screen.
 */
export const WEB_VITALS_BUDGET = {
  /** Largest Contentful Paint, milliseconds. */
  lcpMs: 2500,
  /** Interaction to Next Paint, milliseconds. */
  inpMs: 200,
  /** Cumulative Layout Shift, unitless. */
  cls: 0.1,
} as const;

/** The pages the budget is read on first: the doors most visitors come in by. */
export const WEB_VITALS_PAGES = ['/', '/pricing/', '/industries/', '/industries/multifamily/', '/product/'] as const;
