import {
  ADVISOR_CAPACITIES,
  STEP_ENTRY_KINDS,
  STRUCTURING_STEP_KEYS,
  STRUCTURING_TRACKS,
  type AdvisorCapacity,
  type StepEntryKind,
  type StepRecordKind,
  type StructuringCapacity,
  type StructuringTrack,
  type StructuringWindow,
  type StructuringWindowCause,
} from '@pactlab/domain';
import { z } from 'zod';

/**
 * Seller pre-sale structuring readiness (T-122, ADR 0075): the seller's checklist for strategies their
 * CPA and estate attorney run, held as pact records. Seller-private throughout: the buyer side never
 * sees a track, a step, an attestation or the burn reserve. Pactlab gives no tax or legal advice and
 * computes nothing: figures are recorded as the advisors give them.
 */

const money = z.string().regex(/^\d{1,18}(\.\d{1,2})?$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const day = z.iso.date();
const rate = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/);
const name = z.string().trim().min(1).max(200);
const note = z.string().trim().max(2000).default('');

export const structuringParamsSchema = z.strictObject({ dealId: z.uuid() });
export const structuringTrackParamsSchema = z.strictObject({ dealId: z.uuid(), track: z.enum(STRUCTURING_TRACKS) });
export const structuringStepParamsSchema = z.strictObject({ dealId: z.uuid(), track: z.enum(STRUCTURING_TRACKS), step: z.string().refine((key) => STRUCTURING_STEP_KEYS.includes(key), 'Unknown step') });
export const structuringDocumentParamsSchema = z.strictObject({ dealId: z.uuid(), documentId: z.uuid() });
export const structuringAdvisorParamsSchema = z.strictObject({ dealId: z.uuid(), advisorId: z.uuid() });

/** What a step's record holds, by the kind of record the step keeps. Recorded as given; nothing is computed from it. */
export const noteTermsSchema = z.strictObject({ principal: money, currency, rate, afr: rate, schedule: z.string().trim().min(1).max(300), noteDate: day });
export const transferSchema = z.strictObject({ trustName: name, trusteeName: name });
export const paymentSchema = z.strictObject({ amount: money, currency, paidOn: day, reference: z.string().trim().max(120).default('') });
export type NoteTerms = z.infer<typeof noteTermsSchema>;
export type TransferDetails = z.infer<typeof transferSchema>;
export type PaymentDetails = z.infer<typeof paymentSchema>;

export const stepEntryBodySchema = z.strictObject({
  kind: z.enum(STEP_ENTRY_KINDS),
  note,
  details: z.record(z.string(), z.unknown()).nullable().default(null),
});
export type StepEntryBody = z.infer<typeof stepEntryBodySchema>;

export const structuringDocumentBodySchema = z.strictObject({
  fileName: z.string().trim().min(1).max(200),
  contentType: z.literal('application/pdf'),
  // 10 MB of bytes is at most ~14 MB of base64.
  contentBase64: z.string().min(1).max(14_000_000),
});
export type StructuringDocumentBody = z.infer<typeof structuringDocumentBodySchema>;

export const seatAdvisorBodySchema = z.strictObject({ userId: z.uuid(), capacity: z.enum(ADVISOR_CAPACITIES) });
export type SeatAdvisorBody = z.infer<typeof seatAdvisorBodySchema>;

export const burnReserveBodySchema = z.strictObject({ amount: money, currency, note });
export type BurnReserveBody = z.infer<typeof burnReserveBodySchema>;

export interface StructuringEntryView {
  id: string;
  kind: StepEntryKind;
  capacity: StructuringCapacity;
  by: string;
  at: string;
  note: string;
  details: Record<string, string> | null;
  documentId: string | null;
}

export interface StructuringStepView {
  key: string;
  owner: StructuringCapacity;
  confirmer: AdvisorCapacity | null;
  evidence: boolean;
  record: StepRecordKind;
  beforeLoi: boolean;
  done: boolean;
  doneAt: string | null;
  confirmed: boolean;
  lateForWindow: boolean;
  /** The latest "done" record's details, as recorded. */
  details: Record<string, string> | null;
  entries: StructuringEntryView[];
  documents: { id: string; fileName: string; byteSize: number; uploadedBy: string; uploadedAt: string }[];
  canConfirm: boolean;
}

export interface StructuringTrackView {
  key: StructuringTrack;
  primary: boolean;
  opened: { at: string; by: string } | null;
  steps: StructuringStepView[];
}

export interface StructuringView {
  /** Shown on every structuring surface. */
  notice: string;
  version: string;
  me: { capacity: StructuringCapacity };
  window: {
    window: StructuringWindow;
    cause: StructuringWindowCause;
    since: string | null;
    changes: { from: StructuringWindow | null; to: StructuringWindow; cause: StructuringWindowCause; effectiveAt: string | null; recordedAt: string }[];
  };
  tracks: StructuringTrackView[];
  advisors: { id: string; userId: string; name: string; capacity: AdvisorCapacity; designatedAt: string }[];
  /** The seller's party who could take an advisor seat. */
  candidates: { userId: string; name: string }[];
  burnReserve: { amount: string; currency: string; note: string; by: string; capacity: StructuringCapacity; at: string } | null;
  sellerOfRecord: { name: string; trusteeName: string; recordedAt: string } | null;
  pactCurrency: string;
  canEdit: boolean;
  canSeat: boolean;
}

export interface StructuringEventView {
  id: string;
  action: string;
  by: string;
  at: string;
  details: Record<string, string> | null;
}
