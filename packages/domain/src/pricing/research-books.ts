import type { PriceBook } from './book';

/**
 * The local market price books Kumar approved on 2026-11-28 (docs/pricing-research.md, "Local market price
 * books"), as a reference record. The live books are the stored versions the migration seeded from these
 * numbers (T-195); nothing prices off this module. Tests check the seeded versions against it, and the
 * worked totals against the engine, so the record, the database and the doc cannot drift apart.
 *
 * Fixed fee, bands, cap and pilot are the research's. The allowances (documents and AI budget per band)
 * are not part of the research: documents are the USD book's, and the AI budget is the USD book's
 * converted at the research's FX snapshot and rounded to whole units, for Kumar to edit like any field.
 */
export const RESEARCH_APPROVED_ON = '2026-11-28';
export const RESEARCH_SOURCE = 'docs/pricing-research.md#local-market-price-books-researched-approved-2026-11-28';

type ResearchBook = Omit<PriceBook, 'version' | 'effectiveFrom'>;


function book(market: string, currency: string, figures: { fixedFee: string; bands: [string, string]; variableCap: string; pilotFlat: string; rounding: string; ai: [string, string, string, string] }): ResearchBook {
  const [base, first, second, open] = figures.ai;
  return {
    market,
    currency,
    fixedFee: figures.fixedFee,
    baseIncludes: { documents: 500, aiBudget: base },
    // 5 bps / 2 bps / 1 bp in every book; the thresholds are scaled to local deal sizes.
    bands: [
      { upTo: figures.bands[0], bps: '5', includes: { documents: 1000, aiBudget: first } },
      { upTo: figures.bands[1], bps: '2', includes: { documents: 2500, aiBudget: second } },
      { upTo: null, bps: '1', includes: { documents: 5000, aiBudget: open } },
    ],
    variableCap: figures.variableCap,
    pilotFlat: figures.pilotFlat,
    rounding: figures.rounding,
  };
}

/** The seven local books, version 1 of each market. The US book (T-177) is the reference and is not repeated here. */
export const RESEARCH_PRICE_BOOKS: readonly ResearchBook[] = [
  book('GB', 'GBP', { fixedFee: '4000', bands: ['20000000', '80000000'], variableCap: '40000', pilotFlat: '4000', rounding: '0.01', ai: ['38', '76', '191', '382'] }),
  book('DE', 'EUR', { fixedFee: '4500', bands: ['25000000', '100000000'], variableCap: '45000', pilotFlat: '4500', rounding: '0.01', ai: ['46', '91', '229', '457'] }),
  book('FR', 'EUR', { fixedFee: '3500', bands: ['25000000', '100000000'], variableCap: '35000', pilotFlat: '3500', rounding: '0.01', ai: ['46', '91', '229', '457'] }),
  book('JP', 'JPY', { fixedFee: '750000', bands: ['3000000000', '15000000000'], variableCap: '7500000', pilotFlat: '750000', rounding: '1', ai: ['7975', '15950', '39875', '79750'] }),
  // India in crore: ₹200 crore and ₹800 crore; cap ₹20 lakh, pilot ₹1 lakh. Whole rupees.
  book('IN', 'INR', { fixedFee: '200000', bands: ['2000000000', '8000000000'], variableCap: '2000000', pilotFlat: '100000', rounding: '1', ai: ['4650', '9300', '23250', '46500'] }),
  book('CA', 'CAD', { fixedFee: '7500', bands: ['35000000', '140000000'], variableCap: '70000', pilotFlat: '7500', rounding: '0.01', ai: ['71', '142', '356', '712'] }),
  book('AU', 'AUD', { fixedFee: '7500', bands: ['40000000', '150000000'], variableCap: '75000', pilotFlat: '7500', rounding: '0.01', ai: ['75', '150', '376', '752'] }),
];

/**
 * The worked totals the doc states, per market: a small deal and a $100M-equivalent deal (at the research's
 * FX snapshot, the console's preview size). `total` is the engine's exact quote; `docTotal` is the figure the
 * doc prints, which for the UK, Germany, France and Australia is that quote rounded to the nearest hundred.
 */
export interface ResearchWorkedTotal {
  market: string;
  enterpriseValue: string;
  total: string;
  docTotal: string;
  capped: boolean;
}

export const RESEARCH_WORKED_TOTALS: readonly ResearchWorkedTotal[] = [
  { market: 'GB', enterpriseValue: '10000000', total: '9000.00', docTotal: '9000', capped: false },
  { market: 'GB', enterpriseValue: '76300000', total: '25260.00', docTotal: '25300', capped: false },
  { market: 'DE', enterpriseValue: '10000000', total: '9500.00', docTotal: '9500', capped: false },
  { market: 'DE', enterpriseValue: '91400000', total: '30280.00', docTotal: '30300', capped: false },
  { market: 'FR', enterpriseValue: '10000000', total: '8500.00', docTotal: '8500', capped: false },
  { market: 'FR', enterpriseValue: '91400000', total: '29280.00', docTotal: '29300', capped: false },
  { market: 'JP', enterpriseValue: '1000000000', total: '1250000', docTotal: '1250000', capped: false },
  { market: 'JP', enterpriseValue: '15950000000', total: '4745000', docTotal: '4745000', capped: false },
  // ₹100 crore → ₹7,00,000; ₹930 crore (the $100M equivalent) hits the cap → ₹22,00,000.
  { market: 'IN', enterpriseValue: '1000000000', total: '700000.00', docTotal: '700000', capped: false },
  { market: 'IN', enterpriseValue: '9300000000', total: '2200000.00', docTotal: '2200000', capped: true },
  { market: 'CA', enterpriseValue: '15000000', total: '15000.00', docTotal: '15000', capped: false },
  { market: 'CA', enterpriseValue: '142500000', total: '46250.00', docTotal: '46250', capped: false },
  { market: 'AU', enterpriseValue: '15000000', total: '15000.00', docTotal: '15000', capped: false },
  { market: 'AU', enterpriseValue: '150400000', total: '49540.00', docTotal: '49500', capped: false },
];
