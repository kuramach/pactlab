import { isCounterpartyRole, permissionsForDealRole, type DealRole } from '../roles';

/** Persisted, audited per connection. Downstream logic never branches on mode. */
export const CONNECTION_MODES = ['FIXTURE', 'LIVE'] as const;
export type ConnectionMode = (typeof CONNECTION_MODES)[number];

export const SYNC_RUN_STATUSES = ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED'] as const;
export type SyncRunStatus = (typeof SYNC_RUN_STATUSES)[number];

/**
 * Contributor boundary. BUYER_ONLY evidence is never visible to target
 * contributors; a deal lead may explicitly share an item. SELLER_RESTRICTED (T-200) is a verified-source
 * pull: only the seller's party reads it; the buyer side sees it through staged disclosure.
 */
export const EVIDENCE_VISIBILITIES = ['BUYER_ONLY', 'SHARED'] as const;
export type EvidenceVisibility = (typeof EVIDENCE_VISIBILITIES)[number];
/** Where a verified-source pull is stored (T-200): never offered as a visibility to choose or share. */
export const SELLER_RESTRICTED_VISIBILITY = 'SELLER_RESTRICTED';
export type StoredEvidenceVisibility = EvidenceVisibility | typeof SELLER_RESTRICTED_VISIBILITY;

export const EVIDENCE_EDGE_TYPES = ['SUPERSEDES', 'DERIVED_FROM'] as const;
export type EvidenceEdgeType = (typeof EVIDENCE_EDGE_TYPES)[number];

/** Exact position of a record inside its source, e.g. one row of one CSV file. */
export type SourceLocator =
  | {
      readonly kind: 'csv_row';
      readonly dataset: string;
      /** 1-based data row number, excluding the header row. */
      readonly row: number;
    }
  | {
      /** One exact commit of one repository; never file contents. */
      readonly kind: 'git_commit';
      readonly repository: string;
      readonly commitSha: string;
    }
  | {
      /** One record of a provider API, e.g. a Jira issue or sprint. */
      readonly kind: 'provider_record';
      readonly system: string;
      readonly site: string;
      readonly resource: string;
      readonly id: string;
    };

/** Human-readable position of a locator, for lineage and citation display. */
export function describeLocator(locator: SourceLocator): string {
  switch (locator.kind) {
    case 'csv_row':
      return `${locator.dataset} row ${locator.row}`;
    case 'git_commit':
      return `${locator.repository} @ ${locator.commitSha.slice(0, 12)}`;
    case 'provider_record':
      return `${locator.system} ${locator.site} ${locator.resource} ${locator.id}`;
  }
}

/**
 * A provider record after normalization. Every record carries its source
 * system and source record id, so every evidence item resolves to its origin.
 */
export interface NormalizedEvidence {
  readonly evidenceType: string;
  readonly sourceSystem: string;
  readonly sourceRecordId: string;
  readonly observedAt: string | null;
  readonly canonical: Readonly<Record<string, string | null>>;
  readonly locator: SourceLocator;
  /** Verbatim source text the citation quotes; hashed, never returned to clients. */
  readonly quote: string;
  /**
   * The provider response this record was read from (T-200): its `key` in the pull's `responses`.
   * Only a verified-source pull sets it; it never enters the content hash.
   */
  readonly responseKey?: string;
}

/**
 * One provider response a verified-source pull read (T-200, ADR 0078 §2): the record of where the
 * data came from. Never the token; the body is kept only as its SHA-256 here.
 */
export interface ProviderResponse {
  /** Unique within the pull; records name it through `responseKey`. */
  readonly key: string;
  readonly provider: string;
  /** The provider account or company id (e.g. a QuickBooks realm id). */
  readonly accountRef: string;
  /** Path and normalized query, without any token. */
  readonly endpoint: string;
  readonly pulledAt: string;
  /** The provider's own request id, where its response carries one. */
  readonly requestId: string | null;
  readonly httpStatus: number;
  readonly bytes: number;
  readonly sha256: string;
  /** The exact body, for encrypted retention; never logged, shown or sent to a model. */
  readonly body: string;
}

/** A source problem surfaced explicitly instead of silently dropped or filled. */
export interface SourceIssue {
  readonly dataset: string;
  readonly row: number | null;
  readonly code:
    | 'MISSING_RECORD_ID'
    | 'DUPLICATE_RECORD_ID'
    | 'MISSING_COLUMN'
    | 'MALFORMED_CSV'
    | 'INVALID_DATE'
    | 'INVALID_VALUE'
    | 'MISSING_FIELD'
    | 'PERMISSION_DENIED';
  readonly detail: string;
}

/**
 * A person seen in a source (commit author, Jira assignee or reporter).
 * Evidence carries only the pseudonymous `contributorKey`; the raw identity
 * and name go to the gated contributor directory, never into evidence.
 */
export interface ObservedPerson {
  readonly contributorKey: string;
  readonly system: 'github' | 'jira';
  readonly identity: string;
  readonly displayName: string | null;
  readonly status: 'CURRENT' | 'DEPARTED' | 'UNKNOWN';
}

export interface EvidencePull {
  readonly records: readonly NormalizedEvidence[];
  readonly issues: readonly SourceIssue[];
  /** People behind the records, for the gated contributor directory. */
  readonly people?: readonly ObservedPerson[];
  /** Verified-source pulls only: every provider response the records were read from. */
  readonly responses?: readonly ProviderResponse[];
}

/**
 * Port the sync engine pulls normalized records through. Fixture and live
 * adapters implement it identically; the engine never sees the mode.
 */
export interface EvidenceSource {
  readonly provider: string;
  readonly version: string;
  pull(): Promise<EvidencePull>;
}

/** Deal roles on the pact's own side of the contributor boundary (not a seller contributor or a bidder). */
export function isBuyerSideRole(role: DealRole): boolean {
  return !isCounterpartyRole(role);
}

export function canSeeEvidence(role: DealRole, visibility: StoredEvidenceVisibility): boolean {
  // A verified-source pull is the seller's party's to read; the buyer side sees it only through staged disclosure (ADR 0078).
  if (visibility === SELLER_RESTRICTED_VISIBILITY) return !isBuyerSideRole(role);
  return visibility === 'SHARED' || isBuyerSideRole(role);
}

/**
 * Who may open the evidence browser. Target contributors may, but RLS limits
 * them to SHARED items; every other role needs EVIDENCE_READ.
 */
export function canBrowseEvidence(role: DealRole): boolean {
  return isCounterpartyRole(role) || permissionsForDealRole(role).has('EVIDENCE_READ');
}
