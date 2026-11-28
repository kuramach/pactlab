/**
 * The reseller program's markets (T-093 Part 7, Kumar 2026-11-26 and 2026-11-28): the language its
 * page, kit and agreement are presented in, and the currency a reseller there is usually paid in.
 * Commissions accrue in whatever was collected; this is only the default payout currency.
 */
export const RESELLER_MARKETS = {
  US: { language: 'en', payoutCurrency: 'USD' },
  GB: { language: 'en', payoutCurrency: 'GBP' },
  DE: { language: 'de', payoutCurrency: 'EUR' },
  FR: { language: 'fr', payoutCurrency: 'EUR' },
  JP: { language: 'ja', payoutCurrency: 'JPY' },
  IN: { language: 'en', payoutCurrency: 'INR' },
  AU: { language: 'en', payoutCurrency: 'AUD' },
  CA: { language: 'en', payoutCurrency: 'CAD' },
} as const satisfies Record<string, { language: 'en' | 'de' | 'fr' | 'ja'; payoutCurrency: string }>;

export type ResellerMarket = keyof typeof RESELLER_MARKETS;
export const RESELLER_MARKET_CODES = Object.keys(RESELLER_MARKETS) as ResellerMarket[];
export type ResellerLanguage = (typeof RESELLER_MARKETS)[ResellerMarket]['language'];

export const isResellerMarket = (value: string): value is ResellerMarket => value in RESELLER_MARKETS;
