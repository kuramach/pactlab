import { createHash } from 'node:crypto';
import type { EvidencePull, EvidenceSource, NormalizedEvidence, ProviderResponse, SourceIssue } from '@pactlab/domain';

/**
 * Property-management systems as verified sources (T-201, ADR 0078 addendum). A multifamily seller's
 * system of record holds the rent roll, the leases, the tenant ledgers and the property's books; the
 * pull lands them in the pact at level 4, mapped onto the multifamily import targets' own shapes
 * (`multifamily.unit`, `multifamily.t12_month`, `multifamily.delinquency`) so the multifamily calculator
 * reads them unchanged, plus the lease, ledger, deposit and property records the forensics need.
 *
 * Tenant data is people data (rule 7): a record keeps the tenant's display name (released only by the
 * seller after the LOI) and an opaque reference, and nothing else. Contact details and payment details
 * the provider returns are dropped at normalization and never stored.
 */

export const PM_PROPERTY_EVIDENCE = 'pm.property';
export const PM_LEASE_EVIDENCE = 'pm.lease';
export const PM_LEDGER_ENTRY_EVIDENCE = 'pm.ledger_entry';
export const PM_BANK_DEPOSIT_EVIDENCE = 'pm.bank_deposit';
/** The multifamily import targets' evidence types (T-059), reused, never a parallel model. */
export const PM_RENT_ROLL_EVIDENCE = 'multifamily.unit';
export const PM_T12_EVIDENCE = 'multifamily.t12_month';
export const PM_DELINQUENCY_EVIDENCE = 'multifamily.delinquency';

/** The resources a property-management pull reads, in order. Nothing else is ever requested. */
export const PM_RESOURCES = ['properties', 'rent-roll', 'leases', 'ledger', 'deposits', 'gl-months', 'delinquency'] as const;
export type PmResource = (typeof PM_RESOURCES)[number];
export const PM_PAGE_SIZE = 500;

/**
 * Fields a provider may return that Pactlab never keeps (rule 7): contact and payment details. The
 * normalizer builds each canonical record from an allowlist, so these can never reach evidence; the
 * list exists so tests can prove it against the raw responses.
 */
export const PM_DROPPED_FIELDS = ['email', 'phone', 'mobile', 'address', 'date_of_birth', 'ssn', 'bank_account', 'routing_number', 'card_last4', 'payment_method'] as const;

export class PropertyManagementError extends Error {
  override readonly name = 'PropertyManagementError';
  constructor(
    readonly code: 'UNAUTHORIZED' | 'FORBIDDEN' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'MALFORMED' | 'NOT_ALLOWED',
    message: string,
  ) {
    super(message);
  }
}

export const pmSha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

export interface PmRawResponse {
  readonly endpoint: string;
  readonly httpStatus: number;
  readonly requestId: string | null;
  readonly body: string;
  readonly pulledAt: string;
}

/** One page of one resource, normalized by the provider's own mapper. */
export interface PmPage {
  readonly records: readonly NormalizedEvidence[];
  /** Rows on the page as the provider sent them (used to know when to stop paging). */
  readonly count: number;
  readonly skipped: number;
}

/**
 * Reads raw responses page by page. Each provider (the Buildium fixture now; a live adapter once its API
 * reference is verified, ADR 0078 addendum) implements it with its own normalizer; provenance is shared.
 */
export interface PropertyManagementTransport {
  readonly provider: string;
  readonly version: string;
  /** The provider account the seller granted (never a credential). */
  readonly accountRef: string;
  page(resource: PmResource, offset: number): Promise<PmRawResponse>;
  normalize(resource: PmResource, body: string, responseKey: string): PmPage;
}

/** The full pull: every page of every resource. Each record names the response it was read from. */
export async function pullPropertyManagement(transport: PropertyManagementTransport): Promise<EvidencePull & { responses: readonly ProviderResponse[] }> {
  const responses: ProviderResponse[] = [];
  const records: NormalizedEvidence[] = [];
  const issues: SourceIssue[] = [];
  for (const resource of PM_RESOURCES) {
    for (let offset = 0; ; offset += PM_PAGE_SIZE) {
      const raw = await transport.page(resource, offset);
      const key = `r${responses.length + 1}`;
      responses.push({
        key,
        provider: transport.provider,
        accountRef: transport.accountRef,
        endpoint: raw.endpoint,
        pulledAt: raw.pulledAt,
        requestId: raw.requestId,
        httpStatus: raw.httpStatus,
        bytes: Buffer.byteLength(raw.body, 'utf8'),
        sha256: pmSha256(raw.body),
        body: raw.body,
      });
      const page = transport.normalize(resource, raw.body, key);
      records.push(...page.records);
      if (page.skipped > 0) issues.push({ dataset: `${transport.provider}:${resource}`, row: null, code: 'MISSING_FIELD', detail: `${page.skipped} ${resource} record(s) without an id, date or amount were left out` });
      if (page.count < PM_PAGE_SIZE) break;
    }
  }
  return { records, issues, responses };
}

export function propertyManagementSource(transport: PropertyManagementTransport): EvidenceSource {
  return { provider: transport.provider, version: transport.version, pull: () => pullPropertyManagement(transport) };
}

// ---------------------------------------------------------------- shared readers

/** Amounts arrive as JSON numbers or strings; read back to decimal strings exactly as written. */
export function pmDecimal(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : typeof value === 'string' ? value.trim() : '';
  return /^-?\d+(\.\d+)?$/.test(text) ? text : null;
}
export const pmDay = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);
export const pmTime = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);
export const pmText = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : typeof value === 'number' ? String(value) : null);

/** A normalized record with its provider-record citation. */
export function pmRecord(provider: string, accountRef: string, evidenceType: string, resource: string, id: string, observedAt: string | null, canonical: Record<string, string | null>, responseKey: string): NormalizedEvidence {
  return {
    evidenceType,
    sourceSystem: provider,
    sourceRecordId: `${evidenceType}:${id}`,
    observedAt,
    canonical,
    locator: { kind: 'provider_record', system: provider, site: accountRef, resource, id },
    quote: JSON.stringify(canonical),
    responseKey,
  };
}
