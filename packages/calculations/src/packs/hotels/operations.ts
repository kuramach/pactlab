import { D, parseDecimal } from '../../metrics/decimal';
import { pnlPeriods } from '../../pnl/pnl';
import { fiscalYears, pnlLinesFromRecords, type KeyExpense } from '../../pnl/trend';
import { expectedClosing, wholeMonths } from '../clinics/practice';
import { INVOICE_LINE } from '../common';
import { documentExpiry, lastDayOfMonth } from '../fintech/payments';
import { amountAfter } from '../hospitals/operations';
import { PNL_LINE } from '../pnl-trend';
import { collapse, sentences, type PackRuleEvidence, type PackRulePage, type PackRuleQuote } from '../rule-types';

/**
 * The hotels operations model (T-166, ADR 0069), deterministic and decimal-only: what a hotel's own evidence says,
 * read beside the deck. The franchise and management agreements register against the expected closing (the
 * agreement's own expiry sentence governs over the register), the brand's property improvement plan against the
 * owner's capital expenditure budget, the deck's performance claims against the STR report and the operating
 * history, and brand fees against rooms revenue across the P&L years. Every figure names the rows or the sentence
 * it rests on. Documents, dates and arithmetic only: never a view on the flag's worth or the market. Changing a rule
 * is a new HOTELS_OPERATIONS_VERSION.
 */
export const HOTELS_OPERATIONS_VERSION = 'hotels-operations-1';
export const OPERATING = 'hotels.operating_month';
export const BENCHMARK = 'hotels.benchmark_month';
export const AGREEMENT = 'hotels.agreement';
export const PIP_ITEM = 'hotels.pip_item';
export const CAPEX_LINE = 'hotels.capex_line';

type Decimal = InstanceType<typeof D>;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dec = (value: string | null | undefined) => parseDecimal((value ?? '').replaceAll(',', '').trim()) ?? null;
const text = (row: PackRuleEvidence, field: string) => (row.canonical[field] ?? '').trim();
const cap = (value: string) => (value.length > 400 ? value.slice(0, 400) : value);
const sum = <T>(items: readonly T[], of: (item: T) => Decimal) => items.reduce((total, item) => total.plus(of(item)), new D(0));
const quoteOf = (page: PackRulePage, sentence: string): PackRuleQuote => ({ documentId: page.documentId, pageNumber: page.pageNumber, quote: cap(sentence) });
export const bareName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '').trim();

/** The analysis date: the last day of the latest month in the operating history, the STR report or the billing export. */
export function hotelsAnalysisDate(evidence: readonly PackRuleEvidence[]): string | null {
  const latest = evidence
    .flatMap((row) => (row.evidenceType === OPERATING || row.evidenceType === BENCHMARK ? [text(row, 'month')] : row.evidenceType === INVOICE_LINE ? [text(row, 'period_start').slice(0, 7)] : []))
    .filter((month) => MONTH.test(month))
    .sort()
    .at(-1);
  return latest ? lastDayOfMonth(latest) : null;
}

// ------------------------------------------------------------------ documents by kind

function byDocument(pages: readonly PackRulePage[]): PackRulePage[][] {
  const grouped = new Map<string, PackRulePage[]>();
  for (const page of pages) grouped.set(page.documentId, [...(grouped.get(page.documentId) ?? []), page]);
  return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, own]) => [...own].sort((a, b) => a.pageNumber - b.pageNumber));
}
const headingOf = (own: readonly PackRulePage[]) => sentences(own[0]?.text ?? '')[0] ?? '';

/** A document that reproduces the imported extracts never verifies itself. */
const EXTRACTS_HEADING = /\bextracts?\b/i;
const FRANCHISE_HEADING = /\bfranchise (?:agreement|licen[cs]e)\b|\blicen[cs]e agreement\b/i;
const MANAGEMENT_HEADING = /\b(?:hotel )?management (?:agreement|contract)\b|\boperat(?:ing|or) agreement\b/i;
const STR_HEADING = /\bSTR\b|\bbenchmark report\b|\bcompetitive set report\b/i;

export interface HotelDocument {
  readonly documentId: string;
  readonly heading: string;
  readonly pages: readonly PackRulePage[];
}
const documentsWhere = (pages: readonly PackRulePage[], test: (heading: string) => boolean): HotelDocument[] =>
  byDocument(pages)
    .filter((own) => !EXTRACTS_HEADING.test(headingOf(own)) && test(headingOf(own)))
    .map((own) => ({ documentId: own[0]?.documentId ?? '', heading: headingOf(own), pages: own }));

export const franchiseDocuments = (pages: readonly PackRulePage[]) => documentsWhere(pages, (heading) => FRANCHISE_HEADING.test(heading));
export const managementDocuments = (pages: readonly PackRulePage[]) => documentsWhere(pages, (heading) => MANAGEMENT_HEADING.test(heading));
/** The deck, memorandum and other narrative documents: what the seller claims. Agreements and the STR report are evidence, not claims. */
export const claimPages = (pages: readonly PackRulePage[]) =>
  documentsWhere(pages, (heading) => !FRANCHISE_HEADING.test(heading) && !MANAGEMENT_HEADING.test(heading) && !STR_HEADING.test(heading)).flatMap((own) => own.pages);
/** Every page but the paged extracts: where an expiry or a closing date is read. */
export const documentPages = (pages: readonly PackRulePage[]) => documentsWhere(pages, () => true).flatMap((own) => own.pages);

/** The date the hold is measured from: the expected closing a document states, else the analysis date. */
export interface MeasuredFrom {
  readonly date: string;
  readonly basis: 'EXPECTED_CLOSING' | 'ANALYSIS_DATE';
  readonly quote: PackRuleQuote | null;
}
export function measuredFrom(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[]): MeasuredFrom | null {
  const closing = expectedClosing(claimPages(pages));
  if (closing) return { date: closing.date, basis: 'EXPECTED_CLOSING', quote: closing.quote };
  const asOf = hotelsAnalysisDate(evidence);
  return asOf ? { date: asOf, basis: 'ANALYSIS_DATE', quote: null } : null;
}

// ------------------------------------------------------------------ the agreements register

export interface HotelAgreement {
  readonly id: string;
  readonly agreementId: string;
  readonly kind: 'franchise' | 'management' | 'other';
  readonly counterparty: string;
  readonly effectiveOn: string | null;
  readonly expiresOn: string | null;
  readonly feeRate: Decimal | null;
  readonly otherFeeRate: Decimal | null;
  readonly terminationFee: Decimal | null;
  readonly row: PackRuleEvidence;
}

export function agreements(evidence: readonly PackRuleEvidence[]): HotelAgreement[] {
  return evidence
    .filter((row) => row.evidenceType === AGREEMENT && text(row, 'agreement_id'))
    .map((row): HotelAgreement => {
      const kind = text(row, 'kind').toLowerCase();
      const date = (field: string) => (ISO.test(text(row, field)) ? text(row, field) : null);
      return {
        id: row.id,
        agreementId: text(row, 'agreement_id'),
        kind: /franchis|licen[cs]/.test(kind) ? 'franchise' : /manag|operat/.test(kind) ? 'management' : 'other',
        counterparty: text(row, 'counterparty'),
        effectiveOn: date('effective_on'),
        expiresOn: date('expires_on'),
        feeRate: dec(row.canonical['fee_rate']),
        otherFeeRate: dec(row.canonical['other_fee_rate']),
        terminationFee: dec(row.canonical['termination_fee']),
        row,
      };
    })
    .sort((a, b) => a.agreementId.localeCompare(b.agreementId));
}

/** A franchise ending before the closing or within this many months after it (the usual hold) is a finding. */
export const FRANCHISE_WINDOW_MONTHS = 60;
const RENEWS = /\brenew(?:s|ed|al)?\b[^.]*\bautomatic(?:ally)?\b|\bautomatic(?:ally)? renew/i;
const NEGATED = /\b(?:not|no|never|without)\b/i;
const PENALTY = /\bliquidated damages\b|\btermination fee\b|\bearly[- ]termination (?:fee|payment|penalty)\b/i;

export type FranchiseState = 'ENDS_BEFORE_CLOSING' | 'ENDS_IN_WINDOW' | 'ENDS_LATER' | 'RENEWS' | 'NO_END';
export interface FranchiseTerm {
  readonly agreement: HotelAgreement;
  readonly endsOn: string | null;
  readonly endBasis: 'DOCUMENT' | 'REGISTER' | null;
  readonly endQuote: PackRuleQuote | null;
  readonly renewal: 'RENEWS' | 'NONE' | 'NOT_STATED';
  readonly penalty: { readonly amount: Decimal; readonly currency: string | null; readonly quote: PackRuleQuote | null } | null;
  /** Whole months from the closing to the end; negative when it ends before. */
  readonly monthsAfter: number | null;
  readonly state: FranchiseState;
}

/** Each franchise on the register against the closing: the agreement's own expiry and renewal sentences govern. */
export function franchiseTerms(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[], from: MeasuredFrom | null): FranchiseTerm[] {
  const docs = franchiseDocuments(pages);
  return agreements(evidence)
    .filter((agreement) => agreement.kind === 'franchise')
    .map((agreement): FranchiseTerm => {
      const own = docs.filter((doc) => doc.heading.toLowerCase().includes(bareName(agreement.counterparty).toLowerCase()));
      const read = (own.length ? own : docs.length === 1 ? docs : []).flatMap((doc) => doc.pages);
      const stated = documentExpiry(documentPages(pages), agreement.agreementId);
      const endsOn = stated?.date ?? agreement.expiresOn;
      const renewalSentence = (stated ? [stated.quote.quote] : []).concat(read.flatMap((page) => sentences(page.text)).filter((sentence) => RENEWS.test(sentence)))[0] ?? '';
      const renewal = RENEWS.test(renewalSentence) ? (NEGATED.test(renewalSentence) ? 'NONE' : 'RENEWS') : 'NOT_STATED';
      const penaltyAt = read.flatMap((page) => sentences(page.text).map((sentence) => ({ page, sentence }))).find(({ sentence }) => PENALTY.test(sentence) && amountAfter(sentence, PENALTY));
      const statedPenalty = penaltyAt ? amountAfter(penaltyAt.sentence, PENALTY) : null;
      const penalty = statedPenalty
        ? { amount: statedPenalty.amount, currency: statedPenalty.currency, quote: penaltyAt ? quoteOf(penaltyAt.page, penaltyAt.sentence) : null }
        : agreement.terminationFee?.gt(0)
          ? { amount: agreement.terminationFee, currency: null, quote: null }
          : null;
      const monthsAfter = endsOn && from ? (endsOn < from.date ? -1 : wholeMonths(from.date, endsOn)) : null;
      const state: FranchiseState =
        renewal === 'RENEWS'
          ? 'RENEWS'
          : !endsOn
            ? 'NO_END'
            : from && endsOn < from.date
              ? 'ENDS_BEFORE_CLOSING'
              : (monthsAfter ?? FRANCHISE_WINDOW_MONTHS) < FRANCHISE_WINDOW_MONTHS
                ? 'ENDS_IN_WINDOW'
                : 'ENDS_LATER';
      return { agreement, endsOn, endBasis: stated ? 'DOCUMENT' : endsOn ? 'REGISTER' : null, endQuote: stated?.quote ?? null, renewal, penalty, monthsAfter, state };
    });
}

/** Management-agreement sentences that bind a purchaser: a term that survives a sale, or a right that runs with the hotel. */
const SURVIVES =
  /\bsurviv\w*\b[^.]*\b(?:sale|transfer|change of (?:ownership|control))\b|\bbinds? (?:any|the|a|each) (?:purchaser|buyer|successor|transferee|new owner)\b|\bbinding (?:on|upon) (?:any|the|a) (?:purchaser|buyer|successor|transferee|new owner)\b|\bruns? with the (?:hotel|property|land)\b/i;

export interface SurvivingTerm {
  readonly document: HotelDocument;
  readonly agreement: HotelAgreement | null;
  readonly quotes: readonly PackRuleQuote[];
}

/** Each management agreement's terms that survive a sale, with the register row the agreement's heading names. */
export function survivingTerms(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[]): SurvivingTerm[] {
  const register = agreements(evidence).filter((agreement) => agreement.kind === 'management');
  return managementDocuments(pages).flatMap((document): SurvivingTerm[] => {
    const quotes = document.pages.flatMap((page) => sentences(page.text).filter((sentence) => SURVIVES.test(sentence)).map((sentence) => quoteOf(page, sentence)));
    if (quotes.length === 0) return [];
    const agreement =
      register.find((entry) => document.heading.toLowerCase().includes(bareName(entry.counterparty).toLowerCase()) || collapse(document.pages.map((page) => page.text).join(' ')).includes(entry.agreementId)) ??
      (register.length === 1 ? (register[0] ?? null) : null);
    return [{ document, agreement, quotes }];
  });
}

// ------------------------------------------------------------------ the PIP against the capex budget

export interface PipItem {
  readonly id: string;
  readonly itemId: string;
  readonly area: string;
  readonly description: string;
  readonly cost: Decimal;
  readonly dueOn: string | null;
}
export interface CapexLine {
  readonly id: string;
  readonly year: string;
  readonly line: string;
  readonly pipRef: string;
  readonly amount: Decimal;
}

export function pipItems(evidence: readonly PackRuleEvidence[]): PipItem[] {
  return evidence
    .filter((row) => row.evidenceType === PIP_ITEM && text(row, 'item_id'))
    .map((row) => ({ id: row.id, itemId: text(row, 'item_id'), area: text(row, 'area'), description: text(row, 'description'), cost: dec(row.canonical['estimated_cost']) ?? new D(0), dueOn: ISO.test(text(row, 'due_on')) ? text(row, 'due_on') : null }))
    .sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.itemId.localeCompare(b.itemId));
}

export function capexBudget(evidence: readonly PackRuleEvidence[]): CapexLine[] {
  return evidence
    .filter((row) => row.evidenceType === CAPEX_LINE)
    .map((row) => ({ id: row.id, year: text(row, 'fiscal_year').slice(0, 4), line: text(row, 'line'), pipRef: text(row, 'pip_ref'), amount: dec(row.canonical['amount']) ?? new D(0) }))
    .sort((a, b) => a.year.localeCompare(b.year) || a.line.localeCompare(b.line));
}

/** A PIP item due before the closing or within this many months after it must be funded at closing. */
export const PIP_WINDOW_MONTHS = 12;
/** A budget funding less than this share of an item's estimate is under-budgeted. */
export const PIP_FUNDED_SHARE = '0.9';

export type PipState = 'FUNDED' | 'UNDER_BUDGETED' | 'UNBUDGETED';
export interface PipFunding {
  readonly item: PipItem;
  /** Budget lines naming the item, in a fiscal year no later than the year it falls due. */
  readonly lines: readonly CapexLine[];
  readonly budgeted: Decimal;
  readonly shortfall: Decimal;
  readonly state: PipState;
  /** Whole months from the closing to the due date; negative when due before it. */
  readonly monthsAfter: number | null;
  readonly inWindow: boolean;
}

/** Each PIP item against the budget lines that name it, measured from the closing. */
export function pipFunding(evidence: readonly PackRuleEvidence[], from: MeasuredFrom | null): PipFunding[] {
  const budget = capexBudget(evidence);
  return pipItems(evidence).map((item): PipFunding => {
    const lines = budget.filter((line) => line.pipRef.toLowerCase() === item.itemId.toLowerCase() && (!item.dueOn || !line.year || line.year <= item.dueOn.slice(0, 4)));
    const budgeted = sum(lines, (line) => line.amount);
    const shortfall = D.max(0, item.cost.minus(budgeted));
    const state: PipState = budgeted.lte(0) ? 'UNBUDGETED' : budgeted.lt(item.cost.times(PIP_FUNDED_SHARE)) ? 'UNDER_BUDGETED' : 'FUNDED';
    const monthsAfter = item.dueOn && from ? (item.dueOn < from.date ? -1 : wholeMonths(from.date, item.dueOn)) : null;
    return { item, lines, budgeted, shortfall, state, monthsAfter, inWindow: monthsAfter !== null && monthsAfter < PIP_WINDOW_MONTHS };
  });
}

// ------------------------------------------------------------------ the operating history and the STR report

export interface TrailingWindow {
  readonly from: string;
  readonly to: string;
  readonly rows: readonly PackRuleEvidence[];
  readonly complete: boolean;
}
/** The twelve months to the latest month of an export (fewer when the export holds fewer). */
export function trailing(evidence: readonly PackRuleEvidence[], type: string): TrailingWindow | null {
  const rows = evidence.filter((row) => row.evidenceType === type && MONTH.test(text(row, 'month'))).sort((a, b) => text(a, 'month').localeCompare(text(b, 'month')));
  const latest = rows.at(-1);
  if (!latest) return null;
  const [year = 0, month = 1] = text(latest, 'month').split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 12, 1));
  const from = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
  const own = rows.filter((row) => text(row, 'month') >= from);
  return { from: text(own[0] ?? latest, 'month'), to: text(latest, 'month'), rows: own, complete: own.length === 12 };
}

export interface OperatingFigures {
  readonly window: TrailingWindow;
  readonly occupancy: Decimal | null;
  readonly adr: Decimal | null;
  readonly revpar: Decimal | null;
  readonly roomRevenue: Decimal;
}
export function operatingFigures(evidence: readonly PackRuleEvidence[]): OperatingFigures | null {
  const window = trailing(evidence, OPERATING);
  if (!window) return null;
  const of = (field: string) => sum(window.rows, (row) => dec(row.canonical[field]) ?? new D(0));
  const available = of('rooms_available');
  const sold = of('rooms_sold');
  const roomRevenue = of('room_revenue');
  return { window, occupancy: available.gt(0) ? sold.div(available) : null, adr: sold.gt(0) ? roomRevenue.div(sold) : null, revpar: available.gt(0) ? roomRevenue.div(available) : null, roomRevenue };
}

/** The RevPAR index over the STR report's trailing twelve months: Σ the hotel's RevPAR ÷ Σ the competitive set's × 100. */
export function revparIndex(evidence: readonly PackRuleEvidence[]): { window: TrailingWindow; index: Decimal } | null {
  const window = trailing(evidence, BENCHMARK);
  if (!window) return null;
  const comp = sum(window.rows, (row) => dec(row.canonical['comp_set_revpar']) ?? new D(0));
  return comp.gt(0) ? { window, index: sum(window.rows, (row) => dec(row.canonical['revpar']) ?? new D(0)).div(comp).times(100) } : null;
}

/** The strongest month's room revenue ÷ the weakest, over the operating history's trailing twelve months. */
export function seasonality(evidence: readonly PackRuleEvidence[]): { window: TrailingWindow; peak: PackRuleEvidence; trough: PackRuleEvidence; ratio: Decimal } | null {
  const window = trailing(evidence, OPERATING);
  if (!window?.complete) return null;
  const revenue = (row: PackRuleEvidence) => dec(row.canonical['room_revenue']) ?? new D(0);
  const ranked = [...window.rows].sort((a, b) => revenue(b).comparedTo(revenue(a)) || text(a, 'month').localeCompare(text(b, 'month')));
  const peak = ranked[0];
  const trough = ranked.at(-1);
  if (!peak || !trough || !revenue(trough).gt(0)) return null;
  return { window, peak, trough, ratio: revenue(peak).div(revenue(trough)) };
}

// ------------------------------------------------------------------ the deck's performance claims

export type PerformanceClaimKey = 'REVPAR_INDEX' | 'OCCUPANCY' | 'ADR' | 'REVPAR';
export interface PerformanceClaim {
  readonly key: PerformanceClaimKey;
  readonly label: string;
  /** An index (e.g. 112), a fraction for occupancy, an amount for ADR and RevPAR. */
  readonly value: Decimal;
  readonly currency: string | null;
  readonly quote: PackRuleQuote;
}

const CLAIM_LABELS: Readonly<Record<PerformanceClaimKey, string>> = { REVPAR_INDEX: 'RevPAR index', OCCUPANCY: 'Occupancy', ADR: 'ADR', REVPAR: 'RevPAR' };
/** "a RevPAR index of 112", "an RGI of 112" — never across a colon (a KPI table line). */
const INDEX = /\b(?:RevPAR (?:index|penetration)|RGI|revenue generation index)\b[^:%]*?\b(?:of|was|at|is|reached)\s+([0-9]+(?:\.[0-9]+)?)\b(?!\s?%)/i;
const OCCUPANCY_CLAIM = /\boccupancy\b(?! index)[^:%]*?\b(?:of|was|at|averaged|is|reached)\s+([0-9]+(?:\.[0-9]+)?)\s?%/i;
const AMOUNT_CLAIM = (word: string) => new RegExp(`\\b${word}\\b(?! index)[^:]*?\\b(?:of|was|at|averaged|is|reached)\\s+([A-Z]{3})\\s?([0-9][0-9,]*(?:\\.[0-9]+)?)\\b`, 'i');
const ADR_CLAIM = AMOUNT_CLAIM('(?:ADR|average daily rate)');
const REVPAR_CLAIM = AMOUNT_CLAIM('RevPAR');

/** The performance claims the narrative documents state, first of each. */
export function performanceClaims(pages: readonly PackRulePage[]): PerformanceClaim[] {
  const found = new Map<PerformanceClaimKey, PerformanceClaim>();
  for (const page of claimPages(pages)) {
    for (const sentence of sentences(page.text)) {
      const index = INDEX.exec(sentence);
      if (index && !found.has('REVPAR_INDEX')) {
        const value = dec(index[1]);
        if (value) found.set('REVPAR_INDEX', { key: 'REVPAR_INDEX', label: CLAIM_LABELS.REVPAR_INDEX, value, currency: null, quote: quoteOf(page, sentence) });
      }
      const occupancy = OCCUPANCY_CLAIM.exec(sentence);
      if (occupancy && !found.has('OCCUPANCY')) {
        const value = dec(occupancy[1]);
        if (value) found.set('OCCUPANCY', { key: 'OCCUPANCY', label: CLAIM_LABELS.OCCUPANCY, value: value.div(100), currency: null, quote: quoteOf(page, sentence) });
      }
      for (const [key, pattern] of [['ADR', ADR_CLAIM], ['REVPAR', REVPAR_CLAIM]] as const) {
        if (found.has(key) || (key === 'REVPAR' && index)) continue;
        const match = pattern.exec(sentence);
        const value = dec(match?.[2]);
        if (match && value) found.set(key, { key, label: CLAIM_LABELS[key], value, currency: match[1] ?? null, quote: quoteOf(page, sentence) });
      }
    }
  }
  return (['REVPAR_INDEX', 'OCCUPANCY', 'ADR', 'REVPAR'] as const).flatMap((key) => {
    const claim = found.get(key);
    return claim ? [claim] : [];
  });
}

/** Within `verified` of the claim it holds; beyond `contradicted` it is contradicted (index points; occupancy as a fraction; ADR and RevPAR as a share). */
export const CLAIM_TOLERANCE: Readonly<Record<PerformanceClaimKey, { readonly verified: string; readonly contradicted: string }>> = {
  REVPAR_INDEX: { verified: '1', contradicted: '3' },
  OCCUPANCY: { verified: '0.005', contradicted: '0.015' },
  ADR: { verified: '0.01', contradicted: '0.03' },
  REVPAR: { verified: '0.01', contradicted: '0.03' },
};

export interface PerformanceClaimCheck {
  readonly claim: PerformanceClaim;
  readonly status: 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED' | 'WITHIN_TOLERANCE';
  readonly measured: Decimal | null;
  readonly window: TrailingWindow | null;
  /** The source the claim is read against. */
  readonly source: 'STR' | 'OPERATING';
}

/** Each claim against the STR report (the index) or the operating history (the rest), over the trailing twelve months. */
export function checkPerformanceClaims(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[]): PerformanceClaimCheck[] {
  const index = revparIndex(evidence);
  const operating = operatingFigures(evidence);
  return performanceClaims(pages).map((claim): PerformanceClaimCheck => {
    const source = claim.key === 'REVPAR_INDEX' ? 'STR' : 'OPERATING';
    const window = source === 'STR' ? (index?.window ?? null) : (operating?.window ?? null);
    const measured = claim.key === 'REVPAR_INDEX' ? (index?.index ?? null) : claim.key === 'OCCUPANCY' ? (operating?.occupancy ?? null) : claim.key === 'ADR' ? (operating?.adr ?? null) : (operating?.revpar ?? null);
    if (!measured || !window) return { claim, status: 'UNVERIFIED', measured: null, window, source };
    const gap = claim.key === 'ADR' || claim.key === 'REVPAR' ? claim.value.minus(measured).abs().div(measured) : claim.value.minus(measured).abs();
    const tolerance = CLAIM_TOLERANCE[claim.key];
    return { claim, status: gap.lte(tolerance.verified) ? 'VERIFIED' : gap.gt(tolerance.contradicted) ? 'CONTRADICTED' : 'WITHIN_TOLERANCE', measured, window, source };
  });
}

// ------------------------------------------------------------------ brand fees against rooms revenue

/** Franchise, brand, royalty, reservation, loyalty and marketing-fund fees: what the flag costs. */
export const BRAND_FEE = /\b(?:franchise|brand|royalt(?:y|ies)|reservation|loyalty|marketing (?:fund|assessment))\b/i;
const ROOMS_REVENUE = /\brooms?\b/i;
/** Brand fees ÷ rooms revenue rising every year and ending this many times its first year or more. */
export const BRAND_FEE_OUTPACING_FACTOR = '1.25';

export interface BrandFeeYear {
  readonly year: string;
  readonly fees: Decimal;
  readonly roomsRevenue: Decimal;
  readonly ratio: Decimal | null;
  readonly evidenceIds: readonly string[];
}

/** Brand fees and rooms revenue by fiscal year, the latest five, from the imported P&L. */
export function brandFeeYears(evidence: readonly PackRuleEvidence[]): BrandFeeYear[] {
  const rows = evidence.filter((row) => row.evidenceType === PNL_LINE);
  const { years } = fiscalYears(pnlPeriods(pnlLinesFromRecords(rows)));
  const out = years.map((year): BrandFeeYear => {
    const fees = year.sources.filter((source) => source.kind !== 'REVENUE' && source.kind !== 'OTHER_INCOME' && BRAND_FEE.test(source.account));
    const rooms = year.sources.filter((source) => source.kind === 'REVENUE' && ROOMS_REVENUE.test(source.account));
    const feeTotal = sum(fees, (source) => new D(source.amount).abs());
    const roomsRevenue = sum(rooms, (source) => new D(source.amount).abs());
    return { year: year.period, fees: feeTotal, roomsRevenue, ratio: roomsRevenue.gt(0) ? feeTotal.div(roomsRevenue) : null, evidenceIds: [...fees, ...rooms].map((source) => source.evidenceId) };
  });
  const latest = Number(out.at(-1)?.year);
  return Number.isFinite(latest) ? out.filter((year) => Number(year.year) > latest - 5) : out;
}

/** The hotel's key expenses against revenue in the P&L trend (brand fees are read against rooms revenue on their own). */
export const HOTELS_KEY_EXPENSES: readonly KeyExpense[] = [
  { key: 'rooms_department', label: 'Rooms department', pattern: /\bcost of rooms\b|\brooms department\b/i },
  { key: 'food_and_beverage', label: 'Food and beverage cost', pattern: /\bcost of food\b|\bfood and beverage (?:cost|expense)/i },
  { key: 'utilities', label: 'Utilities and energy', pattern: /\butilit|\benergy\b/i },
  { key: 'repairs', label: 'Repairs and maintenance', pattern: /\brepairs?\b|\bmaintenance\b/i },
];

export const isoDate = (iso: string) => ISO.test(iso);
