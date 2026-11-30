import { DISCLOSURE_STAGES, type DisclosureStage } from '@pactlab/domain';
import { z } from 'zod';

/**
 * Verified source extraction (T-200, ADR 0078): the seller's party connects a system of record and
 * Pactlab pulls server to server; the buyer sees it through staged disclosure.
 */

export const verifiedSourceParamsSchema = z.strictObject({ dealId: z.uuid() });
export const verifiedSourceConnectionParamsSchema = z.strictObject({ dealId: z.uuid(), connectionId: z.uuid() });

/** The synthetic QuickBooks companies (fixture mode, local and dev); a live connection goes through consent below. */
export const connectQuickBooksBodySchema = z.strictObject({
  mode: z.enum(['FIXTURE', 'LIVE']).default('FIXTURE'),
  company: z.string().min(1).max(60),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type ConnectQuickBooksBody = z.infer<typeof connectQuickBooksBodySchema>;

/** Start the seller's consent at Intuit (T-200b): Pactlab returns Intuit's sign-in page with a signed state. */
export const startQuickBooksConsentBodySchema = z.strictObject({ via: z.enum(['RINSE', 'PACT']).default('PACT') });
export type StartQuickBooksConsentBody = z.infer<typeof startQuickBooksConsentBodySchema>;

export interface QuickBooksConsentStart {
  readonly authorizeUrl: string;
  /** When the signed state stops being accepted. */
  readonly expiresAt: string;
}

/** What Intuit appends to the registered callback, relayed by the web app server-side. */
export const quickBooksCallbackBodySchema = z.strictObject({
  code: z.string().min(1).max(2000),
  state: z.string().min(1).max(4000),
  realmId: z.string().regex(/^\d{1,30}$/),
});
export type QuickBooksCallbackBody = z.infer<typeof quickBooksCallbackBodySchema>;

export interface QuickBooksConsentResult {
  readonly dealId: string;
  readonly connectionId: string;
}

/**
 * The bank feed (T-200d): a synthetic bank (fixture), or the seller's own bank through Plaid Link. Link runs
 * in the seller's browser; its public token is exchanged server side and the access token kept only in the
 * credential store.
 */
export const connectBankBodySchema = z.strictObject({
  bank: z.string().min(1).max(60),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type ConnectBankBody = z.infer<typeof connectBankBodySchema>;

export const startBankLinkBodySchema = z.strictObject({ via: z.enum(['RINSE', 'PACT']).default('PACT') });
export type StartBankLinkBody = z.infer<typeof startBankLinkBodySchema>;

export interface BankLinkStart {
  /** Plaid's Link token for the seller's browser; short-lived, never stored. */
  readonly linkToken: string;
  readonly expiresAt: string | null;
}

export const completeBankLinkBodySchema = z.strictObject({
  publicToken: z.string().regex(/^public-[a-z]+-[0-9A-Za-z-]{8,200}$/),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type CompleteBankLinkBody = z.infer<typeof completeBankLinkBodySchema>;

/** One comparison of independent systems by quarter (ledger ↔ bank, Stripe ↔ bank). */
export interface TriangulationView {
  readonly key: string;
  readonly outcome: 'PASS' | 'FLAG' | 'NOT_AVAILABLE';
  readonly title: string;
  readonly detail: string;
  readonly period: string | null;
  readonly periods: readonly { readonly period: string; readonly left: string; readonly right: string; readonly delta: string; readonly within: boolean }[];
}

export interface TriangulationRun {
  readonly results: readonly TriangulationView[];
  readonly drafted: number;
  readonly existing: number;
}

/** An operator sets how many bank accounts one pact of an organization may connect (Plaid bills each a month). */
export const bankAccountCapBodySchema = z.strictObject({ cap: z.number().int().min(1).max(25) });
export type BankAccountCapBody = z.infer<typeof bankAccountCapBodySchema>;

export const recordNdaBodySchema = z.strictObject({ signedOn: z.iso.date() });
export type RecordNdaBody = z.infer<typeof recordNdaBodySchema>;

/** On a seller-led sale a release names the bid it is for; on a buyer-led pact it names none. */
export const disclosureReleaseBodySchema = z.union([
  z.strictObject({ scope: z.literal('ALL'), bidId: z.uuid().optional(), withdraws: z.undefined().optional(), customerKeys: z.undefined().optional() }),
  z.strictObject({ scope: z.literal('RECORDS'), bidId: z.uuid().optional(), customerKeys: z.array(z.string().regex(/^[0-9a-f]{24}$/)).min(1).max(500), withdraws: z.undefined().optional() }),
  z.strictObject({ scope: z.literal('WITHDRAW'), withdraws: z.uuid(), customerKeys: z.undefined().optional() }),
]);
export type DisclosureReleaseBody = z.infer<typeof disclosureReleaseBodySchema>;

export interface VerifiedSourceView {
  readonly id: string;
  readonly provider: string;
  /** A ledger (QuickBooks) or a bank feed (Plaid). */
  readonly kind: 'LEDGER' | 'BANK';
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

/** The seller previews one counterparty's view: a bid on a seller-led sale (`?bidId=`). */
export const disclosureQuerySchema = z.strictObject({ bidId: z.uuid().optional() });
export type DisclosureQuery = z.infer<typeof disclosureQuerySchema>;

export interface VerifiedSourcesList {
  readonly items: readonly VerifiedSourceView[];
  /** Whether this environment can take a live QuickBooks sign-in (client set and a credential store). */
  readonly liveConsent: boolean;
  /** Whether the caller may connect, pull, revoke and release (the seller's party). */
  readonly canManage: boolean;
  /** Whether this environment can take a live bank connection through Plaid Link. */
  readonly bankLink: boolean;
  /** Bank accounts this pact may connect, and how many are connected now (revoked ones excluded). */
  readonly bankAccountCap: number;
  readonly bankAccountsConnected: number;
  /** Whether the caller may run the bank comparisons (the buyer side). */
  readonly canTriangulate: boolean;
}

/** A counterparty and the stage it is at, for the seller. */
export interface DisclosureCounterparty {
  /** The bid on a seller-led sale; null for the pact's buyer. */
  readonly bidId: string | null;
  readonly label: string;
  readonly stage: DisclosureStage;
}

/** One release the seller made, for the release log. */
export interface DisclosureReleaseView {
  readonly id: string;
  readonly bidId: string | null;
  readonly scope: 'ALL' | 'RECORDS';
  readonly customers: number;
  readonly releasedAt: string;
  readonly withdrawnAt: string | null;
}

export interface VerifiedSourceDisclosureView {
  readonly connectionId: string;
  readonly stage: DisclosureStage;
  readonly viewer: 'SELLER' | 'BUYER' | 'BIDDER';
  /** Whose view this is: the pact's buyer (null) or one bid. */
  readonly bidId: string | null;
  /** For the seller: every counterparty and its stage. Empty for anyone else. */
  readonly counterparties: readonly DisclosureCounterparty[];
  /** For the seller: the release log. Empty for anyone else. */
  readonly releases: readonly DisclosureReleaseView[];
  readonly revoked: { readonly on: string; readonly label: string } | null;
  readonly kind: 'LEDGER' | 'BANK';
  /** Level 5 while the latest comparison with an independent system agrees; a later mismatch takes it away. */
  readonly trust: { readonly level: 4 | 5; readonly label: string; readonly triangulated: readonly string[] };
  /** A bank feed: accounts by the bank's mask only (after the NDA), and deposits by year at every stage. */
  readonly bank: {
    readonly accountCount: number;
    readonly accounts: readonly { readonly label: string; readonly type: string | null }[];
    readonly depositsByYear: readonly { readonly year: string; readonly amount: string }[];
  } | null;
  /** Aggregates every stage shows. */
  readonly revenueByYear: readonly { readonly year: string; readonly amount: string }[];
  readonly concentration: { readonly customers: number; readonly largest: string; readonly top5: string; readonly top10: string };
  /** Empty at the teaser; pseudonymised after the NDA; named only where the seller released them after the LOI. */
  readonly customers: readonly { readonly key: string; readonly label: string; readonly name: string | null; readonly share: string; readonly revenue: string }[];
  readonly customersShown: number;
}
