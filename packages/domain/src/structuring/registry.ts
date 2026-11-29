/**
 * Seller pre-sale structuring readiness (T-122, ADR 0075): the seller's own checklist for
 * structures their advisors run before a sale, held as pact records. Pactlab gives no tax or
 * legal advice: it recommends no strategy, computes no tax figure, drafts no trust document and
 * never states that a structure is valid. Seller-private: the buyer side never sees any of it.
 * Registries are `satisfies Record<…>` maps, so a new value fails the build until it has its
 * words; the database CHECK lists mirror them.
 */

/** Shown on every structuring surface (the page, every view the API returns). */
export const STRUCTURING_NOTICE =
  "Pactlab does not provide tax or legal advice. Structuring decisions belong to the seller's CPA and estate attorney.";

export const STRUCTURING_VERSION = 'structuring-1';

/** The strategy tracks. The primary track is the IDGT pre-sale sale; the rest are lighter checklists. */
export const STRUCTURING_TRACKS = ['IDGT_SALE', 'CHARITABLE_REMAINDER_TRUST', 'INSTALLMENT_SALE_453', 'QSBS_1202', 'STATE_TAX_TRUST'] as const;
export type StructuringTrack = (typeof STRUCTURING_TRACKS)[number];

/** Who a step belongs to, and who may confirm it: the seller, or one of their two advisor seats. */
export const STRUCTURING_CAPACITIES = ['SELLER', 'CPA', 'ESTATE_ATTORNEY'] as const;
export type StructuringCapacity = (typeof STRUCTURING_CAPACITIES)[number];
export const ADVISOR_CAPACITIES = ['CPA', 'ESTATE_ATTORNEY'] as const;
export type AdvisorCapacity = (typeof ADVISOR_CAPACITIES)[number];

/** What a step's record says, beyond "done". Each kind is recorded as given; nothing is computed from it. */
export const STEP_RECORD_KINDS = ['NONE', 'NOTE_TERMS', 'TRANSFER', 'PAYMENTS', 'REPAYMENT'] as const;
export type StepRecordKind = (typeof STEP_RECORD_KINDS)[number];

export interface StructuringStepDefinition {
  readonly key: string;
  /** Who does the work. */
  readonly owner: StructuringCapacity;
  /** The advisor seat that confirms it once done; null when the seller's own record is enough. */
  readonly confirmer: AdvisorCapacity | null;
  /** The step holds documents (the trust agreement, Form 709, the appraisal…). */
  readonly evidence: boolean;
  readonly record: StepRecordKind;
  /** Practitioners finish this before any LOI: flagged when it is done after one was issued. */
  readonly beforeLoi?: boolean;
}

export interface StructuringTrackDefinition {
  readonly key: StructuringTrack;
  readonly primary: boolean;
  readonly steps: readonly StructuringStepDefinition[];
}

const step = (key: string, owner: StructuringCapacity, confirmer: AdvisorCapacity | null, evidence: boolean, record: StepRecordKind = 'NONE', beforeLoi = false): StructuringStepDefinition =>
  beforeLoi ? { key, owner, confirmer, evidence, record, beforeLoi } : { key, owner, confirmer, evidence, record };

export const STRUCTURING_TRACK_DEFINITIONS = {
  IDGT_SALE: {
    key: 'IDGT_SALE',
    primary: true,
    steps: [
      step('TRUST_DRAFTED', 'ESTATE_ATTORNEY', 'ESTATE_ATTORNEY', true, 'NONE', true),
      step('EIN_AND_ACCOUNTS', 'SELLER', 'CPA', true, 'NONE', true),
      step('SEED_GIFT_709', 'CPA', 'CPA', true, 'NONE', true),
      step('QUALIFIED_APPRAISAL', 'CPA', 'CPA', true, 'NONE', true),
      step('SALE_TO_TRUST_NOTE', 'ESTATE_ATTORNEY', 'ESTATE_ATTORNEY', true, 'NOTE_TERMS', true),
      step('ENTITY_CONSENTS', 'ESTATE_ATTORNEY', 'ESTATE_ATTORNEY', true, 'NONE', true),
      step('TRANSFER_COMPLETED', 'ESTATE_ATTORNEY', 'ESTATE_ATTORNEY', true, 'TRANSFER', true),
      step('NOTE_PAYMENTS', 'SELLER', 'CPA', true, 'PAYMENTS'),
      step('NOTE_REPAID_AT_CLOSE', 'SELLER', 'CPA', true, 'REPAYMENT'),
    ],
  },
  CHARITABLE_REMAINDER_TRUST: {
    key: 'CHARITABLE_REMAINDER_TRUST',
    primary: false,
    steps: [step('CRT_DRAFTED', 'ESTATE_ATTORNEY', 'ESTATE_ATTORNEY', true, 'NONE', true), step('CRT_APPRAISAL', 'CPA', 'CPA', true, 'NONE', true), step('CRT_CONTRIBUTION', 'ESTATE_ATTORNEY', 'ESTATE_ATTORNEY', true, 'NONE', true)],
  },
  INSTALLMENT_SALE_453: {
    key: 'INSTALLMENT_SALE_453',
    primary: false,
    steps: [step('INSTALLMENT_TERMS_REVIEWED', 'CPA', 'CPA', true), step('INSTALLMENT_SECURITY_REVIEWED', 'ESTATE_ATTORNEY', 'ESTATE_ATTORNEY', true)],
  },
  QSBS_1202: {
    key: 'QSBS_1202',
    primary: false,
    steps: [step('QSBS_ELIGIBILITY_REVIEWED', 'CPA', 'CPA', true), step('QSBS_ISSUANCE_RECORDS', 'SELLER', 'CPA', true), step('QSBS_STACKING_REVIEWED', 'CPA', 'CPA', false)],
  },
  STATE_TAX_TRUST: {
    key: 'STATE_TAX_TRUST',
    primary: false,
    steps: [step('STATE_RESIDENCY_REVIEWED', 'CPA', 'CPA', false), step('STATE_TRUST_REVIEWED', 'ESTATE_ATTORNEY', 'ESTATE_ATTORNEY', true, 'NONE', true)],
  },
} as const satisfies Record<StructuringTrack, StructuringTrackDefinition>;

export function trackDefinition(track: StructuringTrack): StructuringTrackDefinition {
  return STRUCTURING_TRACK_DEFINITIONS[track];
}

export function stepDefinition(track: StructuringTrack, key: string): StructuringStepDefinition | null {
  return trackDefinition(track).steps.find((entry) => entry.key === key) ?? null;
}

/** Every step key across the tracks (the database CHECK mirrors it). */
export const STRUCTURING_STEP_KEYS: readonly string[] = STRUCTURING_TRACKS.flatMap((track) => STRUCTURING_TRACK_DEFINITIONS[track].steps.map((entry) => entry.key));

/**
 * The structuring window, from the pact's own timeline: OPEN before any letter of intent was
 * issued, AT RISK once one was, CLOSED once a binding agreement exists. A planning prompt for
 * the seller's advisors, never a legal deadline or a safe harbour.
 */
export const STRUCTURING_WINDOWS = ['OPEN', 'AT_RISK', 'CLOSED'] as const;
export type StructuringWindow = (typeof STRUCTURING_WINDOWS)[number];
export const STRUCTURING_WINDOW_CAUSES = ['PACT_TIMELINE', 'LOI_ISSUED', 'BINDING_AGREEMENT'] as const;
export type StructuringWindowCause = (typeof STRUCTURING_WINDOW_CAUSES)[number];

export interface WindowTimeline {
  /** When the first letter of intent was sent to the seller, if one ever was. */
  readonly loiIssuedAt: string | null;
  /** When the definitive agreement became binding (both sides signed, or the pact is signed or closed). */
  readonly bindingAgreementAt: string | null;
}

export interface WindowState {
  readonly window: StructuringWindow;
  readonly cause: StructuringWindowCause;
  /** When the pact's timeline put it there; null while open. */
  readonly since: string | null;
}

export function structuringWindow(timeline: WindowTimeline): WindowState {
  if (timeline.bindingAgreementAt) return { window: 'CLOSED', cause: 'BINDING_AGREEMENT', since: timeline.bindingAgreementAt };
  if (timeline.loiIssuedAt) return { window: 'AT_RISK', cause: 'LOI_ISSUED', since: timeline.loiIssuedAt };
  return { window: 'OPEN', cause: 'PACT_TIMELINE', since: null };
}

/** The append-only records of a step. The latest DONE or REOPENED decides whether it is done. */
export const STEP_ENTRY_KINDS = ['DONE', 'REOPENED', 'CONFIRMED', 'NOTE', 'PAYMENT'] as const;
export type StepEntryKind = (typeof STEP_ENTRY_KINDS)[number];

export interface StepEntry {
  readonly id: string;
  readonly kind: StepEntryKind;
  readonly capacity: StructuringCapacity;
  readonly recordedAt: string;
}

export interface StepState {
  readonly done: boolean;
  readonly doneAt: string | null;
  /** Confirmed by the step's advisor seat after it was last marked done (or no confirmation needed). */
  readonly confirmed: boolean;
  /** The confirming entries since it was last marked done. */
  readonly confirmations: readonly string[];
  /** Done after a letter of intent was issued, on a step practitioners finish before one. */
  readonly lateForWindow: boolean;
}

const byTime = (a: StepEntry, b: StepEntry) => (a.recordedAt === b.recordedAt ? a.id.localeCompare(b.id) : a.recordedAt.localeCompare(b.recordedAt));

export function stepState(definition: StructuringStepDefinition, entries: readonly StepEntry[], loiIssuedAt: string | null): StepState {
  const ordered = [...entries].sort(byTime);
  const marks = ordered.filter((entry) => entry.kind === 'DONE' || entry.kind === 'REOPENED');
  const last = marks.at(-1);
  const done = last?.kind === 'DONE';
  const doneAt = done ? (last as StepEntry).recordedAt : null;
  const confirmations = done
    ? ordered.filter((entry) => entry.kind === 'CONFIRMED' && entry.capacity === definition.confirmer && byTime(entry, last as StepEntry) > 0).map((entry) => entry.id)
    : [];
  return {
    done,
    doneAt,
    confirmed: done && (definition.confirmer === null || confirmations.length > 0),
    confirmations,
    lateForWindow: Boolean(done && definition.beforeLoi && loiIssuedAt && (doneAt as string) > loiIssuedAt),
  };
}

/** Who may record what on a step: anyone on the seller's side marks and attaches; only the step's advisor seat confirms. */
export function mayConfirm(definition: StructuringStepDefinition, capacity: StructuringCapacity): boolean {
  return definition.confirmer !== null && definition.confirmer === capacity;
}

/**
 * References the page lists for the seller's advisors, each labelled for what it is: the one settled
 * statement, authorities the advisors may review, and practitioner rules of thumb. Pactlab draws no
 * conclusion from any of them.
 */
export const STRUCTURING_REFERENCE_KINDS = ['SETTLED', 'AUTHORITY', 'PRACTITIONER'] as const;
export type StructuringReferenceKind = (typeof STRUCTURING_REFERENCE_KINDS)[number];
export const STRUCTURING_REFERENCES = [
  { key: 'BEFORE_BINDING', kind: 'SETTLED', citation: null },
  { key: 'LEAD_TIME', kind: 'PRACTITIONER', citation: null },
  { key: 'SEED_GIFT', kind: 'PRACTITIONER', citation: null },
  { key: 'REV_RUL_85_13', kind: 'AUTHORITY', citation: 'Rev. Rul. 85-13' },
  { key: 'REV_RUL_2004_64', kind: 'AUTHORITY', citation: 'Rev. Rul. 2004-64' },
  { key: 'REV_RUL_2023_2', kind: 'AUTHORITY', citation: 'Rev. Rul. 2023-2' },
  { key: 'CCA_202352018', kind: 'AUTHORITY', citation: 'CCA 202352018' },
  { key: 'REG_25_2512_1', kind: 'AUTHORITY', citation: 'Treas. Reg. § 25.2512-1' },
  { key: 'FERGUSON', kind: 'AUTHORITY', citation: 'Ferguson v. Commissioner (9th Cir. 1999)' },
  { key: 'HOENSHEID', kind: 'AUTHORITY', citation: 'Estate of Hoensheid, T.C. Memo. 2023-34' },
  { key: 'SECTION_2036', kind: 'AUTHORITY', citation: 'I.R.C. § 2036' },
  { key: 'SECTION_1361', kind: 'AUTHORITY', citation: 'I.R.C. § 1361(c)(2)' },
  { key: 'SECTION_1202', kind: 'AUTHORITY', citation: 'I.R.C. § 1202' },
] as const satisfies readonly { key: string; kind: StructuringReferenceKind; citation: string | null }[];
export type StructuringReferenceKey = (typeof STRUCTURING_REFERENCES)[number]['key'];
