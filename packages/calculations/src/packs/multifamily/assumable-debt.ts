import { D } from '../../metrics/decimal';
import { daysBefore, LOAN_TERMS, loanTerms, wholeMonthsBetween, type LoanTerms } from '../realestate/loans';
import { collapse, findMatch, MAX_CITED, type PackRule, type PackRulePage, type PackRuleProposal, type PackRuleQuote } from '../rule-types';
import { grouped, type Decimal } from './shared';

/**
 * The multifamily assumable-debt lens (T-239, lens `multifamily.assumable-debt`): where the price capitalises a
 * premium for taking over the seller's existing loan, the premium is recomputed from the loan terms in evidence
 * (`realestate.loan_terms`) and a comparable new-debt quote in the room — never a live rate feed. Deterministic,
 * decimal-only, drafts for a reviewer. Its thresholds and discount convention are the pack config below, versioned
 * with the pack; no number lives in the rule body.
 */
export const ASSUMABLE_DEBT_CONFIG = {
  version: 'assumable-debt-1',
  /** The spread's value is discounted at the comparable new-debt rate the quote states… */
  discountRate: 'NEW_DEBT_RATE',
  /** …monthly, as a level annuity over the whole months from the closing to the loan's maturity… */
  compounding: 'MONTHLY',
  /** …on the outstanding balance, as if interest-only: no amortization is modelled (the lens is no debt model). */
  balance: 'OUTSTANDING_INTEREST_ONLY',
  /** The priced premium may exceed the supportable one by this share of the priced premium before it is a finding. */
  premiumTolerance: '0.02',
} as const;

const PREMIUM = /assumption premium of\s*([A-Z]{3})\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
const STATED_FEE = /assumption fee of\s*([0-9]+(?:\.[0-9]+)?)\s*%/i;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const CLOSING = new RegExp(`(?:target|expected|anticipated|scheduled) closing(?: date)?\\s*(?:is|of|on|:)?\\s*(\\d{4}-\\d{2}-\\d{2}|\\d{1,2} (?:${MONTHS.join('|')}) \\d{4})`, 'i');
/** A lender's consent to the assumption, granted: a sentence in the room, never the memorandum's "subject to consent". */
const CONSENT_GRANTED = [
  /\b(?:lender|servicer)(?:'s|’s)?\b[^.]{0,80}?\bconsent\b[^.]{0,20}?\bto (?:the )?(?:transfer and )?assumption\b[^.]{0,60}?\b(?:has been|was|is hereby) (?:granted|given|issued)\b/i,
  /\bconsent to (?:the )?(?:transfer and )?assumption\b[^.]{0,60}?\b(?:has been|was|is hereby) (?:granted|given|issued)\b/i,
  /\b(?:hereby )?approves the (?:transfer and )?assumption\b/i,
];

const figure = (value: string | undefined) => new D((value ?? '0').replaceAll(',', ''));
const isoOf = (raw: string): string | null => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const [day, month, year] = raw.split(' ');
  const index = MONTHS.indexOf((month ?? '').toLowerCase());
  return index < 0 || !day || !year ? null : `${year}-${String(index + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
};
const pct = (value: Decimal) => `${value.toFixed(2)}%`;
const quoteOf = (match: { page: PackRulePage; quote: string }): PackRuleQuote => ({ documentId: match.page.documentId, pageNumber: match.page.pageNumber, quote: match.quote });

export interface PremiumRecomputation {
  /** The supportable premium: never below zero. */
  readonly supportable: Decimal;
  /** The spread's present value before fees (zero when the loan cannot be taken over). */
  readonly spreadValue: Decimal;
  readonly fee: Decimal;
  readonly transferCosts: Decimal;
  readonly months: number;
  /** Why the loan supports nothing at all, when it does not. */
  readonly zeroBecause: 'BARRED' | 'LOCKOUT' | 'MATURED' | 'NO_SPREAD' | null;
}

/**
 * What a loan's assumption is worth to a buyer closing on `closing`: the present value of paying the loan's rate
 * instead of the new-debt rate on the outstanding balance, every month to maturity, discounted at the new-debt
 * rate, net of the assumption fee and transfer costs. A loan the documents bar from assumption, or that sits inside
 * an assumption lockout past the closing, supports nothing. HUD and agency loans run through the same arithmetic:
 * a HUD 223(f) loan's long remaining term simply carries more months.
 */
export function recomputePremium(loan: LoanTerms, newDebtRatePct: Decimal, closing: string): PremiumRecomputation {
  const balance = loan.balance ?? new D(0);
  const fee = balance.times(loan.assumptionFeePct ?? 0).div(100).plus(loan.assumptionFeeAmount ?? 0);
  const transferCosts = loan.transferCosts ?? new D(0);
  const months = loan.maturityDate ? wholeMonthsBetween(closing, loan.maturityDate) : 0;
  const zero = (zeroBecause: PremiumRecomputation['zeroBecause']): PremiumRecomputation => ({ supportable: new D(0), spreadValue: new D(0), fee, transferCosts, months, zeroBecause });
  if (loan.assumption === 'barred') return zero('BARRED');
  if (loan.assumptionLockoutEnd && loan.assumptionLockoutEnd > closing) return zero('LOCKOUT');
  if (months === 0) return zero('MATURED');
  const spread = newDebtRatePct.minus(loan.ratePct ?? newDebtRatePct);
  if (spread.lessThanOrEqualTo(0)) return zero('NO_SPREAD');
  const monthlySaving = balance.times(spread).div(1200);
  const r = newDebtRatePct.div(1200);
  const annuity = r.isZero() ? new D(months) : new D(1).minus(new D(1).plus(r).pow(-months)).div(r);
  const spreadValue = monthlySaving.times(annuity);
  const net = spreadValue.minus(fee).minus(transferCosts);
  return { supportable: net.greaterThan(0) ? net : new D(0), spreadValue, fee, transferCosts, months, zeroBecause: null };
}

/** The pages that carry the lender's granted consent to the assumption. */
function consentInRoom(pages: readonly PackRulePage[]): { page: PackRulePage; quote: string } | null {
  for (const pattern of CONSENT_GRANTED) {
    const match = findMatch(pages, pattern);
    if (match) return match;
  }
  return null;
}

export const MULTIFAMILY_ASSUMABLE_DEBT: PackRule = {
  id: 'multifamily-assumable-debt',
  version: '1',
  evidenceTypes: [LOAN_TERMS],
  readsDocuments: true,
  detect: ({ evidence, pages }) => {
    // The price basis is a document: until the room has been read, nothing is drafted (no stale gap is left behind).
    if (pages.length === 0) return [];
    const loans = loanTerms(evidence);
    const existing = loans.filter((loan) => loan.kind === 'existing');
    const quotes = loans.filter((loan) => loan.kind === 'quote' && loan.ratePct);
    const premium = findMatch(pages, PREMIUM);
    const proposals: PackRuleProposal[] = [];

    // Lender approval timelines the documents state, set against the closing (0, informational).
    const closingMatch = findMatch(pages, CLOSING);
    const statedClosing = closingMatch ? isoOf(closingMatch.match[1] ?? '') : null;
    for (const loan of existing.filter((row) => (row.instrument === 'agency' || row.instrument === 'hud') && row.approvalDays?.greaterThan(0))) {
      const days = loan.approvalDays?.toNumber() ?? 0;
      proposals.push({
        key: `approval:${loan.loanId}`,
        domain: 'LEGAL',
        title: `Lender approval of the assumption: ${days} days (${loan.loanId})`,
        description: `The ${loan.program ?? loan.instrument} loan's documents (${loan.source}) give ${loan.lender} ${days} days to approve an assumption. ${statedClosing ? `Against the closing on ${statedClosing}, the application must be with the lender by ${daysBefore(statedClosing, days)}.` : 'No closing date is stated in the room: set the application date against the closing schedule.'} A dated obligation for the closing schedule, not a price term.`,
        severity: 'INFO',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A dated obligation against the closing schedule; informational, never a price term.',
        evidenceIds: [loan.evidenceId],
        ...(closingMatch ? { quotes: [quoteOf(closingMatch)] } : {}),
      });
    }

    // Everything else rests on the price capitalising a premium for the takeover.
    if (!premium) return proposals;
    const currency = premium.match[1]?.toUpperCase() ?? '';
    const priced = figure(premium.match[2]);
    const premiumQuote = quoteOf(premium);
    if (existing.length === 0) {
      return [
        ...proposals,
        {
          key: 'loan-documents-missing',
          domain: 'LEGAL',
          title: 'Assumption premium priced with no loan documents in evidence',
          description: `The price capitalises an assumption premium of ${currency} ${grouped(priced)}, but no loan terms confirmed from the loan documents are in evidence: the rate, balance, maturity and assumption terms the premium rests on are missing. Ask the seller for the loan agreement, note and any servicer statement, and import the confirmed loan terms. Nothing is assumed in their absence.`,
          severity: 'MEDIUM',
          confidence: 'HIGH',
          direction: 0,
          directionRationale: 'A gap: the premium cannot be tested until the loan documents are in the room.',
          evidenceIds: [],
          quotes: [premiumQuote],
        },
      ];
    }

    // Consent: a takeover the documents bar, or one needing the lender's consent with none in the room (−1).
    const consent = consentInRoom(pages);
    for (const loan of existing) {
      const barred = loan.assumption === 'barred';
      if (!barred && !(loan.assumption === 'lender_consent' && !consent)) continue;
      proposals.push({
        key: `consent:${loan.loanId}`,
        domain: 'LEGAL',
        title: barred ? `Loan documents bar the assumption the price relies on (${loan.loanId})` : `Lender consent to the assumption not in the room (${loan.loanId})`,
        description: barred
          ? `The price assumes the buyer takes over ${loan.lender}'s loan, but its documents (${loan.source}) bar an assumption. The premium of ${currency} ${grouped(priced)} rests on a takeover the loan does not allow.`
          : `The price assumes the buyer takes over ${loan.lender}'s loan; its documents (${loan.source}) permit an assumption only with the lender's consent, and no consent is in the room. Until it is, the takeover and the ${currency} ${grouped(priced)} premium rest on a decision the lender has not made.`,
        severity: barred ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        evidenceIds: [loan.evidenceId],
        quotes: [premiumQuote],
      });
    }

    // The recomputation needs a comparable new-debt rate in evidence and a closing date; without them it is a gap.
    const quote = [...quotes].sort((x, y) => (x.ratePct as Decimal).comparedTo(y.ratePct as Decimal) || x.loanId.localeCompare(y.loanId))[0];
    const closing = statedClosing ?? existing.map((loan) => loan.balanceAsOf).find(Boolean) ?? null;
    if (!quote || !closing) {
      proposals.push({
        key: !quote ? 'new-debt-quote-missing' : 'closing-date-missing',
        domain: 'FINANCIAL',
        title: !quote ? 'No new-debt quote in evidence to test the assumption premium' : 'No closing date in evidence to test the assumption premium',
        description: !quote
          ? `The price capitalises an assumption premium of ${currency} ${grouped(priced)}. Testing it needs the rate comparable new debt would cost, as a quote or term sheet in the room; none is in evidence. Pactlab never assumes a market rate.`
          : `The price capitalises an assumption premium of ${currency} ${grouped(priced)}. Testing it needs the closing date the remaining term runs from; none is stated in the room or on the loan's balance.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A gap: the premium cannot be recomputed without it, and nothing is assumed in its place.',
        evidenceIds: existing.map((loan) => loan.evidenceId).slice(0, MAX_CITED),
        quotes: [premiumQuote],
      });
      return proposals;
    }

    const newRate = quote.ratePct as Decimal;
    const results = existing.map((loan) => ({ loan, result: recomputePremium(loan, newRate, closing) }));
    const supportable = results.reduce((total, { result }) => total.plus(result.supportable), new D(0));
    const evidenceIds = [...existing.map((loan) => loan.evidenceId), quote.evidenceId].slice(0, MAX_CITED);
    const quotesCited = [premiumQuote, ...(closingMatch ? [quoteOf(closingMatch)] : [])];
    const workings = results
      .map(({ loan, result }) => {
        const head = `${loan.loanId} (${loan.lender}${loan.program ? `, ${loan.program}` : ''}, ${loan.source})`;
        if (result.zeroBecause === 'BARRED') return `${head}: the documents bar an assumption, so it supports nothing`;
        if (result.zeroBecause === 'LOCKOUT') return `${head}: it may not be assumed before ${loan.assumptionLockoutEnd}, after the closing on ${closing}, so it supports nothing`;
        if (result.zeroBecause === 'MATURED') return `${head}: no remaining term after the closing on ${closing}`;
        if (result.zeroBecause === 'NO_SPREAD') return `${head}: its ${pct(loan.ratePct ?? new D(0))} rate is no cheaper than the ${pct(newRate)} quote`;
        return `${head}: ${pct(loan.ratePct ?? new D(0))} against the ${pct(newRate)} quote on ${currency} ${grouped(loan.balance ?? new D(0))} over ${result.months} months is worth ${currency} ${grouped(result.spreadValue)}, less an assumption fee of ${currency} ${grouped(result.fee)}${loan.assumptionFeePct ? ` (${pct(loan.assumptionFeePct)})` : ''} and transfer costs of ${currency} ${grouped(result.transferCosts)}`;
      })
      .join('; ');
    const convention = `Discounted monthly at the new-debt rate (${quote.loanId}, ${quote.lender}, ${quote.source}), interest-only on the outstanding balance, from the closing on ${closing} to maturity (${ASSUMABLE_DEBT_CONFIG.version}).`;
    const feeClaim = collapse(premium.page.text).match(STATED_FEE);
    const documentedFee = existing.find((loan) => loan.assumptionFeePct)?.assumptionFeePct;
    const feeNote =
      feeClaim && documentedFee && !figure(feeClaim[1]).equals(documentedFee)
        ? ` The memorandum states an assumption fee of ${feeClaim[1]}%; the loan documents set ${pct(documentedFee)}.`
        : '';

    const gap = priced.minus(supportable);
    if (gap.greaterThan(priced.times(ASSUMABLE_DEBT_CONFIG.premiumTolerance))) {
      proposals.push({
        key: `premium-unsupported:${closing}`,
        domain: 'FINANCIAL',
        title: 'Assumption premium above what the loan documents support',
        description: `The price capitalises an assumption premium of ${currency} ${grouped(priced)}; recomputed from the loan documents it supports ${currency} ${grouped(supportable)}, ${currency} ${grouped(gap)} less. ${workings}.${feeNote} ${convention}`,
        severity: supportable.isZero() ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        pricedRisk: {
          type: 'PRICE_REDUCTION',
          currency,
          low: gap.toFixed(2),
          high: priced.toFixed(2),
          basis: `Low: the priced premium (${currency} ${grouped(priced)}) less the supportable premium (${currency} ${grouped(supportable)}). High: the whole premium, if the loan cannot be taken over.`,
        },
        evidenceIds,
        quotes: quotesCited,
      });
    } else if (supportable.greaterThanOrEqualTo(priced)) {
      proposals.push({
        key: `premium-supported:${closing}`,
        domain: 'FINANCIAL',
        title: 'Assumption premium supported by the loan documents (cushion, not price)',
        description: `The price capitalises an assumption premium of ${currency} ${grouped(priced)}; recomputed from the loan documents it supports ${currency} ${grouped(supportable)}, ${currency} ${grouped(supportable.minus(priced))} more. ${workings}. ${convention} Confirmed value for the buyer only — never a reason to pay more.`,
        severity: 'LOW',
        confidence: 'HIGH',
        direction: 1,
        valueConfirmation: {
          valueDriver: 'Below-market assumable debt',
          impliedValue: { low: priced.toFixed(2), high: supportable.toFixed(2), currency },
          basis: `Priced premium ${currency} ${grouped(priced)}; supportable premium from the loan documents ${currency} ${grouped(supportable)}.`,
        },
        evidenceIds,
        quotes: quotesCited,
      });
    }
    return proposals;
  },
};

/** The rules the multifamily lenses add (T-239); never part of the pack's core rules. */
export const MULTIFAMILY_LENS_RULES: readonly PackRule[] = [MULTIFAMILY_ASSUMABLE_DEBT];
