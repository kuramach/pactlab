import { CLEAN_TEAM_STATUSES, CONFIRMATION_ANSWERS, CONFIRMATION_STATUSES, DISCLOSURE_STAGES, type CleanTeamStatus, type ConfirmationAnswer, type ConfirmationKind, type ConfirmationStatus, type DisclosureStage } from '@pactlab/domain';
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

/** A synthetic Xero organisation (T-200e, fixture mode); a live one goes through consent below (T-200j). */
export const connectXeroBodySchema = z.strictObject({
  organisation: z.string().min(1).max(60),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type ConnectXeroBody = z.infer<typeof connectXeroBodySchema>;

/** A synthetic NetSuite account (T-200f, fixture mode); a live account goes through consent below (T-200k). */
export const connectNetSuiteBodySchema = z.strictObject({
  account: z.string().min(1).max(60),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type ConnectNetSuiteBody = z.infer<typeof connectNetSuiteBodySchema>;

/** A synthetic HubSpot portal (T-200g, fixture mode); a live portal goes through consent below (T-200l). */
export const connectHubSpotBodySchema = z.strictObject({
  portal: z.string().min(1).max(60),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type ConnectHubSpotBody = z.infer<typeof connectHubSpotBodySchema>;

/** A synthetic Salesforce org (T-200g, fixture mode); a live org goes through consent below (T-200l). */
export const connectSalesforceBodySchema = z.strictObject({
  org: z.string().min(1).max(60),
  via: z.enum(['RINSE', 'PACT']).default('PACT'),
});
export type ConnectSalesforceBody = z.infer<typeof connectSalesforceBodySchema>;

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
 * Pactlab Rinse (T-200i, ADR 0078 §2): a bound preparer starts the seller's consent at Intuit from the desktop,
 * for the one pact the binding names. Intuit sends the browser to the Rinse callback page, which relays here.
 */
export const startRinseQuickBooksConsentBodySchema = z.strictObject({ bindingId: z.uuid() });
export type StartRinseQuickBooksConsentBody = z.infer<typeof startRinseQuickBooksConsentBodySchema>;

/** The Rinse callback's answer: nothing of the pact, only whether this company was new to it. */
export interface RinseQuickBooksConsentResult {
  readonly outcome: 'CONNECTED' | 'ALREADY_CONNECTED';
}

/** Start the seller's consent at NetSuite (T-200k): Pactlab returns NetSuite's sign-in page with a signed state. */
export const startNetSuiteConsentBodySchema = startQuickBooksConsentBodySchema;
export type StartNetSuiteConsentBody = StartQuickBooksConsentBody;
export type NetSuiteConsentStart = QuickBooksConsentStart;

/**
 * What NetSuite appends to the registered callback, relayed by the web app server-side. `company` is the
 * account id (production `1234567`, sandbox `1234567_SB1`, release preview `1234567_RP`).
 */
export const netSuiteCallbackBodySchema = z.strictObject({
  code: z.string().min(1).max(2000),
  state: z.string().min(22).max(4000),
  company: z.string().regex(/^\d{1,12}(_(SB\d{1,3}|RP))?$/i),
});
export type NetSuiteCallbackBody = z.infer<typeof netSuiteCallbackBodySchema>;
export type NetSuiteConsentResult = QuickBooksConsentResult;

/** Start the seller's consent at HubSpot or Salesforce (T-200l): Pactlab returns the provider's sign-in page with a signed state. */
export const startCrmConsentBodySchema = startQuickBooksConsentBodySchema;
export type StartCrmConsentBody = StartQuickBooksConsentBody;
export type CrmConsentStart = QuickBooksConsentStart;

/** What HubSpot or Salesforce appends to its registered callback, relayed by the web app server-side. */
export const crmCallbackBodySchema = z.strictObject({
  code: z.string().min(1).max(2000),
  state: z.string().min(1).max(4000),
});
export type CrmCallbackBody = z.infer<typeof crmCallbackBodySchema>;
export type CrmConsentResult = QuickBooksConsentResult;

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
/** Start the seller's consent at Xero (T-200j): Xero's sign-in page with a signed state, as for QuickBooks. */
export const startXeroConsentBodySchema = startQuickBooksConsentBodySchema;
export type StartXeroConsentBody = StartQuickBooksConsentBody;
export type XeroConsentStart = QuickBooksConsentStart;

/** What Xero appends to the registered callback, relayed by the web app server-side. */
export const xeroCallbackBodySchema = z.strictObject({
  code: z.string().min(1).max(2000),
  state: z.string().min(1).max(4000),
});
export type XeroCallbackBody = z.infer<typeof xeroCallbackBodySchema>;

/**
 * A Xero grant can reach several organisations. With one, it is connected at once; with several, the
 * seller picks one and Pactlab reads only that one. `choice` is a signed, short-lived reference to the
 * pending grant (the tokens stay server side); it carries no credential.
 */
export type XeroConsentResult =
  | { readonly kind: 'CONNECTED'; readonly dealId: string; readonly connectionId: string }
  | { readonly kind: 'CHOOSE'; readonly dealId: string; readonly choice: string };

export const xeroChoiceQuerySchema = z.strictObject({ choice: z.string().min(1).max(4000) });
export type XeroChoiceQuery = z.infer<typeof xeroChoiceQuerySchema>;

/** The organisations a pending Xero grant reaches, by Xero's display name, for the seller to pick one. */
export interface XeroOrganisationChoice {
  readonly dealId: string;
  readonly expiresAt: string;
  readonly organisations: readonly { readonly tenantId: string; readonly name: string | null }[];
  /** Organisations the grant reaches beyond those listed (at most ten are offered). */
  readonly notListed: number;
}

export const chooseXeroOrganisationBodySchema = z.strictObject({
  choice: z.string().min(1).max(4000),
  tenantId: z.uuid(),
});
export type ChooseXeroOrganisationBody = z.infer<typeof chooseXeroOrganisationBodySchema>;

export const cancelXeroChoiceBodySchema = z.strictObject({ choice: z.string().min(1).max(4000) });
export type CancelXeroChoiceBody = z.infer<typeof cancelXeroChoiceBodySchema>;

export const recordNdaBodySchema = z.strictObject({ signedOn: z.iso.date() });
export type RecordNdaBody = z.infer<typeof recordNdaBodySchema>;

/** Who a release is for: the buyer's whole side, or only its active clean team (T-200h). */
export const releaseAudienceSchema = z.enum(['BUYER', 'CLEAN_TEAM']);

/** On a seller-led sale a release names the bid it is for; on a buyer-led pact it names none. */
export const disclosureReleaseBodySchema = z.union([
  z.strictObject({ scope: z.literal('ALL'), bidId: z.uuid().optional(), audience: releaseAudienceSchema.default('BUYER'), withdraws: z.undefined().optional(), customerKeys: z.undefined().optional() }),
  z.strictObject({ scope: z.literal('RECORDS'), bidId: z.uuid().optional(), audience: releaseAudienceSchema.default('BUYER'), customerKeys: z.array(z.string().regex(/^[0-9a-f]{24}$/)).min(1).max(500), withdraws: z.undefined().optional() }),
  z.strictObject({ scope: z.literal('WITHDRAW'), withdraws: z.uuid(), customerKeys: z.undefined().optional() }),
]);
export type DisclosureReleaseBody = z.infer<typeof disclosureReleaseBodySchema>;

export interface VerifiedSourceView {
  readonly id: string;
  readonly provider: string;
  /** A ledger, a CRM (T-200g) or a bank feed (Plaid, T-200d). */
  readonly kind: 'LEDGER' | 'CRM' | 'BANK' | 'PROPERTY';
  readonly displayName: string;
  readonly mode: 'FIXTURE' | 'LIVE';
  readonly connectedVia: 'RINSE' | 'PACT';
  /** The provider account (a QuickBooks realm id, a Xero tenant id, a NetSuite account id, a HubSpot portal or Salesforce org id); never a credential. */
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
  /** Whether this environment can take a live NetSuite sign-in (Pactlab's integration record set and a credential store; T-200k). */
  readonly netSuiteLiveConsent: boolean;
  /** Whether this environment can take a live HubSpot sign-in (Pactlab's HubSpot app set and a credential store; T-200l). */
  readonly hubSpotLiveConsent: boolean;
  /** Whether this environment can take a live Salesforce sign-in (Pactlab's connected app set and a credential store; T-200l). */
  readonly salesforceLiveConsent: boolean;
  /** Whether this environment can take a live Xero sign-in (T-200j: Pactlab's Xero app set and a credential store). */
  readonly xeroConsent: boolean;
  /** Whether this environment takes a live Buildium API key (switched on per environment and a credential store; T-201b). */
  readonly buildiumLive: boolean;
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
  readonly audience: 'BUYER' | 'CLEAN_TEAM';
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
  /** A ledger, a CRM (T-200g) or a bank feed (T-200d). */
  readonly kind: 'LEDGER' | 'CRM' | 'BANK' | 'PROPERTY';
  /** Level 5 while the newest comparison with an independent system passed and nothing it compared has changed since; otherwise 4. */
  readonly trust: { readonly level: 4 | 5; readonly label: string; readonly triangulated: readonly string[] };
  /**
   * What the figures below are: invoiced revenue from a ledger, or closed-won deals from a CRM (T-200g),
   * by the year of the invoice or of the close. A bank feed has none: its deposits are in `bank`.
   */
  readonly measure: 'INVOICED_REVENUE' | 'CLOSED_WON';
  /** A bank feed: accounts by the bank's mask only (after the NDA), and deposits by year at every stage. */
  readonly bank: {
    readonly accountCount: number;
    readonly accounts: readonly { readonly label: string; readonly type: string | null }[];
    readonly depositsByYear: readonly { readonly year: string; readonly amount: string }[];
  } | null;
  /** Aggregates every stage shows. */
  readonly revenueByYear: readonly { readonly year: string; readonly amount: string }[];
  readonly concentration: { readonly customers: number; readonly largest: string; readonly top5: string; readonly top10: string };
  /**
   * Empty at the teaser; pseudonymised after the NDA; named only where the seller released them after the LOI.
   * `cleanTeamOnly` marks a name the caller reads as an active clean-team member (T-200h).
   */
  readonly customers: readonly { readonly key: string; readonly label: string; readonly name: string | null; readonly share: string; readonly revenue: string; readonly cleanTeamOnly: boolean }[];
  /** Whether the caller reads as an active clean-team member (T-200h). */
  readonly cleanTeam: { readonly member: boolean };
  readonly customersShown: number;
}

/**
 * Property-management systems (T-201, T-201b, ADR 0078 addendum): the seller connects Buildium, a synthetic
 * account (`FIXTURE`) or its own account with a read-only API key (`LIVE`: the client ID and secret, checked at
 * once, kept only in the credential store and never returned), and Pactlab pulls server to server.
 */
const buildiumKeyPart = z.string().trim().regex(/^[\x21-\x7e]{4,200}$/, 'Paste the value exactly as Buildium shows it.');
export const connectPropertyManagementBodySchema = z.union([
  z.strictObject({
    mode: z.literal('FIXTURE').default('FIXTURE'),
    account: z.string().min(1).max(60),
    via: z.enum(['RINSE', 'PACT']).default('PACT'),
  }),
  z.strictObject({
    mode: z.literal('LIVE'),
    clientId: buildiumKeyPart,
    clientSecret: buildiumKeyPart,
    via: z.enum(['RINSE', 'PACT']).default('PACT'),
  }),
]);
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

// ---------------------------------------------------------------- the clean team (T-200h, ADR 0078 §4)

export const cleanTeamParamsSchema = z.strictObject({ dealId: z.uuid(), memberId: z.uuid() });
export const nameCleanTeamMemberBodySchema = z.strictObject({ userId: z.uuid() });
export type NameCleanTeamMemberBody = z.infer<typeof nameCleanTeamMemberBodySchema>;
export const cleanTeamStatusSchema = z.enum(CLEAN_TEAM_STATUSES);

export interface CleanTeamMemberView {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly status: CleanTeamStatus;
  readonly namedSide: 'SELLER' | 'BUYER';
  readonly namedAt: string;
  readonly sellerApprovedAt: string | null;
  readonly buyerApprovedAt: string | null;
  readonly endedAt: string | null;
  /** The approval the caller can give now: the seller's for the seller's party, the buyer's for the deal lead. */
  readonly canApprove: boolean;
  readonly canEnd: boolean;
}

export interface CleanTeamView {
  /** The live members first, then the ended ones; at most 50. */
  readonly members: readonly CleanTeamMemberView[];
  /** Buyer-side people the caller may name (the seller's party and the deal lead only). */
  readonly candidates: readonly { readonly userId: string; readonly name: string }[];
  readonly canName: boolean;
  /** Whether the caller is an active member. */
  readonly member: boolean;
}

// ---------------------------------------------------------------- third-party confirmations (T-200h, ADR 0078 §3e)

export const thirdPartyConfirmationParamsSchema = z.strictObject({ dealId: z.uuid(), confirmationId: z.uuid() });

const counterpartyFields = {
  counterpartyName: z.string().trim().min(1).max(200),
  /** Sourced by the buyer itself, never typed by the seller. */
  counterpartyEmail: z.email().max(320),
  /** Where the buyer found the address (a bank's published confirmations address, a call to the customer's finance team…). */
  contactSource: z.string().trim().min(3).max(300),
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** The figure the buyer asks the counterparty to confirm (from the seller's own records). */
  statedAmount: z.string().regex(/^-?\d{1,15}(\.\d{1,6})?$/),
};
export const proposeConfirmationBodySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('BANK_BALANCE'), asOf: z.iso.date(), ...counterpartyFields }),
  z.strictObject({ kind: z.literal('CUSTOMER_REVENUE'), periodStart: z.iso.date(), periodEnd: z.iso.date(), ...counterpartyFields }).refine((b) => b.periodStart <= b.periodEnd, { message: 'The period ends after it starts.', path: ['periodEnd'] }),
]);
export type ProposeConfirmationBody = z.infer<typeof proposeConfirmationBodySchema>;

export const confirmationConsentBodySchema = z.strictObject({ decision: z.enum(['CONSENT', 'REFUSE']) });
export type ConfirmationConsentBody = z.infer<typeof confirmationConsentBodySchema>;

export const confirmationStatusSchema = z.enum(CONFIRMATION_STATUSES);

export interface ThirdPartyConfirmationView {
  readonly id: string;
  readonly kind: ConfirmationKind;
  readonly counterpartyName: string;
  /** The buyer side only; null for the seller, who never sees the address the buyer sourced. */
  readonly counterpartyEmail: string | null;
  readonly contactSource: string | null;
  readonly asOf: string | null;
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  readonly currency: string;
  readonly statedAmount: string;
  readonly status: ConfirmationStatus;
  readonly proposedAt: string;
  readonly sentAt: string | null;
  readonly expiresAt: string | null;
  readonly language: string | null;
  /** The buyer side only: what the counterparty said. Null for the seller and before an answer. */
  readonly answer: { readonly value: ConfirmationAnswer; readonly amount: string | null; readonly note: string | null; readonly answeredAt: string; readonly evidenceItemId: string | null; readonly trustLevel: 4 | null } | null;
  /** The request's own trail. */
  readonly events: readonly { readonly event: string; readonly at: string; readonly byCounterparty: boolean }[];
  readonly canConsent: boolean;
  readonly canSend: boolean;
  readonly canWithdraw: boolean;
}

export interface ThirdPartyConfirmationsList {
  readonly items: readonly ThirdPartyConfirmationView[];
  readonly nextCursor: string | null;
  readonly total: number;
  readonly limit: number;
  /** Whether the caller may propose and send (the buyer side, with write access). */
  readonly canPropose: boolean;
  /** Whether this environment can send email; without it a consented request cannot be sent. */
  readonly canEmail: boolean;
}

// The signed-out form: the counterparty has no account; the token is the link's.
export const confirmationTokenParamsSchema = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export type ConfirmationTokenParams = z.infer<typeof confirmationTokenParamsSchema>;

export const confirmationAnswerBodySchema = z.discriminatedUnion('answer', [
  z.strictObject({ answer: z.literal('AGREED'), note: z.string().max(1000).optional() }),
  z.strictObject({ answer: z.literal('DISAGREED'), amount: z.string().regex(/^-?\d{1,15}(\.\d{1,6})?$/), note: z.string().max(1000).optional() }),
  z.strictObject({ answer: z.literal('DECLINED'), note: z.string().max(1000).optional() }),
]);
export type ConfirmationAnswerBody = z.infer<typeof confirmationAnswerBodySchema>;
export const confirmationAnswerSchema = z.enum(CONFIRMATION_ANSWERS);

/** The form's words come in the request's own language, so the counterparty reads one language. */
export interface ConfirmationFormView {
  readonly status: 'OPEN' | 'ANSWERED' | 'EXPIRED' | 'CLOSED';
  readonly language: string;
  readonly copy: {
    readonly title: string;
    readonly intro: string;
    readonly question: string;
    readonly agree: string;
    readonly disagree: string;
    readonly decline: string;
    readonly amountLabel: string;
    readonly noteLabel: string;
    readonly submit: string;
    readonly closed: string;
    readonly thanks: string;
    readonly expiresOn: string;
  };
}
