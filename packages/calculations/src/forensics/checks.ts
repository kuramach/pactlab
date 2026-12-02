import type Decimal from 'decimal.js';
import { D, parseDecimal, sum } from '../metrics/decimal';
import { FORENSICS_VERSION, type ForensicCheck, type ForensicResult, type LedgerCompany, type LedgerProviderWords, type LedgerTransaction } from './types';

/** The words `forensics-1` was first written with; the default, so a QuickBooks result reads as it always has. */
export const QUICKBOOKS_WORDS: LedgerProviderWords = { system: 'QuickBooks', company: 'QuickBooks company' };

/** Named thresholds (ADR 0078 §3). They change only with a version bump. */
export const FORENSIC_THRESHOLDS = {
  /** Account history. */
  HISTORY_BEFORE_CREATION_DAYS: 30,
  MIN_COMPANY_AGE_MONTHS: 12,
  CLAIMED_HISTORY_MONTHS: 24,
  /** Posting lag (bulk entry). */
  BULK_SHARE: '0.5',
  BULK_WINDOW_DAYS: 14,
  LATE_ENTRY_DAYS: 60,
  /** Benford (Nigrini's first-digit MAD). */
  BENFORD_MIN_AMOUNT: '10',
  BENFORD_MIN_COUNT: 1000,
  BENFORD_NONCONFORMITY_MAD: 0.015,
  /** Round amounts. */
  ROUND_MIN_AMOUNT: '1000',
  ROUND_SHARE_MAX: '0.2',
  /** Smooth series. */
  SMOOTH_MIN_MONTHS: 24,
  SMOOTH_CV_MIN: 0.05,
  /** Triangulation. */
  TRIANGULATION_TOLERANCE: '0.02',
  /**
   * Stripe ↔ bank (T-200d): Stripe pays out net of its processing fees, so the bank may receive up to this
   * much less than Stripe billed before a quarter counts as a mismatch; never more than Stripe billed.
   */
  PROCESSOR_FEE_ALLOWANCE: '0.035',
} as const;

const T = FORENSIC_THRESHOLDS;
const DAY_MS = 24 * 60 * 60 * 1000;

function result(check: ForensicCheck, fields: Omit<ForensicResult, 'check' | 'version'>): ForensicResult {
  return { check, version: FORENSICS_VERSION, ...fields };
}

const live = (transactions: readonly LedgerTransaction[]) => transactions.filter((t) => !t.voided);
const invoicesOf = (transactions: readonly LedgerTransaction[]) => live(transactions).filter((t) => t.kind === 'INVOICE');
const dateOf = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00Z`);
const monthsBetween = (from: Date, to: Date) => (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
const amountOf = (t: LedgerTransaction): Decimal => parseDecimal(t.amount) ?? new D(0);
const pct = (value: Decimal) => value.times(100).toDecimalPlaces(1, D.ROUND_HALF_EVEN).toFixed(1);

/**
 * a. Account history: the company file's creation date against the history it holds. A file created
 * after its own earliest transactions, or a young file holding years of them, is flagged once. A
 * migration from another system does this honestly too, so the finding asks for the migration record.
 */
export function companyAgeCheck(company: LedgerCompany, transactions: readonly LedgerTransaction[], pulledAt: Date, provider: LedgerProviderWords = QUICKBOOKS_WORDS): ForensicResult {
  const thresholds = {
    HISTORY_BEFORE_CREATION_DAYS: String(T.HISTORY_BEFORE_CREATION_DAYS),
    MIN_COMPANY_AGE_MONTHS: String(T.MIN_COMPANY_AGE_MONTHS),
    CLAIMED_HISTORY_MONTHS: String(T.CLAIMED_HISTORY_MONTHS),
  };
  const dated = live(transactions);
  if (!company.createdOn)
    return result('COMPANY_AGE', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'company-age', period: null, title: 'Company creation date not available', detail: 'The provider did not state when the company file was created, so its age cannot be checked.', figures: {}, thresholds, evidenceIds: [company.evidenceId] });
  if (dated.length === 0)
    return result('COMPANY_AGE', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'company-age', period: null, title: 'No transactions to compare', detail: 'The pull holds no transactions.', figures: {}, thresholds, evidenceIds: [company.evidenceId] });
  const created = dateOf(company.createdOn);
  const sorted = [...dated].sort((a, b) => (a.txnDate < b.txnDate ? -1 : a.txnDate > b.txnDate ? 1 : 0));
  const earliest = sorted[0] as LedgerTransaction;
  const latest = sorted[sorted.length - 1] as LedgerTransaction;
  const daysBefore = Math.floor((created.getTime() - dateOf(earliest.txnDate).getTime()) / DAY_MS);
  const ageMonths = monthsBetween(created, pulledAt);
  const historyMonths = monthsBetween(dateOf(earliest.txnDate), dateOf(latest.txnDate)) + 1;
  const reasons: string[] = [];
  if (daysBefore > T.HISTORY_BEFORE_CREATION_DAYS) reasons.push(`its earliest transaction (${earliest.txnDate}) is ${daysBefore} days before the file was created (${company.createdOn})`);
  if (ageMonths < T.MIN_COMPANY_AGE_MONTHS && historyMonths >= T.CLAIMED_HISTORY_MONTHS) reasons.push(`the file is ${ageMonths} months old but holds ${historyMonths} months of transactions`);
  const figures = { createdOn: company.createdOn, earliestTransaction: earliest.txnDate, latestTransaction: latest.txnDate, companyAgeMonths: String(ageMonths), historyMonths: String(historyMonths) };
  if (reasons.length === 0)
    return result('COMPANY_AGE', { outcome: 'PASS', direction: 0, key: 'company-age', period: null, title: 'Company file age is consistent with its history', detail: `Created ${company.createdOn}; transactions from ${earliest.txnDate}.`, figures, thresholds, evidenceIds: [company.evidenceId] });
  return result('COMPANY_AGE', {
    outcome: 'FLAG',
    direction: -1,
    key: 'company-age',
    period: null,
    title: 'The ledger holds more history than the company file is old',
    detail: `The ${provider.company} was created on ${company.createdOn}, but ${reasons.join(', and ')}. Ask the seller for the record of any migration from an earlier system; until it is on file the earlier history is not system-of-record evidence.`,
    figures,
    thresholds,
    evidenceIds: [company.evidenceId, earliest.evidenceId],
  });
}

/**
 * b. Posting lag: each invoice's creation time in the provider against its transaction date. A fiscal
 * year whose revenue was mostly created inside one short window, well after the year ended, was
 * bulk-entered later rather than recorded at the time.
 */
/** Fiscal years are calendar years here; a pact with another year end is a follow-up. */
export function postingLagChecks(transactions: readonly LedgerTransaction[], provider: LedgerProviderWords = QUICKBOOKS_WORDS): ForensicResult[] {
  const thresholds = { BULK_SHARE: T.BULK_SHARE, BULK_WINDOW_DAYS: String(T.BULK_WINDOW_DAYS), LATE_ENTRY_DAYS: String(T.LATE_ENTRY_DAYS) };
  const invoices = invoicesOf(transactions);
  if (invoices.every((t) => t.createdAt === null))
    return [result('POSTING_LAG', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'posting-lag', period: null, title: 'Record creation times not available', detail: 'The provider did not state when each invoice was entered.', figures: {}, thresholds, evidenceIds: [] })];
  const byYear = new Map<number, LedgerTransaction[]>();
  for (const invoice of invoices) {
    const fy = dateOf(invoice.txnDate).getUTCFullYear();
    byYear.set(fy, [...(byYear.get(fy) ?? []), invoice]);
  }
  const out: ForensicResult[] = [];
  for (const [fy, rows] of [...byYear].sort(([a], [b]) => a - b)) {
    const yearEnd = new Date(Date.UTC(fy, 11, 31));
    const lateFrom = yearEnd.getTime() + T.LATE_ENTRY_DAYS * DAY_MS;
    const total = sum(rows.map(amountOf));
    if (total.lte(0)) continue;
    const late = rows
      .flatMap((r) => (r.createdAt !== null && new Date(r.createdAt).getTime() > lateFrom ? [{ row: r, at: new Date(r.createdAt).getTime(), on: r.createdAt.slice(0, 10) }] : []))
      .sort((x, y) => x.at - y.at);
    let best = { share: new D(0), from: '', to: '', ids: [] as string[] };
    for (const first of late) {
      const window = late.filter((entry) => entry.at >= first.at && entry.at < first.at + T.BULK_WINDOW_DAYS * DAY_MS);
      const share = sum(window.map((entry) => amountOf(entry.row))).dividedBy(total);
      const last = window[window.length - 1] ?? first;
      if (share.gt(best.share)) best = { share, from: first.on, to: last.on, ids: window.map((entry) => entry.row.evidenceId) };
    }
    const period = `FY${fy}`;
    const figures = { revenue: total.toFixed(), bulkShare: best.share.toDecimalPlaces(4).toFixed(), windowFrom: best.from, windowTo: best.to, yearEnd: yearEnd.toISOString().slice(0, 10) };
    if (best.share.gt(T.BULK_SHARE))
      out.push(
        result('POSTING_LAG', {
          outcome: 'FLAG',
          direction: -1,
          key: `posting-lag:${period}`,
          period,
          title: `${period} revenue was entered in bulk after the year ended`,
          detail: `${pct(best.share)}% of ${period} invoice revenue was created in ${provider.system} between ${best.from} and ${best.to}, more than ${T.LATE_ENTRY_DAYS} days after the year ended on ${figures.yearEnd}. Entered at the time, it would have been spread across the year. Ask the seller how and when these invoices were recorded.`,
          figures,
          thresholds,
          evidenceIds: best.ids.slice(0, 25),
        }),
      );
    else out.push(result('POSTING_LAG', { outcome: 'PASS', direction: 0, key: `posting-lag:${period}`, period, title: `${period} revenue was entered over the year`, detail: 'No bulk entry after year end.', figures, thresholds, evidenceIds: [] }));
  }
  return out;
}

/** c. Edit and backdate activity: only where the provider's API offers an audit log. */
export function editActivityCheck(auditLogAvailable: boolean): ForensicResult {
  return result('EDIT_ACTIVITY', {
    outcome: 'NOT_AVAILABLE',
    direction: 0,
    key: 'edit-activity',
    period: null,
    title: 'Edit and backdate activity not available',
    detail: auditLogAvailable ? 'The audit log was read but no check is defined for it yet.' : "The provider's API does not offer an audit or change log Pactlab has verified, so edits to closed periods cannot be checked.",
    figures: {},
    thresholds: {},
    evidenceIds: [],
  });
}

const LEGAL_SUFFIXES = /\b(incorporated|inc|corporation|corp|company|co|llc|l\.l\.c|ltd|limited|plc|gmbh|ag|sas|sa|sarl|kk|bv|nv|pty|lp|llp)\b/g;

/** Case, punctuation and legal suffixes removed, so "Acme Widgets, Inc." equals "ACME WIDGETS". */
export function normalizeEntityName(name: string): string {
  return name
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replaceAll(/[.,'"()]/g, ' ')
    .replaceAll(LEGAL_SUFFIXES, ' ')
    .replaceAll(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Identity: the provider account's legal name and tax id against the target's names and documents. */
export function identityCheck(company: LedgerCompany, target: { readonly names: readonly string[]; readonly taxIdLast4: string | null }, provider: LedgerProviderWords = QUICKBOOKS_WORDS): ForensicResult {
  const stated = company.legalName ?? company.companyName;
  const thresholds = { NAME_MATCH: 'exact after normalization' };
  if (!stated)
    return result('IDENTITY', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'identity', period: null, title: 'Legal name not available', detail: 'The provider did not state the company name.', figures: {}, thresholds, evidenceIds: [company.evidenceId] });
  const known = target.names.map(normalizeEntityName).filter(Boolean);
  const nameMatches = known.includes(normalizeEntityName(stated));
  const taxMismatch = company.taxIdLast4 !== null && target.taxIdLast4 !== null && company.taxIdLast4 !== target.taxIdLast4;
  const figures = { providerName: stated, targetNames: target.names.join(' | '), ...(company.taxIdLast4 ? { providerTaxIdLast4: company.taxIdLast4 } : {}) };
  if (nameMatches && !taxMismatch)
    return result('IDENTITY', { outcome: 'PASS', direction: 0, key: 'identity', period: null, title: 'The ledger belongs to the target', detail: `"${stated}" matches the pact's target.`, figures, thresholds, evidenceIds: [company.evidenceId] });
  const reasons = [!nameMatches ? `its name "${stated}" matches none of the target's names (${target.names.join(', ') || 'none recorded'})` : null, taxMismatch ? `its tax id ends ${company.taxIdLast4}, not ${target.taxIdLast4}` : null].filter(Boolean);
  return result('IDENTITY', {
    outcome: 'FLAG',
    direction: -1,
    key: 'identity',
    period: null,
    title: 'The connected ledger may not be the target company',
    detail: `The ${provider.company} connected to this pact: ${reasons.join('; ')}. Confirm with the seller which legal entity the books belong to.`,
    figures,
    thresholds,
    evidenceIds: [company.evidenceId],
  });
}

/** Benford's expected first-digit proportions, log10(1 + 1/d). Ratios, not money, so floats are fine here. */
export const BENFORD_EXPECTED: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => Math.log10(1 + 1 / d));

/** The first significant digit of a positive decimal string. */
function firstDigit(amount: Decimal): number | null {
  const digits = amount.abs().toFixed().replace('.', '').replace(/^0+/, '');
  const first = Number(digits[0]);
  return first >= 1 && first <= 9 ? first : null;
}

/** First-digit distribution: Nigrini's mean absolute deviation from Benford, a screen and never proof. */
export function benfordCheck(transactions: readonly LedgerTransaction[]): ForensicResult {
  const amounts = invoicesOf(transactions)
    .map(amountOf)
    .filter((a) => a.gte(T.BENFORD_MIN_AMOUNT));
  const thresholds = { BENFORD_MIN_AMOUNT: T.BENFORD_MIN_AMOUNT, BENFORD_MIN_COUNT: String(T.BENFORD_MIN_COUNT), BENFORD_NONCONFORMITY_MAD: String(T.BENFORD_NONCONFORMITY_MAD) };
  if (amounts.length < T.BENFORD_MIN_COUNT)
    return result('BENFORD', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'benford', period: null, title: 'Too few amounts for a first-digit test', detail: `${amounts.length} invoice amounts of ${T.BENFORD_MIN_AMOUNT} or more; the test needs ${T.BENFORD_MIN_COUNT}.`, figures: { count: String(amounts.length) }, thresholds, evidenceIds: [] });
  const counts = new Array<number>(9).fill(0);
  for (const amount of amounts) {
    const d = firstDigit(amount);
    if (d) counts[d - 1] = (counts[d - 1] ?? 0) + 1;
  }
  const n = counts.reduce((a, b) => a + b, 0);
  const deviations = counts.map((c, i) => Math.abs(c / n - (BENFORD_EXPECTED[i] ?? 0)));
  const mad = deviations.reduce((a, b) => a + b, 0) / 9;
  const worst = deviations.map((dev, i) => ({ digit: i + 1, dev })).sort((a, b) => b.dev - a.dev).slice(0, 2).map((w) => w.digit);
  const figures = { count: String(n), mad: mad.toFixed(4), ...Object.fromEntries(counts.map((c, i) => [`digit${i + 1}`, (c / n).toFixed(4)])) };
  if (mad <= T.BENFORD_NONCONFORMITY_MAD)
    return result('BENFORD', { outcome: 'PASS', direction: 0, key: 'benford', period: null, title: 'Invoice amounts conform to the first-digit distribution', detail: `MAD ${mad.toFixed(4)} over ${n} amounts.`, figures, thresholds, evidenceIds: [] });
  return result('BENFORD', {
    outcome: 'FLAG',
    direction: 0,
    key: 'benford',
    period: null,
    title: "Invoice amounts don't follow the usual first-digit pattern",
    detail: `Over ${n} invoice amounts, the first-digit distribution deviates from Benford's by a mean absolute deviation of ${mad.toFixed(4)} (nonconformity above ${T.BENFORD_NONCONFORMITY_MAD}); digits ${worst.join(' and ')} deviate most. This is a screen, not proof: pricing tiers and fixed fees can do it honestly. Ask the seller how prices are set.`,
    figures,
    thresholds,
    evidenceIds: [],
  });
}

/** An excess of round amounts: whole multiples of 100 among amounts of 1,000 or more. */
export function roundAmountsCheck(transactions: readonly LedgerTransaction[]): ForensicResult {
  const rows = invoicesOf(transactions).filter((t) => amountOf(t).gte(T.ROUND_MIN_AMOUNT));
  const thresholds = { ROUND_MIN_AMOUNT: T.ROUND_MIN_AMOUNT, ROUND_SHARE_MAX: T.ROUND_SHARE_MAX };
  if (rows.length === 0)
    return result('ROUND_AMOUNTS', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'round-amounts', period: null, title: 'No amounts of 1,000 or more', detail: 'Nothing to test.', figures: {}, thresholds, evidenceIds: [] });
  const round = rows.filter((t) => amountOf(t).mod(100).isZero());
  const share = new D(round.length).dividedBy(rows.length);
  const figures = { count: String(rows.length), round: String(round.length), share: share.toDecimalPlaces(4).toFixed() };
  if (share.lte(T.ROUND_SHARE_MAX))
    return result('ROUND_AMOUNTS', { outcome: 'PASS', direction: 0, key: 'round-amounts', period: null, title: 'Round amounts are within the usual share', detail: `${pct(share)}% of ${rows.length} amounts.`, figures, thresholds, evidenceIds: [] });
  return result('ROUND_AMOUNTS', {
    outcome: 'FLAG',
    direction: -1,
    key: 'round-amounts',
    period: null,
    title: 'An unusual share of invoice amounts are round numbers',
    detail: `${pct(share)}% of the ${rows.length} invoices of 1,000 or more are whole multiples of 100 (more than ${pct(new D(T.ROUND_SHARE_MAX))}% is unusual for usage- or quantity-priced sales). Ask the seller for the contracts behind them.`,
    figures,
    thresholds,
    evidenceIds: round.slice(0, 25).map((t) => t.evidenceId),
  });
}

/** Monthly invoice revenue, YYYY-MM → decimal. */
export function ledgerMonthlyRevenue(transactions: readonly LedgerTransaction[]): Map<string, Decimal> {
  const months = new Map<string, Decimal>();
  for (const invoice of invoicesOf(transactions)) {
    const month = invoice.txnDate.slice(0, 7);
    months.set(month, (months.get(month) ?? new D(0)).plus(amountOf(invoice)));
  }
  return new Map([...months].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** An implausibly smooth series: month-on-month revenue changes that barely vary over two years or more. */
export function smoothSeriesCheck(transactions: readonly LedgerTransaction[]): ForensicResult {
  const series = [...ledgerMonthlyRevenue(transactions).values()];
  const thresholds = { SMOOTH_MIN_MONTHS: String(T.SMOOTH_MIN_MONTHS), SMOOTH_CV_MIN: String(T.SMOOTH_CV_MIN) };
  if (series.length < T.SMOOTH_MIN_MONTHS)
    return result('SMOOTH_SERIES', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'smooth-series', period: null, title: 'Too few months for a smoothness test', detail: `${series.length} months; the test needs ${T.SMOOTH_MIN_MONTHS}.`, figures: { months: String(series.length) }, thresholds, evidenceIds: [] });
  const changes = series.slice(1).map((value, i) => value.minus(series[i] ?? value));
  const mean = sum(changes).dividedBy(changes.length);
  if (mean.isZero())
    return result('SMOOTH_SERIES', { outcome: 'PASS', direction: 0, key: 'smooth-series', period: null, title: 'Revenue moves both ways', detail: 'The average monthly change is zero.', figures: { months: String(series.length) }, thresholds, evidenceIds: [] });
  const variance = sum(changes.map((c) => c.minus(mean).pow(2))).dividedBy(changes.length);
  const cv = variance.sqrt().dividedBy(mean.abs()).toNumber();
  const figures = { months: String(series.length), meanChange: mean.toDecimalPlaces(2).toFixed(), coefficientOfVariation: cv.toFixed(4) };
  if (cv >= T.SMOOTH_CV_MIN)
    return result('SMOOTH_SERIES', { outcome: 'PASS', direction: 0, key: 'smooth-series', period: null, title: 'Monthly revenue varies as real revenue does', detail: `Coefficient of variation ${cv.toFixed(4)}.`, figures, thresholds, evidenceIds: [] });
  return result('SMOOTH_SERIES', {
    outcome: 'FLAG',
    direction: -1,
    key: 'smooth-series',
    period: null,
    title: 'Monthly revenue grows too smoothly',
    detail: `Over ${series.length} months revenue changed by almost the same amount every month (coefficient of variation ${cv.toFixed(4)}, below ${T.SMOOTH_CV_MIN}). Real revenue moves with customers, seasons and timing. Compare it with an independent system before relying on it.`,
    figures,
    thresholds,
    evidenceIds: [],
  });
}

/** Duplicate or recycled invoice numbers: one number on invoices with different customers, amounts or dates, or reused after a void. */
export function duplicateNumbersCheck(transactions: readonly LedgerTransaction[]): ForensicResult {
  const byNumber = new Map<string, LedgerTransaction[]>();
  for (const t of transactions) if (t.kind === 'INVOICE' && t.docNumber) byNumber.set(t.docNumber, [...(byNumber.get(t.docNumber) ?? []), t]);
  const reused = [...byNumber].filter(([, rows]) => rows.length > 1);
  const thresholds = { DUPLICATES_ALLOWED: '0' };
  if (reused.length === 0)
    return result('DUPLICATE_DOCUMENT_NUMBERS', { outcome: 'PASS', direction: 0, key: 'duplicate-numbers', period: null, title: 'Invoice numbers are unique', detail: `${byNumber.size} numbers.`, figures: { numbers: String(byNumber.size) }, thresholds, evidenceIds: [] });
  const examples = reused.slice(0, 5).map(([number]) => number);
  return result('DUPLICATE_DOCUMENT_NUMBERS', {
    outcome: 'FLAG',
    direction: -1,
    key: 'duplicate-numbers',
    period: null,
    title: 'Invoice numbers are used more than once',
    detail: `${reused.length} invoice number${reused.length === 1 ? ' is' : 's are'} used on more than one invoice (for example ${examples.join(', ')}). Ask the seller why.`,
    figures: { reused: String(reused.length) },
    thresholds,
    evidenceIds: reused.flatMap(([, rows]) => rows.map((r) => r.evidenceId)).slice(0, 25),
  });
}

/** Every slice-1 ledger check, in order. */
export function ledgerForensics(input: {
  readonly company: LedgerCompany;
  readonly transactions: readonly LedgerTransaction[];
  readonly target: { readonly names: readonly string[]; readonly taxIdLast4: string | null };
  readonly pulledAt: Date;
  readonly auditLogAvailable: boolean;
  /** How the ledger names itself in a result's words; QuickBooks when not given. */
  readonly provider?: LedgerProviderWords;
}): ForensicResult[] {
  const provider = input.provider ?? QUICKBOOKS_WORDS;
  return [
    companyAgeCheck(input.company, input.transactions, input.pulledAt, provider),
    ...postingLagChecks(input.transactions, provider),
    editActivityCheck(input.auditLogAvailable),
    identityCheck(input.company, input.target, provider),
    benfordCheck(input.transactions),
    roundAmountsCheck(input.transactions),
    smoothSeriesCheck(input.transactions),
    duplicateNumbersCheck(input.transactions),
  ];
}
