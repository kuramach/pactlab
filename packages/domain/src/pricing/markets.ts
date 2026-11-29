/**
 * The markets a pact is priced in (T-195). A price book is keyed by market, not currency: Germany and
 * France share the euro and hold different books, because French diligence fees run structurally below
 * German ones (docs/pricing-research.md, 2026-11-28). The currency is an attribute of the market, and a
 * pact's book is selected by its market; its currency follows the book. Codes are ISO 3166-1 alpha-2.
 */
export const PRICING_MARKETS = ['US', 'GB', 'DE', 'FR', 'JP', 'IN', 'CA', 'AU'] as const;
export type PricingMarket = (typeof PRICING_MARKETS)[number];

/** Each market's currency (ISO 4217). */
export const PRICING_MARKET_CURRENCY = {
  US: 'USD',
  GB: 'GBP',
  DE: 'EUR',
  FR: 'EUR',
  JP: 'JPY',
  IN: 'INR',
  CA: 'CAD',
  AU: 'AUD',
} as const satisfies Record<PricingMarket, string>;

export function isPricingMarket(value: string): value is PricingMarket {
  return (PRICING_MARKETS as readonly string[]).includes(value);
}

/** The currency a market's book is written in. */
export function marketCurrency(market: PricingMarket): string {
  return PRICING_MARKET_CURRENCY[market];
}

/** The markets that price in a currency (two for the euro). */
export function marketsOfCurrency(currency: string): PricingMarket[] {
  return PRICING_MARKETS.filter((market) => PRICING_MARKET_CURRENCY[market] === currency);
}

/**
 * The market a currency names on its own, or null when it names none or several (EUR: Germany or
 * France). A quote that gives only a currency is priced by this market; for the euro it must say which.
 */
export function soleMarketOf(currency: string): PricingMarket | null {
  const markets = marketsOfCurrency(currency);
  return markets.length === 1 ? (markets[0] ?? null) : null;
}
