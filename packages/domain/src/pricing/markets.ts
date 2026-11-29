/**
 * Pricing markets (T-195): a price book is keyed by market (a country, ISO 3166-1 alpha-2), and its
 * currency is an attribute of the market. Germany and France share the euro and keep different books,
 * because French diligence fees run structurally below German ones (docs/pricing-research.md).
 * Which markets exist and what they charge in is structure; what they charge is data, in the stored books.
 */
export const PRICING_MARKET_CURRENCIES = [
  { market: 'US', currency: 'USD' },
  { market: 'GB', currency: 'GBP' },
  { market: 'DE', currency: 'EUR' },
  { market: 'FR', currency: 'EUR' },
  { market: 'JP', currency: 'JPY' },
  { market: 'IN', currency: 'INR' },
  { market: 'CA', currency: 'CAD' },
  { market: 'AU', currency: 'AUD' },
] as const;
export type PricingMarket = (typeof PRICING_MARKET_CURRENCIES)[number]['market'];

const MARKET_CODE = /^[A-Z]{2}$/;

export function isMarketCode(value: string): boolean {
  return MARKET_CODE.test(value);
}

/** The currency a known pricing market charges in; null for a market Pactlab does not price. */
export function marketCurrency(market: string): string | null {
  return PRICING_MARKET_CURRENCIES.find((entry) => entry.market === market)?.currency ?? null;
}

/**
 * The one market that prices a currency, for requests that name only a currency (before T-195 a book
 * was keyed by currency). Null when the currency has several markets (EUR: Germany and France) or none:
 * the caller must name the market, never guess it.
 */
export function marketForCurrency(currency: string): string | null {
  const markets = PRICING_MARKET_CURRENCIES.filter((entry) => entry.currency === currency);
  return markets.length === 1 ? (markets[0]?.market ?? null) : null;
}
