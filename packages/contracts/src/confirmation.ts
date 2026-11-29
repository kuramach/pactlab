import { WAIVER_REASON_MAX, WAIVER_REASON_MIN, type ChecklistItemKind, type ChecklistItemState, type FigureKind, type FigureStatus, type IntegritySignal } from '@pactlab/domain';
import { z } from 'zod';

/**
 * Buyer protection at close (T-197, ADR 0072): the evidence confirmation pass and the closing
 * checklist. Buyer-confidential throughout: the seller sees only joint closing items, on Closing.
 */

const itemKey = z.string().trim().min(3).max(300);
/** A buyer-side waiver: the buyer's informed choice, always with a reason. */
export const waiveItemBodySchema = z.strictObject({ itemKey, reason: z.string().trim().min(WAIVER_REASON_MIN).max(WAIVER_REASON_MAX) });
export type WaiveItemBody = z.infer<typeof waiveItemBodySchema>;
export const withdrawWaiverBodySchema = z.strictObject({ itemKey });
export type WithdrawWaiverBody = z.infer<typeof withdrawWaiverBodySchema>;

export interface ConfirmationSourceView {
  kind: 'DOCUMENT_PAGE' | 'IMPORT_ROWS' | 'EVIDENCE';
  label: string;
  documentId: string | null;
  pageNumber: number | null;
  evidenceItemIds: string[];
}

export interface ConfirmationFigureView {
  key: string;
  kind: FigureKind;
  label: string;
  value: string | null;
  currency: string | null;
  status: FigureStatus;
  reason: string;
  /** (a) a source document and anchor exist. */
  provenance: boolean;
  /** (b) the documents that should agree. */
  footing: 'AGREES' | 'DISAGREES' | 'NOT_CHECKED';
  footingNote: string | null;
  /** (c) a claim, and whether it is hand-sourced (never documentary evidence). */
  claim: { status: 'UNVERIFIED' | 'VERIFIED' | 'CONTRADICTED'; origin: string } | null;
  handSourced: boolean;
  /** The documents and pages compared. */
  sources: ConfirmationSourceView[];
  integrity: IntegritySignal[];
  findingId: string | null;
}

export interface IntegritySignalView {
  signal: IntegritySignal;
  documentId: string;
  documentName: string;
  /** The page involved, where one is. */
  pageNumber: number | null;
  detail: string;
  /** The other document, for a near-duplicate. */
  otherDocumentId: string | null;
  otherDocumentName: string | null;
}

export interface ClosingChecklistItemView {
  key: string;
  kind: ChecklistItemKind;
  title: string;
  confirms: string;
  reason: string;
  state: ChecklistItemState;
  evidence: ConfirmationSourceView[];
  waiver: { reason: string; byName: string; at: string } | null;
  /** Joint closing conditions are worked on Closing by both sides; they are never waived by one. */
  canWaive: boolean;
}

export interface ConfirmationView {
  engineVersion: string;
  /** The latest run, or null before the first. Once a run exists, the checklist governs the buyer's close. */
  run: { id: string; runAt: string; runByName: string | null; stale: boolean } | null;
  summary: { confirmed: number; inconsistent: number; unconfirmed: number; open: number; waived: number };
  figures: ConfirmationFigureView[];
  integrity: IntegritySignalView[];
  checklist: ClosingChecklistItemView[];
  canRun: boolean;
  canWaive: boolean;
}

/** What the investment committee sees by name (T-118): unconfirmed material items and every waiver. */
export interface ClosingFlagView {
  kind: 'UNCONFIRMED' | 'WAIVED';
  title: string;
  reason: string | null;
  byName: string | null;
  at: string | null;
}
