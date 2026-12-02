/**
 * Forensics over a pulled ledger (T-200, ADR 0078 §3): is the system itself genuine? Every check is
 * deterministic, decimal-only for money, and states its conventions and thresholds with its result.
 * A result is never a conclusion: a FLAG becomes a draft finding a person decides.
 */

export const FORENSICS_VERSION = 'forensics-1';
/** The CRM deal-edit check (T-200l): versioned on its own, so `forensics-1`'s results never change with it. */
export const DEAL_EDITS_VERSION = 'deal-edits-1';

/** The company record as the provider states it. A field the provider does not expose is null. */
export interface LedgerCompany {
  readonly companyName: string | null;
  readonly legalName: string | null;
  /** When the company file was created (QuickBooks `CompanyInfo.CompanyStartDate`), YYYY-MM-DD. */
  readonly createdOn: string | null;
  /** Last four characters of the provider's tax or employer id, never the whole id. */
  readonly taxIdLast4: string | null;
  readonly evidenceId: string;
}

/**
 * How a ledger names itself in a result's words (T-200j): the system ("Xero") and its company file
 * ("Xero organisation"). Words only: no figure, threshold or outcome depends on them.
 */
export interface LedgerProviderWords {
  readonly system: string;
  readonly company: string;
}

export interface LedgerTransaction {
  readonly evidenceId: string;
  readonly kind: 'INVOICE' | 'PAYMENT' | 'DEPOSIT';
  /** The provider's record id, used only to tell records apart. */
  readonly recordId: string;
  readonly docNumber: string | null;
  /** Opaque per-pact key of the customer, never its name. */
  readonly customerKey: string | null;
  /** The transaction's own date, YYYY-MM-DD. */
  readonly txnDate: string;
  /** When the record was created in the provider (QuickBooks `MetaData.CreateTime`), ISO 8601, or null. */
  readonly createdAt: string | null;
  /** Decimal string in the ledger's currency. */
  readonly amount: string;
  readonly voided: boolean;
}

export type ForensicCheck =
  | 'COMPANY_AGE'
  | 'POSTING_LAG'
  | 'EDIT_ACTIVITY'
  | 'IDENTITY'
  | 'BENFORD'
  | 'ROUND_AMOUNTS'
  | 'SMOOTH_SERIES'
  | 'DUPLICATE_DOCUMENT_NUMBERS'
  | 'TRIANGULATION'
  // Multifamily, over a property-management pull (T-201).
  | 'PROPERTY_ADDED_LATE'
  | 'LEASE_BACKDATING'
  | 'OCCUPIED_NO_PAYMENTS'
  | 'RENT_BUMP_CLUSTER'
  | 'CONCESSION_MISMATCH'
  | 'RENT_ROLL_VS_T12'
  | 'OCCUPANCY_VS_HISTORY';

export type ForensicOutcome = 'PASS' | 'FLAG' | 'NOT_AVAILABLE';

/** A clause of a data-room document a result rests on (T-201d); a draft cites it only once it is verified on its page. */
export interface ForensicQuote {
  readonly documentId: string;
  readonly pageNumber: number;
  readonly quote: string;
}

export interface ForensicResult {
  readonly check: ForensicCheck;
  readonly version: typeof FORENSICS_VERSION | typeof DEAL_EDITS_VERSION;
  readonly outcome: ForensicOutcome;
  /** The valuation direction a FLAG proposes: −1 a drag a person prices, 0 a question for the seller. */
  readonly direction: -1 | 0;
  /** Stable key within the check, so a re-run drafts nothing new. */
  readonly key: string;
  readonly period: string | null;
  readonly title: string;
  readonly detail: string;
  /** Figures as strings; money as decimal strings. */
  readonly figures: Readonly<Record<string, string>>;
  readonly thresholds: Readonly<Record<string, string>>;
  readonly evidenceIds: readonly string[];
  /** Document clauses the result rests on, where it read the data room; never stored with the result. */
  readonly quotes?: readonly ForensicQuote[];
}
