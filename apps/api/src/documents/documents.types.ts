import type { DataClassification, ResolvedCitation } from '@pactlab/ai';
import type { CategorySource, IntakeState } from '@pactlab/domain';

export const DOCUMENT_STATUSES = ['AVAILABLE', 'PURGED', 'SCANNING', 'REJECTED_MALWARE', 'SCAN_FAILED'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const RETENTION_CLASSES = ['DEAL_TERM', 'SHORT_90D', 'LEGAL_HOLD'] as const;
export type RetentionClass = (typeof RETENTION_CLASSES)[number];

export const DOCX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const PPTX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
/** PowerPoint and images (T-121) are read with the vision step: slides and pictures become cited page text. */
export const ACCEPTED_CONTENT_TYPES = ['text/plain', 'text/markdown', 'text/csv', 'application/pdf', DOCX_CONTENT_TYPE, XLSX_CONTENT_TYPE, PPTX_CONTENT_TYPE, 'image/png', 'image/jpeg'] as const;
export type AcceptedContentType = (typeof ACCEPTED_CONTENT_TYPES)[number];

/** A document's visibility: documents are never seller-restricted (that class is verified-source evidence, T-200). */
export type DocumentVisibility = 'BUYER_ONLY' | 'SHARED';

/**
 * Narrows a stored visibility to a document's. The database enum is shared with evidence, which may be
 * SELLER_RESTRICTED (ADR 0078); a document row holding it would be a bug, so it is refused rather than shown.
 */
export function documentVisibility(stored: string): DocumentVisibility {
  if (stored === 'BUYER_ONLY' || stored === 'SHARED') return stored;
  throw new Error(`A document cannot have visibility ${stored}`);
}

/** Spec `documents`: metadata, object key, checksum, page count and retention class. */
export interface DocumentRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly dealId: string;
  readonly fileName: string;
  readonly contentType: AcceptedContentType;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly objectKey: string;
  readonly pageCount: number;
  readonly dataClass: DataClassification;
  /** Per-document AI exclusion (spec §11 privacy and governance). */
  readonly aiExcluded: boolean;
  readonly retentionClass: RetentionClass;
  readonly retainUntil: string | null;
  readonly visibility: DocumentVisibility;
  readonly malwareScanner: string;
  /**
   * AVAILABLE is the only readable state. T-103: SCANNING waits in quarantine for the malware scanner;
   * REJECTED_MALWARE and SCAN_FAILED were never stored.
   */
  readonly status: DocumentStatus;
  /** T-103: when the quarantine scan was asked for, and the scanner's result once settled. Absent: never quarantined. */
  readonly scanRequestedAt?: string | null;
  readonly scanResult?: string | null;
  readonly uploadedBy: string;
  readonly createdAt: string;
  readonly purgedAt: string | null;
  /** Intake (T-098, ADR 0016). */
  readonly intake: DocumentIntake;
  /** The data room or drive it was read from; null for uploads. */
  readonly source: DocumentSourceLink | null;
  /** The category before a person re-filed it (results built under it are listed to recheck). */
  readonly recategorizedFrom: string | null;
  readonly recategorizedAt: string | null;
  /** T-121: reading pages from their images, and what could not be read (page numbers and reasons only). */
  readonly vision: DocumentVisionState;
}

export type VisionStatus = 'NONE' | 'PENDING' | 'READING' | 'DONE' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
export interface DocumentVisionState {
  readonly status: VisionStatus;
  readonly pagesTotal: number;
  readonly pagesDone: number;
  readonly startedAt: string | null;
  readonly failures: readonly { page: number; reason: string }[];
}
export const NO_VISION: DocumentVisionState = { status: 'NONE', pagesTotal: 0, pagesDone: 0, startedAt: null, failures: [] };

export interface DocumentSourceLink {
  readonly sourceId: string;
  readonly externalId: string;
  readonly version: string | null;
  /** CURRENT, or REPLACED by a newer version, or REMOVED at the source. Never deleted here. */
  readonly state: 'CURRENT' | 'REPLACED' | 'REMOVED';
}

/** What the file is, who decided, and what is still open. */
export interface DocumentIntake {
  readonly state: IntakeState;
  /** A document category or an import target; null until classified. */
  readonly category: string | null;
  readonly source: CategorySource | null;
  /** The AI's confidence in its category (0–1); null for a person's answer. */
  readonly confidence: number | null;
  readonly reason: string | null;
  /** The question waiting for a person, while NEEDS_YOU or NOT_READ. */
  readonly question: string | null;
  readonly entityName: string | null;
  readonly counterpartyName: string | null;
  /** Folder inside the zip or data room it came from. */
  readonly sourcePath: string | null;
  readonly classifiedRunId: string | null;
  readonly categorizedBy: string | null;
  readonly categorizedAt: string | null;
}

export const UNCLASSIFIED_INTAKE: DocumentIntake = {
  state: 'UNCLASSIFIED',
  category: null,
  source: null,
  confidence: null,
  reason: null,
  question: null,
  entityName: null,
  counterpartyName: null,
  sourcePath: null,
  classifiedRunId: null,
  categorizedBy: null,
  categorizedAt: null,
};

/**
 * Spec `document_pages`. The page id is the citation source id. After a
 * purge the text is gone but number and checksum remain for provenance.
 */
export interface DocumentPageRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly dealId: string;
  readonly documentId: string;
  readonly pageNumber: number;
  readonly text: string | null;
  readonly checksum: string;
  /** T-121: TEXT, VISION (read by AI from the page image) or TEXT_AND_VISION. */
  readonly textSource?: 'TEXT' | 'VISION' | 'TEXT_AND_VISION';
  /** T-121: waiting to be read from its image (REPLACE or APPEND); null once read. */
  readonly visionMode?: 'REPLACE' | 'APPEND' | null;
}

export const DOCUMENT_FINDING_STATUSES = ['DRAFT', 'ACCEPTED', 'REJECTED'] as const;
export type DocumentFindingStatus = (typeof DOCUMENT_FINDING_STATUSES)[number];

export interface NamedReviewer {
  readonly userId: string;
  readonly displayName: string;
}

/** A draft finding produced by document AI, decided only by a named human. */
export interface DocumentFinding {
  readonly id: string;
  readonly organizationId: string;
  readonly dealId: string;
  readonly documentId: string;
  readonly aiRunId: string;
  /** AI_CONTRACT_SCRUB: the consistency checks on an agreement (T-132). */
  readonly origin: 'AI_CONTRACT_EXTRACTION' | 'AI_CONTRACT_SCRUB';
  readonly kind: 'PARTY' | 'DATE' | 'CLAUSE' | 'CONSISTENCY';
  readonly subtype: string;
  readonly domain: 'LEGAL';
  readonly title: string;
  readonly summary: string;
  readonly severity: 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  readonly status: DocumentFindingStatus;
  readonly fingerprint: string;
  readonly citations: readonly ResolvedCitation[];
  readonly provenance: {
    readonly promptId: string;
    readonly promptVersion: string;
    readonly promptHash: string;
    readonly resolvedModelId: string;
  };
  readonly createdBy: string;
  readonly reviewer: NamedReviewer | null;
  readonly decidedAt: string | null;
  /** The reviewer's reason for the latest decision (the audit trail); null while undecided. */
  readonly decisionRationale?: string | null;
  readonly version: number;
  readonly createdAt: string;
}

/** Append-only (spec `finding_reviews`). */
export interface DocumentFindingReview {
  readonly id: string;
  readonly findingId: string;
  readonly decision: 'ACCEPT' | 'REJECT';
  readonly reviewer: NamedReviewer;
  readonly rationale: string;
  readonly decidedAt: string;
}
