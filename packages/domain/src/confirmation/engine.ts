import { textSimilarity, NEAR_DUPLICATE_SIMILARITY } from '../rinse/files';
import {
  INTEGRITY_SIGNAL_EFFECT,
  type ChecklistItemKind,
  type ChecklistItemState,
  type FigureKind,
  type FigureStatus,
  type IntegritySignal,
  type WaiverAction,
} from './registry';

/** Where a figure comes from: a document page, imported rows, or an evidence record. */
export interface FigureSource {
  readonly kind: 'DOCUMENT_PAGE' | 'IMPORT_ROWS' | 'EVIDENCE';
  readonly label: string;
  readonly documentId: string | null;
  readonly pageNumber: number | null;
  readonly evidenceItemIds: readonly string[];
}

/** A material figure as the API gathers it, before it is judged. */
export interface FigureInput {
  readonly key: string;
  readonly kind: FigureKind;
  readonly label: string;
  readonly value: string | null;
  readonly currency: string | null;
  /** What the figure rests on; the documents compared for footing are among them. */
  readonly sources: readonly FigureSource[];
  /** Cross-document footing: the documents that should agree, compared. */
  readonly footing: 'AGREES' | 'DISAGREES' | 'NOT_CHECKED';
  readonly footingNote: string | null;
  /** When the figure is a claim: its status in the register and where it came from. */
  readonly claim: { readonly status: 'UNVERIFIED' | 'VERIFIED' | 'CONTRADICTED'; readonly origin: string } | null;
  /** Integrity signals on the documents it rests on. */
  readonly integrity: readonly IntegritySignal[];
  /** A finding that already carries the figure's inconsistency (a pack rule's, a QoE conflict's). */
  readonly findingId: string | null;
  /**
   * Independent confirmations that answer for this figure (T-200m): the counterparty answered the buyer
   * directly, bypassing the seller. AGREES within the tolerance, or DISAGREES beyond it. Absent on runs before.
   */
  readonly thirdParty?: readonly ThirdPartyAnswer[];
}

export interface ThirdPartyAnswer {
  readonly confirmationId: string;
  readonly counterparty: string;
  readonly outcome: 'AGREES' | 'DISAGREES';
  readonly evidenceItemId: string;
  /** The draft a disagreement raised, if any. */
  readonly findingId: string | null;
}

export interface ConfirmedFigure extends FigureInput {
  readonly status: FigureStatus;
  readonly provenance: boolean;
  readonly handSourced: boolean;
  readonly reason: string;
}

const hasProvenance = (sources: readonly FigureSource[]) => sources.some((source) => (source.kind === 'DOCUMENT_PAGE' ? source.documentId !== null && source.pageNumber !== null : source.evidenceItemIds.length > 0));

/**
 * Judge one figure (confirmation-1): (a) provenance — a source and an anchor exist; (b) footing — the
 * documents that should agree do, and the originals foot; (c) status — a claim, or a hand-sourced
 * entry, stays unconfirmed until documentary evidence verifies it. Deterministic; no model.
 */
export function confirmFigure(input: FigureInput): ConfirmedFigure {
  const provenance = hasProvenance(input.sources);
  const handSourced = input.claim?.origin === 'HAND_SOURCED';
  const judged = (status: FigureStatus, reason: string): ConfirmedFigure => ({ ...input, status, provenance, handSourced, reason });
  if (input.claim?.status === 'CONTRADICTED') return judged('INCONSISTENT', 'The evidence contradicts it: the documents compared do not agree.');
  if (input.footing === 'DISAGREES') return judged('INCONSISTENT', input.footingNote ?? 'The documents that should agree do not.');
  if (input.integrity.some((signal) => INTEGRITY_SIGNAL_EFFECT[signal] === 'INCONSISTENT')) return judged('INCONSISTENT', 'A document it rests on does not foot: its lines do not sum to its stated total.');
  const disagreed = input.thirdParty?.find((answer) => answer.outcome === 'DISAGREES');
  if (disagreed) return { ...judged('INCONSISTENT', `${disagreed.counterparty} answered the buyer directly with a different figure.`), findingId: input.findingId ?? disagreed.findingId };
  // An independent answer is documentary evidence from outside the seller: it confirms a claim or a hand-sourced entry too.
  const agreed = input.thirdParty?.find((answer) => answer.outcome === 'AGREES');
  if (agreed) return { ...judged('CONFIRMED', `Confirmed directly to the buyer by ${agreed.counterparty}.`), provenance: true };
  if (handSourced && (input.claim?.status !== 'VERIFIED' || !provenance)) return judged('UNCONFIRMED', 'Hand-sourced entry: a claim until documentary evidence replaces it.');
  if (input.claim && input.claim.status !== 'VERIFIED') return judged('UNCONFIRMED', 'A claim not yet checked against documentary evidence.');
  if (!provenance) return judged('UNCONFIRMED', 'No source document or page anchor behind it.');
  if (input.integrity.some((signal) => INTEGRITY_SIGNAL_EFFECT[signal] === 'UNCONFIRMED')) return judged('UNCONFIRMED', 'A document it rests on carries an integrity signal to review.');
  return judged('CONFIRMED', input.claim ? 'Verified against the evidence linked to it.' : input.footing === 'AGREES' ? 'Its sources agree.' : 'It traces to its source.');
}

// --- Integrity signals --------------------------------------------------------------------

/** Figures written in a text: amounts and counts of three digits or more, normalised (thousands separators dropped). */
export function statedFigures(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text.matchAll(/(?<![\w.])\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\w.,])\d{3,}(?:\.\d+)?/g)) {
    const value = match[0].replaceAll(',', '');
    if (/^(19|20)\d\d$/.test(value)) continue; // a year is a date, not a figure
    found.add(value.replace(/\.0+$/, ''));
  }
  return found;
}

export interface IntegrityDocument {
  readonly id: string;
  readonly name: string;
  readonly sha256: string;
  /** The text of its first pages, read; null when not read. */
  readonly text: string | null;
}

export interface DuplicateDiffers {
  readonly documentId: string;
  readonly otherDocumentId: string;
  readonly similarity: number;
  /** Figures one states that the other does not (up to five each way). */
  readonly onlyHere: readonly string[];
  readonly onlyThere: readonly string[];
}

/**
 * Near-duplicate (or same-named) documents whose figures differ: a re-saved copy with one number
 * changed is exactly what a buyer must see. Exact copies (same SHA-256) state the same figures.
 */
export function duplicatesWithDifferentFigures(documents: readonly IntegrityDocument[]): DuplicateDiffers[] {
  const out: DuplicateDiffers[] = [];
  const read = documents.filter((document): document is IntegrityDocument & { text: string } => Boolean(document.text && document.text.trim().length > 0));
  for (let i = 0; i < read.length; i += 1) {
    for (let j = i + 1; j < read.length; j += 1) {
      const a = read[i] as IntegrityDocument & { text: string };
      const b = read[j] as IntegrityDocument & { text: string };
      if (a.sha256 === b.sha256) continue;
      const similarity = textSimilarity(a.text, b.text);
      if (similarity < NEAR_DUPLICATE_SIMILARITY) continue;
      const left = statedFigures(a.text);
      const right = statedFigures(b.text);
      const onlyHere = [...left].filter((value) => !right.has(value));
      const onlyThere = [...right].filter((value) => !left.has(value));
      if (onlyHere.length === 0 && onlyThere.length === 0) continue;
      out.push({ documentId: a.id, otherDocumentId: b.id, similarity: Math.round(similarity * 1000) / 1000, onlyHere: onlyHere.slice(0, 5), onlyThere: onlyThere.slice(0, 5) });
    }
  }
  return out;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/**
 * The date a document claims for itself, read from its own words: "as of / as at / dated / for the
 * year (period, quarter, month) ended <date>". The latest such date on its first pages, ISO, or null.
 */
export function claimedDate(text: string): string | null {
  const dates: string[] = [];
  const lead = /\b(?:as of|as at|dated|(?:year|period|quarter|month)s? end(?:ed|ing))\s+/gi;
  for (const match of text.matchAll(lead)) {
    const rest = text.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 40);
    const dmy = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})/.exec(rest);
    const mdy = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(rest);
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(rest);
    let parts: [number, number, number] | null = null;
    if (iso) parts = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    else if (dmy && MONTHS.includes((dmy[2] ?? '').toLowerCase())) parts = [Number(dmy[3]), MONTHS.indexOf((dmy[2] ?? '').toLowerCase()) + 1, Number(dmy[1])];
    else if (mdy && MONTHS.includes((mdy[1] ?? '').toLowerCase())) parts = [Number(mdy[3]), MONTHS.indexOf((mdy[1] ?? '').toLowerCase()) + 1, Number(mdy[2])];
    if (!parts) continue;
    const [year, month, day] = parts;
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    dates.push(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return dates.sort().at(-1) ?? null;
}

/** More than this between a file's creation and its last modification is flagged. */
export const METADATA_EDIT_GAP_DAYS = 180;

export interface DocumentMetadata {
  readonly documentId: string;
  /** From the file's own metadata (a PDF's info dictionary), ISO; null when absent. */
  readonly createdAt: string | null;
  readonly modifiedAt: string | null;
  /** From the document's words (`claimedDate`). */
  readonly claimedDate: string | null;
}

/**
 * Creation and modification patterns inconsistent with the date a document states: a file created
 * before the period it reports had ended, or modified long after it was created. A signal to look at,
 * never proof of anything.
 */
export function metadataAnomalies(metadata: DocumentMetadata): string[] {
  const out: string[] = [];
  const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (metadata.createdAt && metadata.claimedDate && day(metadata.createdAt) < day(metadata.claimedDate)) {
    out.push(`The file was created on ${metadata.createdAt.slice(0, 10)}, before the ${metadata.claimedDate} it states.`);
  }
  if (metadata.createdAt && metadata.modifiedAt) {
    const gap = Math.floor((day(metadata.modifiedAt) - day(metadata.createdAt)) / 86_400_000);
    if (gap > METADATA_EDIT_GAP_DAYS) out.push(`The file was modified on ${metadata.modifiedAt.slice(0, 10)}, ${gap} days after it was created.`);
  }
  return out;
}

// --- The closing checklist -----------------------------------------------------------------

export interface ClosingChecklistInput {
  readonly key: string;
  readonly kind: ChecklistItemKind;
  readonly title: string;
  /** What must be confirmed, in words. */
  readonly confirms: string;
  readonly evidence: readonly FigureSource[];
  /** Whether its confirmation passed (joint items: whether both sides' flow has done it). */
  readonly passed: boolean;
  readonly reason: string;
}

export interface WaiverRecord {
  readonly itemKey: string;
  readonly action: WaiverAction;
  readonly reason: string | null;
  readonly by: string;
  readonly at: string;
}

export interface ClosingChecklistItem extends ClosingChecklistInput {
  readonly state: ChecklistItemState;
  readonly waiver: { readonly reason: string; readonly by: string; readonly at: string } | null;
}

/** The latest waiver row per item, when it is a waiver (a withdrawal reopens the item). */
export function liveWaivers(rows: readonly WaiverRecord[]): Map<string, WaiverRecord> {
  const latest = new Map<string, WaiverRecord>();
  for (const row of [...rows].sort((a, b) => a.at.localeCompare(b.at))) latest.set(row.itemKey, row);
  return new Map([...latest].filter(([, row]) => row.action === 'WAIVED'));
}

/**
 * An item completes only by a passed confirmation or an explicit buyer-side waiver (who, when, why);
 * a joint item completes by the two-sided close flow and is never waived by one side.
 */
export function buildClosingChecklist(items: readonly ClosingChecklistInput[], waivers: readonly WaiverRecord[]): ClosingChecklistItem[] {
  const live = liveWaivers(waivers);
  return items.map((item) => {
    const waiver = item.kind === 'JOINT' ? undefined : live.get(item.key);
    const state: ChecklistItemState = item.passed ? 'CONFIRMED' : waiver ? 'WAIVED' : 'OPEN';
    return { ...item, state, waiver: waiver && !item.passed ? { reason: waiver.reason ?? '', by: waiver.by, at: waiver.at } : null };
  });
}
