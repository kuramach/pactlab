/**
 * Buyer protection at close (T-197, ADR 0072): the evidence confirmation pass, its integrity
 * signals and the closing checklist. Registries are `satisfies Record<…>` maps, so a new value
 * fails the build until it has its words; the database CHECK lists mirror them.
 */

export const CONFIRMATION_ENGINE_VERSION = 'confirmation-1';

/** What a material figure is: a claim in the register, a figure the valuation reads, or a bridge line. */
export const FIGURE_KINDS = ['CLAIM', 'VALUATION_BASIS', 'BRIDGE_LINE'] as const;
export type FigureKind = (typeof FIGURE_KINDS)[number];
export const FIGURE_KIND_LABELS = {
  CLAIM: 'Claim in the register',
  VALUATION_BASIS: 'Figure the valuation reads',
  BRIDGE_LINE: 'Purchase-price bridge line',
} as const satisfies Record<FigureKind, string>;

/** Per figure: confirmed by its evidence, inconsistent across the documents that should agree, or not yet confirmed. */
export const FIGURE_STATUSES = ['CONFIRMED', 'INCONSISTENT', 'UNCONFIRMED'] as const;
export type FigureStatus = (typeof FIGURE_STATUSES)[number];
export const FIGURE_STATUS_LABELS = { CONFIRMED: 'Confirmed', INCONSISTENT: 'Inconsistent', UNCONFIRMED: 'Unconfirmed' } as const satisfies Record<FigureStatus, string>;

/** Document-level integrity signals: what the buyer should look at, never a conclusion that a document is forged. */
export const INTEGRITY_SIGNALS = ['SOURCE_DISCREPANCY', 'CONVERSION_MISMATCH', 'DUPLICATE_DIFFERS', 'METADATA_ANOMALY'] as const;
export type IntegritySignal = (typeof INTEGRITY_SIGNALS)[number];
export const INTEGRITY_SIGNAL_LABELS = {
  SOURCE_DISCREPANCY: 'The original does not foot',
  CONVERSION_MISMATCH: 'Conversion mismatch (resolved before upload)',
  DUPLICATE_DIFFERS: 'Near-duplicate document with different figures',
  METADATA_ANOMALY: 'File dates inconsistent with the date it states',
} as const satisfies Record<IntegritySignal, string>;
/**
 * Whether a signal holds a figure resting on that document back from confirming on its own.
 * A source discrepancy is a failed footing (the figure is inconsistent); a resolved conversion
 * mismatch is history the buyer may read, settled before the set was ready.
 */
export const INTEGRITY_SIGNAL_EFFECT = {
  SOURCE_DISCREPANCY: 'INCONSISTENT',
  CONVERSION_MISMATCH: 'NONE',
  DUPLICATE_DIFFERS: 'UNCONFIRMED',
  METADATA_ANOMALY: 'UNCONFIRMED',
} as const satisfies Record<IntegritySignal, 'INCONSISTENT' | 'UNCONFIRMED' | 'NONE'>;

/** Closing checklist items: a material figure, an agreed term, a pack input, or a joint closing condition both sides see. */
export const CHECKLIST_ITEM_KINDS = ['FIGURE', 'TERM', 'INPUT', 'JOINT'] as const;
export type ChecklistItemKind = (typeof CHECKLIST_ITEM_KINDS)[number];

/** An item completes by a passed confirmation or an explicit buyer-side waiver; joint items by their own close flow. */
export const CHECKLIST_STATES = ['CONFIRMED', 'WAIVED', 'OPEN'] as const;
export type ChecklistItemState = (typeof CHECKLIST_STATES)[number];

/** A waiver is recorded, and may be withdrawn; the latest row per item counts. */
export const WAIVER_ACTIONS = ['WAIVED', 'WITHDRAWN'] as const;
export type WaiverAction = (typeof WAIVER_ACTIONS)[number];
export const WAIVER_REASON_MIN = 10;
export const WAIVER_REASON_MAX = 1000;

/** Term levers whose amount rests on figures the buyer confirms before close; the rest are structure. */
export const CONFIRMED_TERM_LEVERS = ['PURCHASE_PRICE', 'WORKING_CAPITAL_PEG'] as const;
