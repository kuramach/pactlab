import { DISCLOSURE_STAGES, type DisclosureStage } from '@pactlab/domain';
import { z } from 'zod';

/**
 * Verified source extraction (T-200, ADR 0078): the seller's party connects a system of record and
 * Pactlab pulls server to server; the buyer sees it through staged disclosure.
 */

export const verifiedSourceParamsSchema = z.strictObject({ dealId: z.uuid() });
export const verifiedSourceConnectionParamsSchema = z.strictObject({ dealId: z.uuid(), connectionId: z.uuid() });

/** Slice 1 connects the synthetic QuickBooks companies; the live consent flow is the next slice. */
export const connectQuickBooksBodySchema = z.strictObject({
  mode: z.enum(['FIXTURE', 'LIVE']).default('FIXTURE'),
  company: z.string().min(1).max(60),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type ConnectQuickBooksBody = z.infer<typeof connectQuickBooksBodySchema>;

export const recordNdaBodySchema = z.strictObject({ signedOn: z.iso.date() });
export type RecordNdaBody = z.infer<typeof recordNdaBodySchema>;

export const disclosureReleaseBodySchema = z.union([
  z.strictObject({ scope: z.literal('ALL'), withdraws: z.undefined().optional(), customerKeys: z.undefined().optional() }),
  z.strictObject({ scope: z.literal('RECORDS'), customerKeys: z.array(z.string().regex(/^[0-9a-f]{24}$/)).min(1).max(500), withdraws: z.undefined().optional() }),
  z.strictObject({ scope: z.literal('WITHDRAW'), withdraws: z.uuid(), customerKeys: z.undefined().optional() }),
]);
export type DisclosureReleaseBody = z.infer<typeof disclosureReleaseBodySchema>;

export interface VerifiedSourceView {
  readonly id: string;
  readonly provider: string;
  readonly displayName: string;
  readonly mode: 'FIXTURE' | 'LIVE';
  readonly connectedVia: 'RINSE' | 'PACT';
  /** The provider account (a QuickBooks realm id); never a credential. */
  readonly accountRef: string;
  readonly trustLevel: 4;
  readonly trustLabel: string;
  readonly status: 'ACTIVE' | 'REVOKED';
  readonly revokedLabel: string | null;
  readonly lastPull: { readonly status: string; readonly records: number; readonly completedAt: string | null } | null;
  /** The latest provider responses: where the data came from. */
  readonly provenance: readonly { readonly endpoint: string; readonly pulledAt: string; readonly requestId: string | null; readonly httpStatus: number; readonly bytes: number; readonly sha256: string; readonly bodyRetained: boolean }[];
}

export const disclosureStageSchema = z.enum(DISCLOSURE_STAGES);

export interface VerifiedSourceDisclosureView {
  readonly connectionId: string;
  readonly stage: DisclosureStage;
  readonly viewer: 'SELLER' | 'BUYER';
  readonly revoked: { readonly on: string; readonly label: string } | null;
  readonly trust: { readonly level: 4; readonly label: string; readonly triangulated: readonly string[] };
  /** Aggregates every stage shows. */
  readonly revenueByYear: readonly { readonly year: string; readonly amount: string }[];
  readonly concentration: { readonly customers: number; readonly largest: string; readonly top5: string; readonly top10: string };
  /** Empty at the teaser; pseudonymised after the NDA; named only where the seller released them after the LOI. */
  readonly customers: readonly { readonly key: string; readonly label: string; readonly name: string | null; readonly share: string; readonly revenue: string }[];
  readonly customersShown: number;
}

/**
 * Property-management systems (T-201, ADR 0078 addendum): the seller connects Buildium (the synthetic
 * accounts now; a read-only API key once the live adapter is verified) and Pactlab pulls server to server.
 */
export const connectPropertyManagementBodySchema = z.strictObject({
  mode: z.enum(['FIXTURE', 'LIVE']).default('FIXTURE'),
  account: z.string().min(1).max(60),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type ConnectPropertyManagementBody = z.infer<typeof connectPropertyManagementBodySchema>;

/** A unit as the buyer may see it at its stage: always pseudonymised; real numbers and tenant names only once released after the LOI. */
export interface PropertyDisclosureUnit {
  /** Opaque per-pact key; the seller releases by it. */
  readonly key: string;
  /** "Unit A-12": a stable pseudonym, never the unit number. */
  readonly label: string;
  /** "Tenant 47", or null for a vacant unit. */
  readonly tenantLabel: string | null;
  /** The unit number and tenant's display name: null unless released (or the viewer is the seller). Contact details are never kept. */
  readonly unit: string | null;
  readonly tenant: string | null;
  readonly status: 'occupied' | 'vacant';
  readonly type: string | null;
  readonly rent: string;
  readonly marketRent: string | null;
  readonly concession: string;
  readonly leaseStart: string | null;
  readonly leaseEnd: string | null;
}

export interface PropertyDisclosureView {
  readonly connectionId: string;
  readonly stage: DisclosureStage;
  readonly viewer: 'SELLER' | 'BUYER';
  readonly revoked: { readonly on: string; readonly label: string } | null;
  /** Level 4 as pulled; 5 once rent collected agrees with an independent books or bank source. */
  readonly trust: { readonly level: 4 | 5; readonly label: string; readonly triangulated: readonly string[] };
  /** Aggregates every stage shows. Money as decimal strings, monthly. */
  readonly summary: {
    readonly properties: number;
    readonly units: number;
    readonly occupied: number;
    readonly occupancy: string;
    readonly monthlyRent: string;
    readonly averageRent: string;
    readonly concessionsMonthly: string;
    readonly delinquentUnits: number;
    readonly delinquentBalance: string;
  };
  readonly units: readonly PropertyDisclosureUnit[];
  readonly unitsShown: number;
}
