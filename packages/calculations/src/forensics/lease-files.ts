import type Decimal from 'decimal.js';
import { D, parseDecimal } from '../metrics/decimal';
import { dateIn } from '../packs/fintech/payments';
import { sentences, type PackRulePage } from '../packs/rule-types';
import { FORENSICS_VERSION, type ForensicQuote, type ForensicResult } from './types';

/**
 * The signed multifamily lease files in the data room against the property-management system (T-201d,
 * ADR 0078 addendum). Deterministic, the T-165 way: a lease file is read only by fixed sentence patterns
 * (the premises, the term, the monthly rent, the rent concession), never by a model, and a sentence no
 * pattern matches is absent, never guessed. Each quote is the clause from its pattern to the end of the
 * sentence, so it carries no resident's name; the caller verifies it on its page before a draft cites it.
 * Files and the system meet only through the opaque per-pact unit keys, and a result counts leases, never
 * naming a tenant or a unit (rule 7).
 *
 * Both comparisons record under the check `CONCESSION_MISMATCH` (the name the forensic results already
 * allow): `lease-file-terms` for rent and dates, `concession-mismatch` for concessions.
 */

/** A document is a residential lease when its heading says so; an abstract, extract, summary or blank form never is. */
const HEADING = /\b(?:residential|apartment) lease(?: agreement)?\b/i;
const NOT_A_LEASE = /\b(?:abstracts?|extracts?|summary|template|form of|blank)\b/i;
const PREMISES = /\bpremises (?:are|is) (?:unit|apartment) ([A-Z0-9][A-Z0-9-]*)/i;
const TERM = /\bterm runs from\b/i;
const RENT = /\bmonthly rent is\b/i;
const CONCESSION = /\b(?:rent )?concession of\b/i;
const NO_CONCESSION = /\bno (?:rent )?concession\b/i;
const MONEY = /(?:\$|\b(?:USD|US\$)\s?)([0-9][0-9,]*(?:\.[0-9]{1,2})?)/;
const MAX_QUOTE = 400;
const MAX_QUOTES = 10;

const amount = (text: string): Decimal | null => {
  const match = MONEY.exec(text);
  return match ? parseDecimal((match[1] ?? '').replaceAll(',', '')) : null;
};
const clause = (sentence: string, pattern: RegExp) => sentence.slice(Math.max(0, sentence.search(pattern))).slice(0, MAX_QUOTE);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One signed lease file as its fixed sentences state it. */
export interface MfLeaseFile {
  readonly documentId: string;
  /** The unit the premises sentence names, as written; the caller turns it into the per-pact key. */
  readonly unit: string;
  readonly start: string | null;
  readonly end: string | null;
  readonly termQuote: ForensicQuote | null;
  readonly rent: Decimal | null;
  readonly rentQuote: ForensicQuote | null;
  /** A month's concession: 0 where the file says there is none, null where it says nothing. */
  readonly concession: Decimal | null;
  readonly concessionQuote: ForensicQuote | null;
}

function byDocument(pages: readonly PackRulePage[]): PackRulePage[][] {
  const grouped = new Map<string, PackRulePage[]>();
  for (const page of pages) grouped.set(page.documentId, [...(grouped.get(page.documentId) ?? []), page]);
  return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, own]) => [...own].sort((a, b) => a.pageNumber - b.pageNumber));
}

/** Every residential lease file among the pages, read sentence by sentence; a file naming no unit is not read. */
export function readLeaseFiles(pages: readonly PackRulePage[]): MfLeaseFile[] {
  const found: MfLeaseFile[] = [];
  for (const own of byDocument(pages)) {
    const first = own[0];
    const heading = sentences(first?.text ?? '')[0] ?? '';
    if (!first || !HEADING.test(heading) || NOT_A_LEASE.test(heading)) continue;
    const all = own.flatMap((page) => sentences(page.text).map((sentence) => ({ page, sentence })));
    const pick = (pattern: RegExp) => all.find((entry) => pattern.test(entry.sentence)) ?? null;
    const quoteOf = (entry: { page: PackRulePage; sentence: string }, pattern: RegExp): ForensicQuote => ({ documentId: entry.page.documentId, pageNumber: entry.page.pageNumber, quote: clause(entry.sentence, pattern) });
    const premises = pick(PREMISES);
    const unit = premises ? (PREMISES.exec(premises.sentence)?.[1] ?? '') : '';
    if (!unit) continue;
    const term = pick(TERM);
    const termText = term ? clause(term.sentence, TERM) : '';
    const toAt = termText.search(/\b(?:to|until|through)\b/i);
    const rent = pick(RENT);
    const granted = pick(CONCESSION);
    const none = granted ? null : pick(NO_CONCESSION);
    found.push({
      documentId: first.documentId,
      unit,
      start: term ? dateIn(termText) : null,
      end: term && toAt >= 0 ? dateIn(termText.slice(toAt)) : null,
      termQuote: term ? quoteOf(term, TERM) : null,
      rent: rent ? amount(clause(rent.sentence, RENT)) : null,
      rentQuote: rent ? quoteOf(rent, RENT) : null,
      concession: granted ? amount(clause(granted.sentence, CONCESSION)) : none ? new D(0) : null,
      concessionQuote: granted ? quoteOf(granted, CONCESSION) : none ? quoteOf(none, NO_CONCESSION) : null,
    });
  }
  return found;
}

/** A lease file with its unit replaced by the per-pact key (null where the system holds no such unit). */
export interface KeyedLeaseFile extends Omit<MfLeaseFile, 'unit'> {
  readonly unitKey: string | null;
}

/** A pulled lease's terms, keyed by the same per-pact unit key. */
export interface PmLeaseTerms {
  readonly evidenceId: string;
  readonly unitKey: string;
  readonly status: string | null;
  /** YYYY-MM-DD, as the system states them. */
  readonly start: string;
  readonly end: string | null;
  readonly rent: string;
  /** When the system last changed the rent: a renewal's signed file starts that day. */
  readonly rentChangedOn: string | null;
  readonly concessionMonthly: string | null;
}

interface Pair {
  readonly file: KeyedLeaseFile;
  readonly lease: PmLeaseTerms;
}

/**
 * Each unit's latest signed file (by the start it states) with the unit's lease in the system (the active
 * one, else the latest), and the files no system lease answers.
 */
function pairs(files: readonly KeyedLeaseFile[], leases: readonly PmLeaseTerms[]): { matched: Pair[]; unmatched: number } {
  const leaseOf = new Map<string, PmLeaseTerms>();
  for (const lease of [...leases].sort((a, b) => Number((a.status ?? 'ACTIVE') === 'ACTIVE') - Number((b.status ?? 'ACTIVE') === 'ACTIVE') || a.start.localeCompare(b.start)))
    leaseOf.set(lease.unitKey, lease);
  const latest = new Map<string, KeyedLeaseFile>();
  let unmatched = 0;
  for (const file of files) {
    if (!file.unitKey || !leaseOf.has(file.unitKey)) {
      unmatched += 1;
      continue;
    }
    const held = latest.get(file.unitKey);
    if (!held || (file.start ?? '') > (held.start ?? '')) latest.set(file.unitKey, file);
  }
  return { matched: [...latest].sort(([a], [b]) => a.localeCompare(b)).map(([key, file]) => ({ file, lease: leaseOf.get(key) as PmLeaseTerms })), unmatched };
}

const money = (value: string | null | undefined): Decimal => parseDecimal(value ?? '') ?? new D(0);

const notAvailable = (key: string, title: string, detail: string): ForensicResult => ({
  check: 'CONCESSION_MISMATCH',
  version: FORENSICS_VERSION,
  outcome: 'NOT_AVAILABLE',
  direction: 0,
  key,
  period: null,
  title,
  detail,
  figures: {},
  thresholds: {},
  evidenceIds: [],
});

/**
 * The system's lease terms against the signed files: the monthly rent to the cent, the end date, and the
 * start (the system's start, or the day it last changed the rent, where a renewal's file starts). Any
 * difference is a −1 draft citing the file's clause.
 */
export function leaseFileTermsCheck(files: readonly KeyedLeaseFile[], leases: readonly PmLeaseTerms[]): ForensicResult {
  const { matched, unmatched } = pairs(files, leases);
  if (matched.length === 0)
    return notAvailable('lease-file-terms', 'No signed lease files to compare with the system', files.length ? `${plural(files.length, 'signed lease file')} read; none is for a unit on a lease the system holds.` : 'No residential lease file in the data room was read; upload the signed leases to compare rent and dates with the system.');
  const rentOff = matched.filter(({ file, lease }) => file.rent !== null && !file.rent.equals(money(lease.rent)));
  const datesOff = matched.filter(({ file, lease }) => (file.end !== null && lease.end !== null && file.end !== lease.end) || (file.start !== null && file.start !== lease.start && file.start !== lease.rentChangedOn));
  const read = matched.filter(({ file }) => file.rent !== null || file.start !== null || file.end !== null).length;
  const figures = { files: String(matched.length), unmatchedFiles: String(unmatched), rentDiffers: String(rentOff.length), datesDiffer: String(datesOff.length) };
  if (rentOff.length === 0 && datesOff.length === 0)
    return { check: 'CONCESSION_MISMATCH', version: FORENSICS_VERSION, outcome: 'PASS', direction: 0, key: 'lease-file-terms', period: null, title: `Rent and dates in the system agree with ${plural(read, 'signed lease file')}`, detail: `${plural(matched.length, 'signed lease file')} compared with the system's leases; every stated rent and date agrees.${unmatched ? ` ${plural(unmatched, 'file')} named a unit the system holds no lease for.` : ''}`, figures, thresholds: {}, evidenceIds: [] };
  const higher = rentOff.reduce((sum, { file, lease }) => sum.plus(money(lease.rent).minus(file.rent as Decimal)), new D(0));
  const flagged = [...new Set([...rentOff, ...datesOff])];
  const quotes = [...rentOff.map(({ file }) => file.rentQuote), ...datesOff.map(({ file }) => file.termQuote)].filter((q): q is ForensicQuote => q !== null).slice(0, MAX_QUOTES);
  const parts = [rentOff.length ? `${plural(rentOff.length, 'lease')} in monthly rent (the system ${higher.gte(0) ? `${higher.toFixed(2)} a month higher` : `${higher.negated().toFixed(2)} a month lower`} in total)` : '', datesOff.length ? `${plural(datesOff.length, 'lease')} in dates` : ''].filter(Boolean);
  return {
    check: 'CONCESSION_MISMATCH',
    version: FORENSICS_VERSION,
    outcome: 'FLAG',
    direction: -1,
    key: 'lease-file-terms',
    period: null,
    title: `${plural(flagged.length, 'lease')} in the system differ from the signed lease files`,
    detail: `Of ${plural(matched.length, 'signed lease file')} compared with the system, ${parts.join(' and ')} differ. Ask the seller for the amendments or renewals behind the system's terms; until then the rent roll rests on terms no signed lease shows.`,
    figures: { ...figures, rentDifferenceMonthly: higher.toFixed(2) },
    thresholds: {},
    evidenceIds: flagged.map(({ lease }) => lease.evidenceId).slice(0, 25),
    quotes,
  };
}

/**
 * Concessions in the signed files against the system: a file granting more a month than the system
 * records (a concession missing from the system, or recorded short) overstates the rent the roll will
 * collect, a −1 draft citing the file's clause. A file that says nothing about concessions is not compared.
 */
export function concessionMismatchCheck(files: readonly KeyedLeaseFile[], leases: readonly PmLeaseTerms[]): ForensicResult {
  const { matched } = pairs(files, leases);
  const stated = matched.filter(({ file }) => file.concession !== null);
  if (stated.length === 0)
    return notAvailable('concession-mismatch', 'No signed lease file states its concessions', files.length ? 'The signed lease files read state no rent concession either way, so the system’s concessions cannot be compared.' : 'No residential lease file in the data room was read; upload the signed leases to compare concessions with the system.');
  const short = stated.filter(({ file, lease }) => (file.concession as Decimal).gt(money(lease.concessionMonthly)));
  const missing = short.filter(({ lease }) => money(lease.concessionMonthly).isZero());
  const figures = { files: String(stated.length), missing: String(missing.length), understated: String(short.length - missing.length) };
  if (short.length === 0)
    return { check: 'CONCESSION_MISMATCH', version: FORENSICS_VERSION, outcome: 'PASS', direction: 0, key: 'concession-mismatch', period: null, title: `Concessions in the system agree with ${plural(stated.length, 'signed lease file')}`, detail: `${plural(stated.length, 'signed lease file')} state their concessions; the system records each at least as large.`, figures, thresholds: {}, evidenceIds: [] };
  const gap = short.reduce((sum, { file, lease }) => sum.plus((file.concession as Decimal).minus(money(lease.concessionMonthly))), new D(0));
  return {
    check: 'CONCESSION_MISMATCH',
    version: FORENSICS_VERSION,
    outcome: 'FLAG',
    direction: -1,
    key: 'concession-mismatch',
    period: null,
    title: missing.length === short.length ? `${plural(short.length, 'concession')} in the signed leases missing from the system` : `${plural(short.length, 'lease')} with concessions the system records short`,
    detail: `${plural(short.length, 'signed lease file')} grant ${gap.toFixed(2)} a month more in rent concessions than the system records${missing.length ? ` (${missing.length} recorded in the system as none)` : ''}. The rent roll overstates what these leases will collect: ask the seller for every concession granted and price the difference.`,
    figures: { ...figures, monthlyDifference: gap.toFixed(2) },
    thresholds: {},
    evidenceIds: short.map(({ lease }) => lease.evidenceId).slice(0, 25),
    quotes: short.map(({ file }) => file.concessionQuote).filter((q): q is ForensicQuote => q !== null).slice(0, MAX_QUOTES),
  };
}
