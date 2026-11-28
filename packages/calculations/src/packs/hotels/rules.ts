import { D } from '../../metrics/decimal';
import { amountOf, documentClauseRule, grouped, INVOICE_LINE, latestMonthRevenue, monthName, percent, revenueConcentrationRule } from '../common';
import { driverTrendRule, recentRunRule, type DriverSpec, type PackHistorySpec } from '../history';
import { PNL_LINE, pnlTrendRules } from '../pnl-trend';
import { MAX_CITED, type PackRule, type PackRuleEvidence, type PackRuleProposal, type PackRuleQuote } from '../rule-types';
import {
  AGREEMENT,
  BRAND_FEE_OUTPACING_FACTOR,
  brandFeeYears,
  CAPEX_LINE,
  checkPerformanceClaims,
  FRANCHISE_WINDOW_MONTHS,
  franchiseTerms,
  HOTELS_KEY_EXPENSES,
  measuredFrom,
  PIP_ITEM,
  PIP_WINDOW_MONTHS,
  pipFunding,
  survivingTerms,
  type MeasuredFrom,
  type PerformanceClaimCheck,
} from './operations';

/**
 * Hotels pack rules (T-067, spec §19). Operating and benchmark data are
 * property aggregates; guest data is never accepted.
 */
const OPERATING = 'hotels.operating_month';
const BENCHMARK = 'hotels.benchmark_month';
const byMonth = (evidence: readonly PackRuleEvidence[], type: string) =>
  evidence.filter((row) => row.evidenceType === type && /^\d{4}-\d{2}$/.test(row.canonical['month'] ?? '')).sort((a, b) => (a.canonical['month'] ?? '').localeCompare(b.canonical['month'] ?? ''));
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const calendarMonth = (row: PackRuleEvidence) => MONTH_NAMES[Number((row.canonical['month'] ?? '').slice(5, 7)) - 1] ?? '';

/** The franchise requires a PIP on change of ownership; priced at the estimate the agreement states. */
export const HOTELS_BRAND_PIP = documentClauseRule({
  id: 'hotels-brand-pip',
  title: 'Brand PIP required on change of ownership',
  domain: 'PROPERTY',
  severity: 'HIGH',
  direction: -1,
  directionRationale: 'Capital the buyer must spend after closing: a remediation cost on the bridge, or an escrow.',
  // The estimate first: the price is read from the first quote.
  sentences: [(sentence) => /estimate of the (PIP|property improvement plan)/i.test(sentence), (sentence) => /(property improvement plan|\bPIP\b)/i.test(sentence) && /change of ownership|transfer/i.test(sentence)],
  description: ([estimate, obligation]) => `The franchise requires a property improvement plan on any change of ownership: “${obligation}” “${estimate}”`,
  price: { type: 'REMEDIATION_COST', basis: 'The PIP estimate stated in the franchise agreement.' },
});

/** The hotel's RevPAR gap to its competitive set, widening from the first benchmark month to the latest. */
export const HOTELS_REVPAR_GAP: PackRule = {
  id: 'hotels-revpar-gap',
  version: '1',
  evidenceTypes: [BENCHMARK],
  detect: ({ evidence }) => {
    const rows = byMonth(evidence, BENCHMARK).filter((row) => amountOf(row, 'comp_set_revpar').gt(0));
    const first = rows[0];
    const last = rows.at(-1);
    if (!first || !last || rows.length < 6) return [];
    const gap = (row: PackRuleEvidence) => new D(1).minus(amountOf(row, 'revpar').div(amountOf(row, 'comp_set_revpar')));
    if (gap(last).lt('0.05') || gap(last).minus(gap(first)).lt('0.02')) return [];
    return [
      {
        key: `${first.canonical['month']}:${last.canonical['month']}`,
        domain: 'COMMERCIAL',
        title: 'RevPAR trailing the competitive set',
        description: `The hotel's RevPAR trails the competitive set by ${percent(gap(first))} in ${monthName(first.canonical['month'] ?? '')}, widening to ${percent(gap(last))} by ${monthName(last.canonical['month'] ?? '')} (${last.canonical['revpar']} against ${last.canonical['comp_set_revpar']}).`,
        severity: gap(last).gte('0.1') ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'Lost share to the comp set: the RevPAR trend and NOI follow, priced by the reviewer.',
        evidenceIds: rows.slice(-MAX_CITED).map((row) => row.id),
      },
    ];
  },
};

export const HOTELS_CHANNEL_CONCENTRATION = revenueConcentrationRule({
  id: 'hotels-channel-concentration',
  title: 'Channel concentration',
  domain: 'COMMERCIAL',
  threshold: '0.35',
  direction: 0,
  directionRationale: 'A commission and ranking sensitivity in the scenarios, not a price term.',
  consequence: 'Commission cost and ranking changes on that channel move a large share of revenue.',
});

/** In the latest twelve months, the two strongest months earn far more room revenue than the weakest. */
export const HOTELS_SEASONAL_DEMAND: PackRule = {
  id: 'hotels-seasonal-demand',
  version: '1',
  evidenceTypes: [OPERATING],
  detect: ({ evidence }) => {
    const year = byMonth(evidence, OPERATING).slice(-12);
    if (year.length < 12) return [];
    const revenue = (row: PackRuleEvidence) => amountOf(row, 'room_revenue');
    const ranked = [...year].sort((a, b) => revenue(b).comparedTo(revenue(a)));
    const peak = ranked.slice(0, 2).sort((a, b) => (a.canonical['month'] ?? '').localeCompare(b.canonical['month'] ?? ''));
    const trough = ranked.at(-1) as PackRuleEvidence;
    if (!revenue(trough).gt(0)) return [];
    const ratio = peak.reduce((sum, row) => sum.plus(revenue(row)), new D(0)).div(2).div(revenue(trough));
    if (ratio.lt('1.5')) return [];
    return [
      {
        key: year.at(-1)?.canonical['month'] ?? '',
        domain: 'OPERATIONAL',
        title: 'Seasonal demand',
        description: `In the twelve months to ${monthName(year.at(-1)?.canonical['month'] ?? '')}, ${peak.map(calendarMonth).join(' and ')} room revenue is ${ratio.toFixed(1)}× ${calendarMonth(trough)}'s. Cash flow and covenants should be tested on the low months.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A working-capital and seasonality input in the scenarios, not a price term.',
        evidenceIds: year.map((row) => row.id),
      },
    ];
  },
};

export const HOTELS_MANAGEMENT_TERMINATION_FEE = documentClauseRule({
  id: 'hotels-management-termination-fee',
  title: 'Management contract termination fee',
  domain: 'LEGAL',
  severity: 'MEDIUM',
  direction: -1,
  directionRationale: 'A cost to replace the operator after closing; the reviewer prices it from the base fee.',
  sentences: [(sentence) => /termination fee/i.test(sentence) && /(on|upon) (the )?sale/i.test(sentence)],
  description: ([clause]) => `The management contract charges a fee to terminate on sale: “${clause}”`,
});

// ---------------------------------------------------------------- franchise, PIP, management agreement and performance claims (T-166, ADR 0069)

type Decimal = InstanceType<typeof D>;
const cite = (ids: readonly string[]) => [...new Set(ids)].slice(0, MAX_CITED);
const longDate = (iso: string) => {
  const [year, month, day] = iso.split('-');
  return `${Number(day)} ${monthName(`${year}-${month}`)}`;
};
const span = (years: readonly { year: string }[]) => (years.length === 1 ? (years[0]?.year ?? '') : `${years[0]?.year ?? ''}–${years.at(-1)?.year ?? ''}`);
const duration = (months: number) => (months >= 12 && months % 12 === 0 ? `${months / 12} year${months === 12 ? '' : 's'}` : `${months} month${months === 1 ? '' : 's'}`);
const measuredText = (from: MeasuredFrom) => (from.basis === 'EXPECTED_CLOSING' ? `the ${longDate(from.date)} closing` : `${longDate(from.date)}, the end of the latest month in the exports (no closing date is stated)`);
const noQuote = (quote: PackRuleQuote | null): quote is PackRuleQuote => quote !== null;

function claimProposal(check: PerformanceClaimCheck): PackRuleProposal | null {
  const { claim, status, measured, window, source } = check;
  if (status === 'WITHIN_TOLERANCE') return null;
  const months = window ? `${monthName(window.from)} to ${monthName(window.to)}` : '';
  const shown = (value: Decimal) => (claim.key === 'REVPAR_INDEX' ? value.toFixed(1) : claim.key === 'OCCUPANCY' ? percent(value) : `${claim.currency ?? ''} ${value.toFixed(2)}`.trim());
  const where = source === 'STR' ? 'the STR report' : 'the operating history';
  const formula =
    claim.key === 'REVPAR_INDEX'
      ? 'Σ the hotel’s RevPAR ÷ Σ the competitive set’s, × 100'
      : claim.key === 'OCCUPANCY'
        ? 'Σ rooms sold ÷ Σ rooms available'
        : claim.key === 'ADR'
          ? 'Σ room revenue ÷ Σ rooms sold'
          : 'Σ room revenue ÷ Σ rooms available';
  const gap = measured ? (claim.key === 'REVPAR_INDEX' ? `${claim.value.minus(measured).abs().toFixed(1)} points` : claim.key === 'OCCUPANCY' ? `${claim.value.minus(measured).times(100).abs().toFixed(1)} points` : percent(claim.value.minus(measured).abs().div(measured))) : '';
  const basis = measured ? `${where.charAt(0).toUpperCase()}${where.slice(1)} gives ${shown(measured)} for ${months} (${formula})${status === 'CONTRADICTED' ? `, ${gap} from the claim` : ''}.` : '';
  const record = { statement: claim.quote.quote, status: status as 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED', rationale: basis || `No ${source === 'STR' ? 'STR report' : 'operating history'} is imported to check it against.` };
  const evidenceIds = cite((window?.rows ?? []).map((row) => row.id));
  const quotes = [claim.quote];
  if (status === 'UNVERIFIED')
    return {
      key: `${claim.key}:unverified`,
      domain: 'COMMERCIAL',
      title: `Claim not verified: ${claim.label}`,
      description: `The document states “${claim.quote.quote}” No ${source === 'STR' ? 'STR report' : 'operating history'} is imported to check it against. Ask the seller for it before relying on the figure.`,
      severity: 'MEDIUM',
      confidence: 'HIGH',
      direction: 0,
      directionRationale: 'A gap, not a defect: an unverified claim is neither priced nor relied on.',
      evidenceIds,
      quotes,
      claim: record,
    };
  if (status === 'VERIFIED')
    return {
      key: `${claim.key}:${window?.to ?? ''}:verified`,
      domain: 'COMMERCIAL',
      title: `Claim verified: ${claim.label}`,
      description: `“${claim.quote.quote}” holds against ${where}. ${basis}`,
      severity: 'LOW',
      confidence: 'HIGH',
      direction: 1,
      valueConfirmation: { valueDriver: `${claim.label} verified against ${where}`, impliedValue: null, basis },
      evidenceIds,
      quotes,
      claim: record,
    };
  return {
    key: `${claim.key}:${window?.to ?? ''}:contradicted`,
    domain: 'COMMERCIAL',
    title: `${source === 'STR' ? 'STR report' : 'Operating history'} contradicts the deck: ${claim.label}`,
    description: `“${claim.quote.quote}” ${basis} Carry ${where}’s figure in the scenarios, not the deck’s, and price the gap.`,
    severity: 'HIGH',
    confidence: 'HIGH',
    direction: -1,
    pricedRisk: null,
    directionRationale: 'The price was set on a performance figure the report does not support; the reviewer prices the gap.',
    evidenceIds,
    quotes,
    claim: record,
  };
}

/**
 * Performance claims register (the claims-register pattern of T-083/T-159): the RevPAR index the deck states
 * against the STR report, and occupancy, ADR and RevPAR against the operating history, over the trailing twelve
 * months. VERIFIED (+1, confirmed value only), CONTRADICTED (−1) or UNVERIFIED (0), each in the claims register.
 * The agreements, the STR report and the paged extracts are never read as claims.
 */
export const HOTELS_PERFORMANCE_CLAIMS: PackRule = {
  id: 'hotels-performance-claims',
  version: '1',
  evidenceTypes: [OPERATING, BENCHMARK],
  readsDocuments: true,
  detect: ({ evidence, pages }) => checkPerformanceClaims(evidence, pages).flatMap((check) => claimProposal(check) ?? []),
};

/**
 * The franchise register against the expected closing: a franchise that ends before the closing or within five
 * years after it (the usual hold), and does not renew automatically, puts the flag in question during the hold;
 * the penalty for leaving early is stated beside it. The agreement's own expiry sentence governs over the register,
 * so the check waits until documents have been read. Dates and arithmetic only: no view on the flag's worth.
 */
export const HOTELS_FRANCHISE_TERM: PackRule = {
  id: 'hotels-franchise-term',
  version: '1',
  evidenceTypes: [AGREEMENT, OPERATING, BENCHMARK, INVOICE_LINE],
  readsDocuments: true,
  detect: ({ evidence, pages }) => {
    if (pages.length === 0) return [];
    const from = measuredFrom(evidence, pages);
    if (!from) return [];
    const currency = latestMonthRevenue(evidence)?.currency ?? null;
    return franchiseTerms(evidence, pages, from).flatMap((term): PackRuleProposal[] => {
      if ((term.state !== 'ENDS_BEFORE_CLOSING' && term.state !== 'ENDS_IN_WINDOW') || !term.endsOn) return [];
      const { agreement } = term;
      const when = term.state === 'ENDS_BEFORE_CLOSING' ? 'before closing' : `${duration(term.monthsAfter ?? 0)} after closing`;
      const penalty = term.penalty ? `${term.penalty.currency ?? currency ?? ''} ${grouped(term.penalty.amount)}`.trim() : null;
      const fees = agreement.feeRate || agreement.otherFeeRate ? ` The register records a royalty of ${percent(agreement.feeRate ?? new D(0))} and other brand fees of ${percent(agreement.otherFeeRate ?? new D(0))} of rooms revenue.` : '';
      return [
        {
          key: `${agreement.agreementId}:${term.endsOn}:${from.date}`,
          domain: 'PROPERTY',
          title: `The franchise ends ${when}: ${agreement.counterparty}`,
          description:
            `${agreement.agreementId} with ${agreement.counterparty} ends on ${longDate(term.endsOn)} (${term.endBasis === 'DOCUMENT' ? 'as the agreement states' : 'from the agreements register'})` +
            `${term.state === 'ENDS_BEFORE_CLOSING' ? ', before' : `, ${duration(term.monthsAfter ?? 0)} after`} ${measuredText(from)}, ${term.renewal === 'NONE' ? 'and does not renew automatically' : 'and no automatic renewal is stated'}.` +
            `${penalty ? ` Leaving the brand before then costs ${penalty} in ${term.penalty?.quote ? 'liquidated damages, as the agreement states' : 'the early-termination penalty the register records'}.` : ''}${fees} ` +
            `Inside the first ${FRANCHISE_WINDOW_MONTHS / 12} years of ownership the buyer must renew on the brand's terms, re-flag or run independent: price it, or make a renewal or a new franchise a closing condition. Documents and dates only; no view on the flag's worth.`,
          severity: penalty || (term.monthsAfter ?? 0) < 24 ? 'HIGH' : 'MEDIUM',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: null,
          directionRationale: 'The flag the price assumes is not secured for the hold: re-licensing or re-flagging costs the reviewer prices.',
          evidenceIds: cite([agreement.id]),
          quotes: [term.endQuote, term.penalty?.quote ?? null, from.quote].filter(noQuote),
        },
      ];
    });
  },
};

/**
 * The PIP against the owner's capital expenditure budget: each PIP item falling due before the closing or within
 * twelve months after it that no budget line funds (or funds below 90% of the estimate) is held back as an escrow at
 * the shortfall. The closing a document states governs, so the check waits until documents have been read. The
 * T-067 rule prices the whole PIP on change of ownership; this escrow is a holdback against the near-term items,
 * never a second price cut.
 */
export const HOTELS_PIP_OBLIGATIONS: PackRule = {
  id: 'hotels-pip-obligations',
  version: '1',
  evidenceTypes: [PIP_ITEM, CAPEX_LINE, OPERATING, BENCHMARK, INVOICE_LINE],
  readsDocuments: true,
  detect: ({ evidence, pages }) => {
    if (pages.length === 0 || !evidence.some((row) => row.evidenceType === CAPEX_LINE)) return [];
    const from = measuredFrom(evidence, pages);
    if (!from) return [];
    const currency = latestMonthRevenue(evidence)?.currency ?? null;
    return pipFunding(evidence, from).flatMap((funding): PackRuleProposal[] => {
      const { item } = funding;
      const due = item.dueOn;
      if (!funding.inWindow || funding.state === 'FUNDED' || !due) return [];
      const unbudgeted = funding.state === 'UNBUDGETED';
      const when = (funding.monthsAfter ?? 0) < 0 ? 'before closing' : `within ${PIP_WINDOW_MONTHS} months of closing`;
      const amount = funding.shortfall.toFixed(2);
      return [
        {
          key: `${item.itemId}:${due}:${unbudgeted ? 'unbudgeted' : 'under-budgeted'}:${amount}`,
          domain: 'PROPERTY',
          title: `PIP due ${when} and ${unbudgeted ? 'unbudgeted' : 'under-budgeted'}: ${item.itemId}`,
          description:
            `${item.itemId}${item.description ? ` (${item.description})` : ''} is estimated at ${currency ? `${currency} ` : ''}${grouped(item.cost)} and falls due on ${longDate(due)}, ` +
            `${(funding.monthsAfter ?? 0) < 0 ? 'before' : `${funding.monthsAfter} month${funding.monthsAfter === 1 ? '' : 's'} after`} ${measuredText(from)}. ` +
            (unbudgeted
              ? 'No line of the owner’s capital expenditure budget names it.'
              : `The budget lines naming it (${funding.lines.map((line) => `FY${line.year} ${line.line}`).join('; ')}) fund ${grouped(funding.budgeted)}, ${grouped(funding.shortfall)} short of the estimate.`) +
            ' The brand requires it done whoever owns the hotel: hold the shortfall back in escrow at closing.',
          severity: funding.shortfall.gte(item.cost.times('0.5')) ? 'HIGH' : 'MEDIUM',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: currency ? { type: 'ESCROW', currency, low: amount, high: amount, basis: `${item.itemId}'s estimate in the PIP schedule, less the owner's budget lines that fund it.` } : null,
          directionRationale: 'Capital the brand requires within a year of closing and the seller has not budgeted: an escrow at the shortfall.',
          evidenceIds: cite([item.id, ...funding.lines.map((line) => line.id)]),
          quotes: from.quote ? [from.quote] : [],
        },
      ];
    });
  },
};

/**
 * Management-agreement terms that survive a sale: a right of first offer, a term binding any purchaser or a right
 * that runs with the hotel, quoted from the agreement, with the register's term and fees beside it. An encumbrance
 * the buyer inherits; the reviewer prices it or makes a waiver a closing condition. No legal view.
 */
export const HOTELS_MANAGEMENT_SURVIVAL: PackRule = {
  id: 'hotels-management-survival',
  version: '1',
  evidenceTypes: [AGREEMENT],
  readsDocuments: true,
  detect: ({ evidence, pages }) =>
    survivingTerms(evidence, pages).map(({ document, agreement, quotes }): PackRuleProposal => {
      const operator = agreement?.counterparty ?? 'the operator';
      const term = agreement?.expiresOn ? ` ${agreement.agreementId} runs to ${longDate(agreement.expiresOn)}${agreement.feeRate ? `, with a base fee of ${percent(agreement.feeRate)}` : ''}${agreement.otherFeeRate ? ` and an incentive fee of ${percent(agreement.otherFeeRate)}` : ''}, as the agreements register records.` : '';
      return {
        key: `${agreement?.agreementId ?? document.documentId}:${quotes.map((quote) => quote.quote).join('|').slice(0, 120)}`,
        domain: 'LEGAL',
        title: `Management agreement terms survive a sale: ${operator}`,
        description: `The management agreement binds a purchaser: ${quotes.map((quote) => `“${quote.quote}”`).join(' ')}${term} The buyer inherits it with the hotel: price it, or make a waiver or a negotiated release a closing condition. A reading of the documents, not legal advice.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        pricedRisk: null,
        directionRationale: 'An encumbrance that travels with the hotel: the reviewer prices it or makes a release a closing condition.',
        evidenceIds: agreement ? [agreement.id] : [],
        quotes,
      };
    }),
};

/**
 * Brand fees against rooms revenue across the imported P&L years: the franchise and brand fees' share of rooms
 * revenue rising every year, to 1.25× its first year or more, is the defect a single year hides. Read against rooms
 * revenue (what the fees are charged on), not total revenue.
 */
export const HOTELS_BRAND_FEE_TREND: PackRule = {
  id: 'hotels-brand-fee-trend',
  version: '1',
  evidenceTypes: [PNL_LINE, AGREEMENT],
  detect: ({ evidence }) => {
    const years = brandFeeYears(evidence).filter((year) => year.ratio !== null && year.fees.gt(0));
    if (years.length < 2) return [];
    const ratios = years.map((year) => year.ratio as Decimal);
    const first = years[0] as (typeof years)[number];
    const last = years.at(-1) as (typeof years)[number];
    const rising = ratios.every((ratio, index) => index === 0 || ratio.gt(ratios[index - 1] as Decimal));
    if (!rising || (ratios.at(-1) as Decimal).lt((ratios[0] as Decimal).times(BRAND_FEE_OUTPACING_FACTOR))) return [];
    const franchise = evidence.find((row) => row.evidenceType === AGREEMENT && /franchis/i.test(row.canonical['kind'] ?? ''));
    const rates = franchise ? [franchise.canonical['fee_rate'], franchise.canonical['other_fee_rate']].map((value) => (value ? new D(value) : new D(0))) : null;
    const contracted = rates ? rates.reduce((total, rate) => total.plus(rate), new D(0)) : null;
    return [
      {
        key: `brand-fees:${first.year}-${last.year}`,
        domain: 'FINANCIAL',
        title: `Brand fees growing faster than rooms revenue, ${span(years)}`,
        description:
          `Franchise and brand fees grew from ${grouped(first.fees)} (${percent(ratios[0] as Decimal)} of rooms revenue) in ${first.year} to ${grouped(last.fees)} (${percent(ratios.at(-1) as Decimal)}) in ${last.year}, ` +
          `${last.fees.div(first.fees).toFixed(2)}× against rooms revenue's ${last.roomsRevenue.div(first.roomsRevenue).toFixed(2)}×, and the share rose every year (${years.map((year, index) => `${year.year} ${percent(ratios[index] as Decimal)}`).join(', ')}).` +
          (contracted ? ` The agreements register's rates add up to ${percent(contracted)} of rooms revenue.` : '') +
          ` A single year shows ${percent(ratios.at(-1) as Decimal)}, which reads as ordinary on its own. From the imported P&L; carry the latest share forward in the scenarios and price the margin it costs.`,
        severity: (ratios.at(-1) as Decimal).gte((ratios[0] as Decimal).times(2)) ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        pricedRisk: null,
        evidenceIds: cite([...years.flatMap((year) => year.evidenceIds), ...(franchise ? [franchise.id] : [])]),
      },
    ];
  },
};

export const [HOTELS_PNL_TREND, HOTELS_PNL_MARGIN_DRIFT, HOTELS_PNL_EXPENSE_OUTPACING] = pnlTrendRules('hotels', HOTELS_KEY_EXPENSES) as [PackRule, PackRule, PackRule];

/** Occupancy, ADR and RevPAR by calendar year from the operating history, beside the P&L (ADR 0057). */
export const HOTELS_DRIVERS = {
  occupancy: { key: 'occupancy', label: 'Occupancy', unit: 'RATIO', evidenceType: OPERATING, mode: 'RATIO', numerator: ['rooms_sold'], denominator: ['rooms_available'], formula: 'Σ rooms sold ÷ Σ rooms available in the year' },
  adr: { key: 'adr', label: 'ADR', unit: 'MONEY', evidenceType: OPERATING, mode: 'RATIO', numerator: ['room_revenue'], denominator: ['rooms_sold'], formula: 'Σ room revenue ÷ Σ rooms sold in the year' },
  revpar: { key: 'revpar', label: 'RevPAR', unit: 'MONEY', evidenceType: OPERATING, mode: 'RATIO', numerator: ['room_revenue'], denominator: ['rooms_available'], formula: 'Σ room revenue ÷ Σ rooms available in the year' },
} as const satisfies Record<string, DriverSpec>;

export const HOTELS_HISTORY: PackHistorySpec = {
  drivers: [HOTELS_DRIVERS.occupancy, HOTELS_DRIVERS.adr, HOTELS_DRIVERS.revpar],
  keyExpenses: HOTELS_KEY_EXPENSES,
  driverImport: 'HOTELS_OPERATING_HISTORY',
  driverLabel: 'Operating history',
  driverWhat: 'operating history (occupancy, ADR and RevPAR)',
  keyDriver: 'occupancy',
};

/** Occupancy falling every year by this many points or more, first year to last (3 points, T-184c). */
export const OCCUPANCY_DECLINE_POINTS = '0.03';

export const HOTELS_OCCUPANCY_TREND = driverTrendRule(
  {
    id: 'hotels-occupancy-trend',
    driver: HOTELS_DRIVERS.occupancy,
    adverse: 'DOWN',
    threshold: OCCUPANCY_DECLINE_POINTS,
    domain: 'COMMERCIAL',
    advice: 'Fewer rooms are sold each year: RevPAR growth is coming from rate, not demand. Check the STR report and the channel mix before carrying the latest ADR forward on a recovering occupancy.',
  },
  HOTELS_HISTORY,
);

export const HOTELS_RULES: readonly PackRule[] = [
  HOTELS_BRAND_PIP,
  HOTELS_REVPAR_GAP,
  HOTELS_CHANNEL_CONCENTRATION,
  HOTELS_SEASONAL_DEMAND,
  HOTELS_MANAGEMENT_TERMINATION_FEE,
  HOTELS_PERFORMANCE_CLAIMS,
  HOTELS_FRANCHISE_TERM,
  HOTELS_PIP_OBLIGATIONS,
  HOTELS_MANAGEMENT_SURVIVAL,
  HOTELS_BRAND_FEE_TREND,
  HOTELS_PNL_TREND,
  HOTELS_PNL_MARGIN_DRIFT,
  HOTELS_PNL_EXPENSE_OUTPACING,
  HOTELS_OCCUPANCY_TREND,
  // The recent run against the long run (T-185): quiet until ten years or more are read.
  recentRunRule('hotels', HOTELS_HISTORY),
];
export const HOTELS_EVIDENCE = { OPERATING, BENCHMARK, AGREEMENT, PIP_ITEM, CAPEX_LINE } as const;
