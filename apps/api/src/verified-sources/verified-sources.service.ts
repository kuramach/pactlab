import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  D,
  FORENSICS_VERSION,
  closedWonTriangulation,
  dealEditChecks,
  type CrmDealHistoryEntry,
  ledgerForensics,
  quarterlyTotals,
  triangulate,
  type DatedAmount,
  type ForensicResult,
  type LedgerCompany,
  type LedgerTransaction,
} from '@pactlab/calculations';
import {
  CRM_DEAL_EVIDENCE,
  CRM_DEAL_HISTORY_EVIDENCE,
  CrmError,
  CrmOAuthError,
  HUBSPOT_LIVE_VERSION,
  HubSpotLiveTransport,
  SALESFORCE_LIVE_VERSION,
  SalesforceLiveTransport,
  crmAccessToken,
  hubSpotPortalId,
  salesforcePkce,
  storedCrmRefreshToken,
  type HubSpotOAuth,
  type SalesforceOAuth,
  FORENSIC_RESULT_EVIDENCE_TYPE,
  INVOICE_LINE_EVIDENCE_TYPE,
  HUBSPOT_FIXTURE_PORTALS,
  HUBSPOT_FIXTURE_VERSION,
  HUBSPOT_PROVIDER,
  HubSpotFixtureTransport,
  SALESFORCE_FIXTURE_ORGS,
  SALESFORCE_FIXTURE_VERSION,
  SALESFORCE_PROVIDER,
  SalesforceFixtureTransport,
  hubSpotSource,
  isHubSpotFixturePortal,
  isSalesforceFixtureOrg,
  salesforceSource,
  LEDGER_COMPANY_EVIDENCE,
  LEDGER_TRANSACTION_EVIDENCE,
  QUICKBOOKS_AUDIT_LOG_AVAILABLE,
  QUICKBOOKS_FIXTURE_COMPANIES,
  QUICKBOOKS_PROVIDER,
  QUICKBOOKS_LIVE_VERSION,
  QuickBooksFixtureTransport,
  QuickBooksLiveTransport,
  QuickBooksOAuthError,
  STRIPE_PROVIDER,
  LEDGER_HISTORY_EVIDENCE,
  NETSUITE_FIXTURE_ACCOUNTS,
  NETSUITE_FIXTURE_VERSION,
  NETSUITE_PROVIDER,
  NetSuiteFixtureTransport,
  NETSUITE_LIVE_VERSION,
  NetSuiteError,
  NetSuiteLiveTransport,
  NetSuiteOAuthError,
  netSuiteAccessToken,
  netSuitePkce,
  storedNetSuiteRefreshToken,
  type NetSuiteOAuth,
  XERO_FIXTURE_ORGANISATIONS,
  XERO_FIXTURE_VERSION,
  XERO_PROVIDER,
  XeroFixtureTransport,
  defaultDirectionFor,
  destroySecret,
  quickBooksAccessToken,
  storedQuickBooksRefreshToken,
  type QuickBooksOAuth,
  type SecretStore,
  isQuickBooksFixtureCompany,
  isNetSuiteFixtureAccount,
  isXeroFixtureOrganisation,
  netSuiteSource,
  quickBooksSource,
  xeroSource,
} from '@pactlab/connectors';
import type {
  ConnectHubSpotBody,
  CrmCallbackBody,
  CrmConsentResult,
  CrmConsentStart,
  StartCrmConsentBody,
  ConnectNetSuiteBody,
  ConnectQuickBooksBody,
  ConnectSalesforceBody,
  ConnectXeroBody,
  DisclosureCounterparty,
  DisclosureReleaseBody,
  DisclosureReleaseView,
  NetSuiteCallbackBody,
  NetSuiteConsentResult,
  NetSuiteConsentStart,
  QuickBooksCallbackBody,
  QuickBooksConsentResult,
  QuickBooksConsentStart,
  RecordNdaBody,
  StartNetSuiteConsentBody,
  StartQuickBooksConsentBody,
  VerifiedSourceDisclosureView,
  VerifiedSourcesList,
  VerifiedSourceView,
} from '@pactlab/contracts';
import {
  ACTIVE_EVIDENCE,
  BILLING_UPLOAD_PROVIDER,
  appendAuditEvent,
  executeSyncRun,
  sha256Hex,
  syncRuns,
  verifiedSources,
  withTenant,
  type PrismaClient,
} from '@pactlab/db';
import {
  assignPseudonyms,
  disclosureStage,
  isCounterpartyRole,
  isNameReleased,
  newId,
  permissionsForDealRole,
  trustBadgeLabel,
  type DealRole,
  type DisclosureRelease,
  type DisclosureStage,
  type EvidenceSource,
  type NormalizedEvidence,
  type ProposedFinding,
  type ProviderResponse,
  type TenantContext,
} from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import type { EmailSender } from '../email-login/email-sender';
import type { DocumentObjectStore } from '../documents/documents.repository';
import { FindingsService } from '../findings/findings.service';
import { PRISMA } from '../tokens';

export const VERIFIED_SOURCE_DEPENDENCIES = Symbol('VERIFIED_SOURCE_DEPENDENCIES');

export interface VerifiedSourceDependencies {
  /** Encrypted, tenant-prefixed storage for the exact provider responses (ADR 0078 decision 3). */
  readonly store: DocumentObjectStore;
  /** Server secret the per-pact pseudonym key is derived from; never stored or returned. */
  readonly keySecret: string;
  readonly now?: () => Date;
  /**
   * Independent confirmations (T-200h): Pactlab's own sender, and the web origin the single-use form lives on.
   * Absent, a consented request cannot be sent.
   */
  readonly email?: { readonly sender: EmailSender; readonly webOrigin: string } | null;
  /**
   * Live consent (T-200b, ADR 0078 §2): Pactlab's Intuit client, the credential store the seller's refresh
   * token lives in, and where Intuit sends the seller back. Absent, only the synthetic companies connect.
   */
  readonly live?: {
    readonly quickBooks: QuickBooksOAuth;
    /** The QuickBooks API minor version the deployment pins. */
    readonly minorVersion: string;
    readonly secrets: SecretStore;
    /** Signs the OAuth state; never sent anywhere. */
    readonly stateSecret: string;
    /** The web origin; Intuit's registered callback is `<origin>/settings/verified-sources/quickbooks/callback`. */
    readonly webOrigin: string;
    /** The HTTP client for QuickBooks reads (tests replay through it; never a live call in CI). */
    readonly fetch?: typeof fetch;
  } | null;
  /**
   * Live NetSuite consent (T-200k, ADR 0078 §2): Pactlab's integration record, the credential store the
   * seller's tokens live in, and where NetSuite sends the seller back. Absent, only the synthetic accounts connect.
   */
  readonly netSuite?: {
    readonly oauth: NetSuiteOAuth;
    readonly secrets: SecretStore;
    /** Signs the OAuth state; never sent anywhere. */
    readonly stateSecret: string;
    /** The web origin; NetSuite's registered callback is `<origin>/settings/verified-sources/netsuite/callback`. */
    readonly webOrigin: string;
    /** The HTTP client for SuiteQL reads (tests replay through it; never a live call in CI). */
    readonly fetch?: typeof fetch;
  } | null;
  /**
   * Live HubSpot consent (T-200l, ADR 0078 §2): Pactlab's HubSpot app, the credential store the seller's tokens
   * live in, and where HubSpot sends the seller back. Absent, only the synthetic portals connect.
   */
  readonly hubSpot?: LiveCrm<HubSpotOAuth> | null;
  /** Live Salesforce consent (T-200l): Pactlab's connected app, as for HubSpot. Absent, only the synthetic orgs connect. */
  readonly salesforce?: LiveCrm<SalesforceOAuth> | null;
}

/** A CRM's live consent: the OAuth client, the credential store, the state secret and the web origin. */
export interface LiveCrm<OAuth> {
  readonly oauth: OAuth;
  readonly secrets: SecretStore;
  /** Signs the OAuth state; never sent anywhere. */
  readonly stateSecret: string;
  /** The web origin; the registered callback is `<origin>/settings/verified-sources/<provider>/callback`. */
  readonly webOrigin: string;
  /** The HTTP client for the CRM's reads (tests replay through it; never a live call in CI). */
  readonly fetch?: typeof fetch;
}

/** Intuit's one registered callback for every verified-source sign-in. */
export const QUICKBOOKS_CALLBACK_PATH = '/settings/verified-sources/quickbooks/callback';
/** NetSuite's registered callback (the integration record's redirect URI). */
export const NETSUITE_CALLBACK_PATH = '/settings/verified-sources/netsuite/callback';
/** HubSpot's and Salesforce's registered callbacks (T-200l). */
export const HUBSPOT_CALLBACK_PATH = '/settings/verified-sources/hubspot/callback';
export const SALESFORCE_CALLBACK_PATH = '/settings/verified-sources/salesforce/callback';
const STATE_TTL_MS = 10 * 60_000;

/** The signed OAuth state of a verified-source sign-in: who, which pact, how, until when (ADR 0038 v2 format, kind VERIFIED_SOURCE). */
interface ConsentState {
  readonly k: 'VERIFIED_SOURCE';
  readonly p: 'quickbooks' | 'netsuite' | 'hubspot' | 'salesforce';
  readonly o: string;
  readonly u: string;
  readonly d: string;
  readonly v: 'RINSE' | 'PACT';
  readonly e: number;
  /** NetSuite and Salesforce: the nonce the PKCE verifier is derived from server side; never the verifier itself. */
  readonly n?: string;
}

/** The buyer-side connection that holds forensic results as evidence a finding can cite. */
export const VERIFIED_CHECKS_PROVIDER = 'verified-checks';
const CHECKS_VERSION = 'verified-checks-1';
const MAX_CUSTOMERS_SHOWN = 25;
const MAX_EDGES_PER_RESULT = 25;
const MAX_COUNTERPARTIES = 50;
const MAX_RELEASES_SHOWN = 50;

/** The signal a forensic check drafts under, in `VALUATION_DIRECTION_MAP`. */
const SIGNALS = {
  COMPANY_AGE: 'company-age',
  POSTING_LAG: 'posting-lag',
  EDIT_ACTIVITY: 'edit-activity',
  IDENTITY: 'identity',
  BENFORD: 'benford',
  ROUND_AMOUNTS: 'round-amounts',
  SMOOTH_SERIES: 'smooth-series',
  DUPLICATE_DOCUMENT_NUMBERS: 'duplicate-numbers',
  TRIANGULATION: 'triangulation-mismatch',
} as const satisfies Record<ForensicResult['check'], string>;

/** Where a pact's Stripe invoice lines come from: a Stripe export imported to the pact, or the Stripe connector. */
const STRIPE_SOURCE_SYSTEMS = [`${BILLING_UPLOAD_PROVIDER}:${STRIPE_PROVIDER}`, STRIPE_PROVIDER];
/** Invoice lines that were never billed: left out of revenue on the Stripe side, as a voided invoice is on the ledger's. */
const UNBILLED_STATUSES = new Set(['void', 'draft']);
const MAX_STRIPE_LINES = 100_000;
const STRIPE_SYSTEM = 'Stripe';

const refused = (code: string, message: string) =>
  new UnprocessableEntityException({ code, message });

/**
 * The ledgers a seller can connect, on the same seams (T-200e, T-200f): one shared normalization into
 * `ledger.company` and `ledger.transaction`, so the forensics run unchanged.
 */
const LEDGERS = {
  [QUICKBOOKS_PROVIDER]: { label: 'QuickBooks Online', displayName: 'QuickBooks Online (verified source)', fixtureVersion: 'quickbooks-fixture-1' },
  [XERO_PROVIDER]: { label: 'Xero', displayName: 'Xero (verified source)', fixtureVersion: XERO_FIXTURE_VERSION },
  [NETSUITE_PROVIDER]: { label: 'NetSuite', displayName: 'NetSuite (verified source)', fixtureVersion: NETSUITE_FIXTURE_VERSION },
} as const;
type LedgerProvider = keyof typeof LEDGERS;
const ledgerOf = (provider: string) => {
  if (!(provider in LEDGERS)) throw refused('UNKNOWN_PROVIDER', 'Not a ledger Pactlab reads.');
  return LEDGERS[provider as LedgerProvider];
};

/**
 * The CRMs a seller can connect (T-200g): one shared normalization into `crm.deal`, so closed-won is
 * checked against the pact's ledgers the same way whichever CRM it came from.
 */
const CRMS = {
  [HUBSPOT_PROVIDER]: { label: 'HubSpot', displayName: 'HubSpot (verified source)', fixtureVersion: HUBSPOT_FIXTURE_VERSION },
  [SALESFORCE_PROVIDER]: { label: 'Salesforce', displayName: 'Salesforce (verified source)', fixtureVersion: SALESFORCE_FIXTURE_VERSION },
} as const;
type CrmProvider = keyof typeof CRMS;
/** The live connector version a provider's pulls are recorded under. */
const LIVE_VERSIONS: Readonly<Record<string, string>> = {
  [QUICKBOOKS_PROVIDER]: QUICKBOOKS_LIVE_VERSION,
  [NETSUITE_PROVIDER]: NETSUITE_LIVE_VERSION,
  [HUBSPOT_PROVIDER]: HUBSPOT_LIVE_VERSION,
  [SALESFORCE_PROVIDER]: SALESFORCE_LIVE_VERSION,
};
const isCrm = (provider: string): provider is CrmProvider => provider in CRMS;
/** Any verified source: a ledger or a CRM. */
const sourceOf = (provider: string) => (isCrm(provider) ? CRMS[provider] : ledgerOf(provider));
/** Ledgers a closed-won comparison reads per run; a pact connects one or two. */
const MAX_LEDGERS_COMPARED = 10;

/**
 * The forensics engine (`forensics-1`, packages/calculations) words a few results for QuickBooks; on another
 * ledger the provider's own name is put in, so a draft never names a system it was not read from (T-200j).
 */
const PROVIDERS_WORDS: Readonly<Record<string, readonly [company: string, system: string]>> = {
  [XERO_PROVIDER]: ['Xero organisation', 'Xero'],
  [NETSUITE_PROVIDER]: ['NetSuite account', 'NetSuite'],
};
const inProvidersWords = (provider: string, text: string) => {
  const words = PROVIDERS_WORDS[provider];
  return words ? text.replaceAll('QuickBooks company', words[0]).replaceAll('QuickBooks', words[1]) : text;
};

/** The seller's party: its contributors when the buyer holds the pact, its own side when the seller does. */
const isSellerParty = (role: DealRole, initiatedBy: string) =>
  initiatedBy === 'SELLER' ? !isCounterpartyRole(role) : role === 'TARGET_CONTRIBUTOR';

/**
 * Verified source extraction (T-200, ADR 0078), slice 1: the ledger.
 * - The seller's party connects QuickBooks and Pactlab pulls server to server; every record names the
 *   provider response it came from (endpoint, time, request id, SHA-256), is level 4, and is
 *   SELLER_RESTRICTED under RLS. The exact responses are kept encrypted; they are never shown or sent to a model.
 * - The buyer side runs deterministic forensics over the full data through the verification function;
 *   every FLAG is a cited draft a person decides.
 * - The buyer's view grows with the stage (teaser, NDA, LOI) and the seller's releases, enforced here.
 */
@Injectable()
export class VerifiedSourcesService {
  private readonly now: () => Date;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(FindingsService) private readonly findings: FindingsService,
    @Inject(VERIFIED_SOURCE_DEPENDENCIES) private readonly deps: VerifiedSourceDependencies,
  ) {
    this.now = deps.now ?? (() => new Date());
  }

  // ---------------------------------------------------------------- the seller's party

  async connect(
    tenant: TenantContext,
    dealId: string,
    body: ConnectQuickBooksBody,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    // A live company is connected only through the seller's own consent at Intuit (startConsent).
    if (body.mode !== 'FIXTURE')
      throw refused(
        'USE_CONSENT',
        'Connect a live QuickBooks company by signing in at Intuit.',
      );
    if (!isQuickBooksFixtureCompany(body.company))
      throw refused('UNKNOWN_FIXTURE', 'Not a synthetic QuickBooks company.');
    return this.connectFixture(tenant, dealId, QUICKBOOKS_PROVIDER, body.company, QUICKBOOKS_FIXTURE_COMPANIES[body.company].realmId, body.via, requestId);
  }

  /**
   * A synthetic Xero organisation (T-200e). Live Xero consent (Xero's sign-in, its registered callback
   * and the organisation the seller picks) is T-200j; until then only the fixture connects.
   */
  async connectXero(
    tenant: TenantContext,
    dealId: string,
    body: ConnectXeroBody,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    if (!isXeroFixtureOrganisation(body.organisation))
      throw refused('UNKNOWN_FIXTURE', 'Not a synthetic Xero organisation.');
    return this.connectFixture(tenant, dealId, XERO_PROVIDER, body.organisation, XERO_FIXTURE_ORGANISATIONS[body.organisation].tenantId, body.via, requestId);
  }

  /** A synthetic NetSuite account (T-200f). A live account connects only through the seller's consent at NetSuite (startNetSuiteConsent). */
  async connectNetSuite(
    tenant: TenantContext,
    dealId: string,
    body: ConnectNetSuiteBody,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    if (!isNetSuiteFixtureAccount(body.account))
      throw refused('UNKNOWN_FIXTURE', 'Not a synthetic NetSuite account.');
    return this.connectFixture(tenant, dealId, NETSUITE_PROVIDER, body.account, NETSUITE_FIXTURE_ACCOUNTS[body.account].accountId, body.via, requestId);
  }

  /** A synthetic HubSpot portal (T-200g). A live portal connects only through the seller's consent at HubSpot (startHubSpotConsent). */
  async connectHubSpot(
    tenant: TenantContext,
    dealId: string,
    body: ConnectHubSpotBody,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    if (!isHubSpotFixturePortal(body.portal))
      throw refused('UNKNOWN_FIXTURE', 'Not a synthetic HubSpot portal.');
    return this.connectFixture(tenant, dealId, HUBSPOT_PROVIDER, body.portal, HUBSPOT_FIXTURE_PORTALS[body.portal].portalId, body.via, requestId);
  }

  /** A synthetic Salesforce org (T-200g). A live org connects only through the seller's consent at Salesforce (startSalesforceConsent). */
  async connectSalesforce(
    tenant: TenantContext,
    dealId: string,
    body: ConnectSalesforceBody,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    if (!isSalesforceFixtureOrg(body.org))
      throw refused('UNKNOWN_FIXTURE', 'Not a synthetic Salesforce org.');
    return this.connectFixture(tenant, dealId, SALESFORCE_PROVIDER, body.org, SALESFORCE_FIXTURE_ORGS[body.org].orgId, body.via, requestId);
  }

  /** One synthetic ledger or CRM as a fixture connection (no credential), then its first pull. */
  private async connectFixture(
    tenant: TenantContext,
    dealId: string,
    provider: LedgerProvider | CrmProvider,
    company: string,
    accountRef: string,
    via: 'RINSE' | 'PACT',
    requestId: string,
  ): Promise<VerifiedSourceView> {
    const connection = await withTenant(this.prisma, tenant, async (tx) => {
      const existing = (await verifiedSources.list(tx, dealId)).find(
        (row) =>
          row.provider === provider &&
          row.externalAccountRef === accountRef &&
          row.revokedAt === null,
      );
      if (existing) return existing;
      const created = await verifiedSources.create(tx, {
        organizationId: tenant.organizationId,
        dealId,
        provider,
        displayName: sourceOf(provider).displayName,
        mode: 'FIXTURE',
        credentialRef: null,
        config: { company },
        externalAccountRef: accountRef,
        connectedVia: via,
        rinseBindingId: null,
        createdBy: tenant.userId,
      });
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'verified_source.connected',
        targetType: 'connection',
        targetId: created.id,
        outcome: 'SUCCEEDED',
        requestId,
      });
      return created;
    });
    await this.runPull(tenant, dealId, connection.id, requestId);
    return this.viewOne(tenant, dealId, connection.id);
  }

  /** The seller signs in at Intuit: its consent page, with a state signed to this person, pact and way in. */
  async startConsent(
    tenant: TenantContext,
    dealId: string,
    body: StartQuickBooksConsentBody,
    requestId: string,
  ): Promise<QuickBooksConsentStart> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    const live = this.requireLive();
    const expires = this.now().getTime() + STATE_TTL_MS;
    const state = this.signState({ k: 'VERIFIED_SOURCE', p: 'quickbooks', o: tenant.organizationId, u: tenant.userId, d: dealId, v: body.via, e: expires }, live.stateSecret);
    let authorizeUrl: string;
    try {
      authorizeUrl = await live.quickBooks.authorizeUrl(this.callbackUrl(), state);
    } catch {
      throw refused('QUICKBOOKS_UNAVAILABLE', 'Intuit could not be reached. Nothing changed; try again in a minute.');
    }
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'verified_source.connect_started',
        targetType: 'deal',
        targetId: `${dealId} · quickbooks · ${body.via}`,
        outcome: 'SUCCEEDED',
        requestId,
      }),
    );
    return { authorizeUrl, expiresAt: new Date(expires).toISOString() };
  }

  /**
   * Intuit sent the seller back: the state must be this person's, unexpired and for a pact where they are
   * still the seller's party. The code is exchanged server side; the refresh token goes only to the
   * credential store; the first pull runs at once.
   */
  async completeConsent(
    tenant: TenantContext,
    body: QuickBooksCallbackBody,
    requestId: string,
  ): Promise<QuickBooksConsentResult> {
    const live = this.requireLive();
    const state = this.readState(body.state, 'quickbooks', live.stateSecret);
    if (!state || state.o !== tenant.organizationId || state.u !== tenant.userId)
      throw refused('CONSENT_EXPIRED', 'This QuickBooks sign-in expired or was started by someone else. Start it again from the pact.');
    const dealId = state.d;
    await this.requireSellerParty(tenant, dealId, 'verified_source.connected', requestId);
    let tokens;
    try {
      tokens = await live.quickBooks.exchangeCode(body.code, this.callbackUrl());
    } catch (error) {
      if (error instanceof QuickBooksOAuthError && error.reason === 'REVOKED')
        throw refused('CONSENT_REFUSED', 'Intuit did not accept this sign-in. Start it again from the pact.');
      throw refused('QUICKBOOKS_UNAVAILABLE', 'Intuit could not be reached. Nothing changed; try again in a minute.');
    }
    const connectionId = await this.keepLiveGrant(tenant, dealId, {
      provider: QUICKBOOKS_PROVIDER,
      displayName: 'QuickBooks Online (verified source)',
      accountRef: body.realmId,
      config: { environment: live.quickBooks.environment },
      via: state.v,
      grant: JSON.stringify(tokens),
      secrets: live.secrets,
    }, requestId);
    return { dealId, connectionId };
  }

  /**
   * The seller signs in at NetSuite (T-200k): its consent page for REST web services, with a state signed to
   * this person, pact and way in. The PKCE verifier is derived server side from the state's nonce and a
   * server secret: never stored, never in the state or the URL; only the challenge goes to the browser, and
   * the verifier only to NetSuite's token endpoint.
   */
  async startNetSuiteConsent(
    tenant: TenantContext,
    dealId: string,
    body: StartNetSuiteConsentBody,
    requestId: string,
  ): Promise<NetSuiteConsentStart> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    const live = this.requireNetSuite();
    const expires = this.now().getTime() + STATE_TTL_MS;
    const nonce = randomBytes(18).toString('base64url');
    const pkce = netSuitePkce(this.pkceVerifier(live.stateSecret, nonce, 'netsuite'));
    const state = this.signState({ k: 'VERIFIED_SOURCE', p: 'netsuite', o: tenant.organizationId, u: tenant.userId, d: dealId, v: body.via, e: expires, n: nonce }, live.stateSecret);
    const authorizeUrl = live.oauth.authorizeUrl(this.netSuiteCallbackUrl(), state, pkce.challenge);
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'verified_source.connect_started',
        targetType: 'deal',
        targetId: `${dealId} · netsuite · ${body.via}`,
        outcome: 'SUCCEEDED',
        requestId,
      }),
    );
    return { authorizeUrl, expiresAt: new Date(expires).toISOString() };
  }

  /**
   * NetSuite sent the seller back: the state must be this person's, unexpired and for a pact where they are
   * still the seller's party. The code is exchanged, with the verifier derived again, on the account the
   * redirect's `company` names (NetSuite accepts a code once); the tokens go only to the credential store; the
   * first pull runs at once.
   */
  async completeNetSuiteConsent(
    tenant: TenantContext,
    body: NetSuiteCallbackBody,
    requestId: string,
  ): Promise<NetSuiteConsentResult> {
    const live = this.requireNetSuite();
    const state = this.readState(body.state, 'netsuite', live.stateSecret);
    const expired = () => refused('CONSENT_EXPIRED', 'This NetSuite sign-in expired or was started by someone else. Start it again from the pact.');
    if (!state || !state.n || state.o !== tenant.organizationId || state.u !== tenant.userId) throw expired();
    const dealId = state.d;
    await this.requireSellerParty(tenant, dealId, 'verified_source.connected', requestId);
    const verifier = this.pkceVerifier(live.stateSecret, state.n, 'netsuite');
    const accountId = body.company.toUpperCase();
    let tokens;
    try {
      tokens = await live.oauth.exchangeCode(accountId, body.code, this.netSuiteCallbackUrl(), verifier);
    } catch (error) {
      if (error instanceof NetSuiteOAuthError && error.reason === 'REVOKED')
        throw refused('CONSENT_REFUSED', 'NetSuite did not accept this sign-in. Start it again from the pact.');
      throw refused('NETSUITE_UNAVAILABLE', 'NetSuite could not be reached. Nothing changed; try again in a minute.');
    }
    const connectionId = await this.keepLiveGrant(tenant, dealId, {
      provider: NETSUITE_PROVIDER,
      displayName: 'NetSuite (verified source)',
      accountRef: accountId,
      config: {},
      via: state.v,
      grant: JSON.stringify(tokens),
      secrets: live.secrets,
    }, requestId);
    return { dealId, connectionId };
  }

  /**
   * The seller signs in at HubSpot (T-200l): its consent page for the read scopes, with a state signed to this
   * person, pact and way in. HubSpot documents no PKCE for its authorization-code flow; the client secret stays server side.
   */
  async startHubSpotConsent(tenant: TenantContext, dealId: string, body: StartCrmConsentBody, requestId: string): Promise<CrmConsentStart> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    const live = this.requireCrm(HUBSPOT_PROVIDER);
    const expires = this.now().getTime() + STATE_TTL_MS;
    const state = this.signState({ k: 'VERIFIED_SOURCE', p: 'hubspot', o: tenant.organizationId, u: tenant.userId, d: dealId, v: body.via, e: expires }, live.stateSecret);
    const authorizeUrl = live.oauth.authorizeUrl(this.crmCallbackUrl(HUBSPOT_PROVIDER), state);
    await this.auditConnectStarted(tenant, dealId, HUBSPOT_PROVIDER, body.via, requestId);
    return { authorizeUrl, expiresAt: new Date(expires).toISOString() };
  }

  /**
   * HubSpot sent the seller back: the state must be this person's, unexpired and for a pact where they are still
   * the seller's party. The code is exchanged; the portal is read from the account details; the tokens go only to
   * the credential store; the first pull runs at once.
   */
  async completeHubSpotConsent(tenant: TenantContext, body: CrmCallbackBody, requestId: string): Promise<CrmConsentResult> {
    const live = this.requireCrm(HUBSPOT_PROVIDER);
    const state = this.readState(body.state, 'hubspot', live.stateSecret);
    if (!state || state.o !== tenant.organizationId || state.u !== tenant.userId)
      throw refused('CONSENT_EXPIRED', 'This HubSpot sign-in expired or was started by someone else. Start it again from the pact.');
    const dealId = state.d;
    await this.requireSellerParty(tenant, dealId, 'verified_source.connected', requestId);
    let tokens;
    let portalId: string;
    try {
      tokens = await live.oauth.exchangeCode(body.code, this.crmCallbackUrl(HUBSPOT_PROVIDER));
      portalId = await hubSpotPortalId(tokens.accessToken, live.fetch);
    } catch (error) {
      if ((error instanceof CrmOAuthError && error.reason === 'REVOKED') || (error instanceof CrmError && (error.code === 'UNAUTHORIZED' || error.code === 'MALFORMED')))
        throw refused('CONSENT_REFUSED', 'HubSpot did not accept this sign-in. Start it again from the pact.');
      throw refused('HUBSPOT_UNAVAILABLE', 'HubSpot could not be reached. Nothing changed; try again in a minute.');
    }
    const connectionId = await this.keepLiveGrant(tenant, dealId, {
      provider: HUBSPOT_PROVIDER,
      displayName: CRMS[HUBSPOT_PROVIDER].displayName,
      accountRef: portalId,
      config: {},
      via: state.v,
      grant: JSON.stringify(tokens),
      secrets: live.secrets,
    }, requestId);
    return { dealId, connectionId };
  }

  /**
   * The seller signs in at Salesforce (T-200l): its consent page for `api refresh_token`, with a signed state and a
   * PKCE `S256` challenge. The verifier is derived server side from the state's nonce, as NetSuite's is.
   */
  async startSalesforceConsent(tenant: TenantContext, dealId: string, body: StartCrmConsentBody, requestId: string): Promise<CrmConsentStart> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    const live = this.requireCrm(SALESFORCE_PROVIDER);
    const expires = this.now().getTime() + STATE_TTL_MS;
    const nonce = randomBytes(18).toString('base64url');
    const pkce = salesforcePkce(this.pkceVerifier(live.stateSecret, nonce, 'salesforce'));
    const state = this.signState({ k: 'VERIFIED_SOURCE', p: 'salesforce', o: tenant.organizationId, u: tenant.userId, d: dealId, v: body.via, e: expires, n: nonce }, live.stateSecret);
    const authorizeUrl = live.oauth.authorizeUrl(this.crmCallbackUrl(SALESFORCE_PROVIDER), state, pkce.challenge);
    await this.auditConnectStarted(tenant, dealId, SALESFORCE_PROVIDER, body.via, requestId);
    return { authorizeUrl, expiresAt: new Date(expires).toISOString() };
  }

  /**
   * Salesforce sent the seller back. The code is exchanged with the verifier derived again; the org's own host
   * (`instance_url`, which must be a Salesforce host the live transport accepts) and the login environment are
   * kept on the connection, the org id names its account, and the tokens go only to the credential store.
   */
  async completeSalesforceConsent(tenant: TenantContext, body: CrmCallbackBody, requestId: string): Promise<CrmConsentResult> {
    const live = this.requireCrm(SALESFORCE_PROVIDER);
    const state = this.readState(body.state, 'salesforce', live.stateSecret);
    if (!state || !state.n || state.o !== tenant.organizationId || state.u !== tenant.userId)
      throw refused('CONSENT_EXPIRED', 'This Salesforce sign-in expired or was started by someone else. Start it again from the pact.');
    const dealId = state.d;
    await this.requireSellerParty(tenant, dealId, 'verified_source.connected', requestId);
    let grant;
    try {
      grant = await live.oauth.exchangeCode(body.code, this.crmCallbackUrl(SALESFORCE_PROVIDER), this.pkceVerifier(live.stateSecret, state.n, 'salesforce'));
      // Refused before anything is kept: an org host outside the Salesforce lane is never stored.
      new SalesforceLiveTransport({ orgId: grant.orgId, instanceUrl: grant.instanceUrl, accessToken: async () => '' });
    } catch (error) {
      if ((error instanceof CrmOAuthError && error.reason === 'REVOKED') || error instanceof CrmError)
        throw refused('CONSENT_REFUSED', 'Salesforce did not accept this sign-in. Start it again from the pact.');
      throw refused('SALESFORCE_UNAVAILABLE', 'Salesforce could not be reached. Nothing changed; try again in a minute.');
    }
    const connectionId = await this.keepLiveGrant(tenant, dealId, {
      provider: SALESFORCE_PROVIDER,
      displayName: CRMS[SALESFORCE_PROVIDER].displayName,
      accountRef: grant.orgId,
      config: { environment: live.oauth.environment, instanceUrl: grant.instanceUrl },
      via: state.v,
      grant: JSON.stringify(grant.tokens),
      secrets: live.secrets,
    }, requestId);
    return { dealId, connectionId };
  }

  private async auditConnectStarted(tenant: TenantContext, dealId: string, provider: string, via: 'RINSE' | 'PACT', requestId: string): Promise<void> {
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'verified_source.connect_started',
        targetType: 'deal',
        targetId: `${dealId} · ${provider} · ${via}`,
        outcome: 'SUCCEEDED',
        requestId,
      }),
    );
  }

  /**
   * A live grant into the credential store, on the pact's existing live connection to that account or a new
   * one. The grant is never returned, logged or audited. The first pull runs at once; its failure stays on its
   * sync run, shown on the Sources page with Pull again.
   */
  private async keepLiveGrant(
    tenant: TenantContext,
    dealId: string,
    grant: { provider: string; displayName: string; accountRef: string; config: Record<string, string>; via: 'RINSE' | 'PACT'; grant: string; secrets: SecretStore },
    requestId: string,
  ): Promise<string> {
    const existing = await withTenant(this.prisma, tenant, async (tx) =>
      (await verifiedSources.list(tx, dealId)).find(
        (row) => row.provider === grant.provider && row.mode === 'LIVE' && row.externalAccountRef === grant.accountRef && row.revokedAt === null,
      ) ?? null,
    );
    const connectionId = existing?.id ?? newId();
    const credentialRef = existing?.credentialRef ?? `secretref:${tenant.organizationId}/${dealId}/verified-source/${connectionId}`;
    await grant.secrets.put(credentialRef, grant.grant);
    if (!existing) {
      try {
        await withTenant(this.prisma, tenant, async (tx) => {
          await verifiedSources.create(tx, {
            id: connectionId,
            organizationId: tenant.organizationId,
            dealId,
            provider: grant.provider,
            displayName: grant.displayName,
            mode: 'LIVE',
            credentialRef,
            config: grant.config,
            externalAccountRef: grant.accountRef,
            connectedVia: grant.via,
            rinseBindingId: null,
            createdBy: tenant.userId,
          });
          await appendAuditEvent(tx, {
            organizationId: tenant.organizationId,
            dealId,
            actorUserId: tenant.userId,
            action: 'verified_source.connected',
            targetType: 'connection',
            targetId: connectionId,
            outcome: 'SUCCEEDED',
            requestId,
          });
        });
      } catch (error) {
        // handled: the grant is destroyed so nothing usable is left, and the error reaches the callback page.
        await destroySecret(grant.secrets, credentialRef).catch(() => undefined);
        throw error;
      }
    }
    try {
      await this.runPull(tenant, dealId, connectionId, requestId);
    } catch {
      // handled: the connection exists and the pull's failure is on its sync run, shown on the Sources page with Pull again.
    }
    return connectionId;
  }

  async pull(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.pulled', requestId);
    try {
      await this.runPull(tenant, dealId, connectionId, requestId);
    } catch (error) {
      // The sync run already says FAILED; the seller is told what to do. A NetSuite refresh token lasts seven days.
      if (error instanceof NetSuiteError && error.code === 'UNAUTHORIZED')
        throw refused('CONSENT_REQUIRED', 'NetSuite refused the connection: the sign-in lapsed after seven days, or the role changed. Connect NetSuite again.');
      if (error instanceof NetSuiteError && (error.code === 'UNAVAILABLE' || error.code === 'RATE_LIMITED'))
        throw refused('NETSUITE_UNAVAILABLE', 'NetSuite could not be reached. Nothing changed; try again in a minute.');
      if (error instanceof CrmError && error.code !== 'NOT_ALLOWED' && error.code !== 'MALFORMED') {
        const provider = await withTenant(this.prisma, tenant, async (tx) => (await this.verifiedConnection(tx, dealId, connectionId)).provider);
        const label = isCrm(provider) ? CRMS[provider].label : 'The CRM';
        if (error.code === 'UNAUTHORIZED')
          throw refused('CONSENT_REQUIRED', `${label} refused the connection: the sign-in was revoked, or the user's access changed. Connect ${label} again.`);
        throw refused('CRM_UNAVAILABLE', `${label} could not be reached. Nothing changed; try again in a minute.`);
      }
      throw error;
    }
    return this.viewOne(tenant, dealId, connectionId);
  }

  async revoke(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.revoked', requestId);
    await withTenant(this.prisma, tenant, async (tx) => {
      const connection = await this.verifiedConnection(tx, dealId, connectionId);
      if (connection.revokedAt) return;
      // A live grant is revoked at the provider and its stored credential destroyed; a fixture holds none.
      let atProvider: string | null = null;
      if (connection.provider === QUICKBOOKS_PROVIDER && connection.mode === 'LIVE' && connection.credentialRef && this.deps.live) {
        const live = this.deps.live;
        const token = await storedQuickBooksRefreshToken(live.secrets, connection.credentialRef);
        atProvider = `revoked at Intuit: ${token && (await live.quickBooks.revoke(token)) ? 'confirmed' : 'not confirmed'}`;
        await destroySecret(live.secrets, connection.credentialRef);
      }
      if (connection.provider === NETSUITE_PROVIDER && connection.mode === 'LIVE' && connection.credentialRef && connection.externalAccountRef && this.deps.netSuite) {
        const live = this.deps.netSuite;
        const token = await storedNetSuiteRefreshToken(live.secrets, connection.credentialRef);
        atProvider = `revoked at NetSuite: ${token && (await live.oauth.revoke(connection.externalAccountRef, token)) ? 'confirmed' : 'not confirmed'}`;
        await destroySecret(live.secrets, connection.credentialRef);
      }
      if (isCrm(connection.provider) && connection.mode === 'LIVE' && connection.credentialRef) {
        const live = connection.provider === HUBSPOT_PROVIDER ? this.deps.hubSpot : this.deps.salesforce;
        if (live) {
          const token = await storedCrmRefreshToken(live.secrets, connection.credentialRef);
          atProvider = `revoked at ${CRMS[connection.provider].label}: ${token && (await live.oauth.revoke(token)) ? 'confirmed' : 'not confirmed'}`;
          await destroySecret(live.secrets, connection.credentialRef);
        }
      }
      await verifiedSources.revoke(tx, connectionId, tenant.userId);
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'verified_source.revoked',
        targetType: 'connection',
        targetId: atProvider ? `${connectionId} · ${atProvider}` : connectionId,
        outcome: 'SUCCEEDED',
        requestId,
      });
    });
    return this.viewOne(tenant, dealId, connectionId);
  }

  async recordNda(
    tenant: TenantContext,
    dealId: string,
    body: RecordNdaBody,
    requestId: string,
  ): Promise<{ signedOn: string }> {
    await this.requireSellerParty(tenant, dealId, 'disclosure.nda_recorded', requestId);
    await withTenant(this.prisma, tenant, async (tx) => {
      const id = newId();
      await tx.pactNda.create({
        data: {
          id,
          organizationId: tenant.organizationId,
          dealId,
          signedOn: new Date(`${body.signedOn}T00:00:00Z`),
          recordedBy: tenant.userId,
        },
      });
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'disclosure.nda_recorded',
        targetType: 'pact_nda',
        targetId: id,
        outcome: 'SUCCEEDED',
        requestId,
      });
    });
    return { signedOn: body.signedOn };
  }

  /** The seller releases names and detail, all at once or by customer; withdrawing is a new row. */
  async release(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    body: DisclosureReleaseBody,
    requestId: string,
  ): Promise<{ releaseId: string }> {
    const { initiatedBy } = await this.requireSellerParty(tenant, dealId, 'disclosure.released', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      await this.verifiedConnection(tx, dealId, connectionId);
      const id = newId();
      // A seller-led sale releases to one bid at a time; a buyer-led pact has one buyer and names no bid.
      const bidId = body.scope === 'WITHDRAW' ? null : (body.bidId ?? null);
      if (body.scope !== 'WITHDRAW') {
        if (initiatedBy === 'SELLER' && !bidId) throw refused('BID_REQUIRED', 'On a sale, choose the bidder these names are released to.');
        if (initiatedBy !== 'SELLER' && bidId) throw refused('NO_BIDS', 'This pact has one buyer; a release names no bid.');
        if (bidId && !(await tx.bid.findFirst({ where: { id: bidId, dealId }, select: { id: true } }))) throw new NotFoundException();
        // The clean team (T-200h) is a buyer-led pact's; a sale's bidders have no deal lead to approve one yet.
        if (body.audience === 'CLEAN_TEAM' && initiatedBy === 'SELLER') throw refused('SELLER_LED_NOT_YET', 'The clean team runs on buyer-led pacts for now.');
      }
      if (body.scope === 'WITHDRAW') {
        const target = await tx.disclosureRelease.findFirst({
          where: { id: body.withdraws, dealId, connectionId, withdrawsId: null },
        });
        if (!target) throw new NotFoundException();
        await tx.disclosureRelease.create({
          data: {
            id,
            organizationId: tenant.organizationId,
            dealId,
            connectionId,
            audience: target.audience,
            scope: target.scope,
            recordKeys: target.recordKeys,
            withdrawsId: target.id,
            bidId: target.bidId,
            releasedBy: tenant.userId,
          },
        });
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: 'disclosure.withdrawn',
          targetType: 'disclosure_release',
          targetId: target.id,
          outcome: 'SUCCEEDED',
          requestId,
        });
      } else {
        const keys = body.scope === 'ALL' ? [] : [...new Set(body.customerKeys)];
        await tx.disclosureRelease.create({
          data: {
            id,
            organizationId: tenant.organizationId,
            dealId,
            connectionId,
            audience: body.audience,
            scope: body.scope,
            recordKeys: keys,
            bidId,
            releasedBy: tenant.userId,
          },
        });
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: 'disclosure.released',
          targetType: 'disclosure_release',
          targetId: `${id}${bidId ? ` · bid ${bidId}` : ''}${body.audience === 'CLEAN_TEAM' ? ' · clean team' : ''}`,
          outcome: 'SUCCEEDED',
          requestId,
        });
      }
      return { releaseId: id };
    });
  }

  // ---------------------------------------------------------------- both sides

  async list(
    tenant: TenantContext,
    dealId: string,
    requestId: string,
  ): Promise<VerifiedSourcesList> {
    const role = await this.access.require(tenant, dealId, (r) => r !== 'INVESTOR', {
      action: 'verified_source.listed',
      requestId,
    });
    const { ids, initiatedBy } = await withTenant(this.prisma, tenant, async (tx) => ({
      ids: (await verifiedSources.list(tx, dealId)).map((row) => row.id),
      initiatedBy: (await tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true } }))?.initiatedBy ?? 'BUYER',
    }));
    return {
      items: await Promise.all(ids.map((id) => this.viewOne(tenant, dealId, id))),
      liveConsent: this.deps.live != null,
      netSuiteLiveConsent: this.deps.netSuite != null,
      hubSpotLiveConsent: this.deps.hubSpot != null,
      salesforceLiveConsent: this.deps.salesforce != null,
      canManage: isSellerParty(role, initiatedBy),
    };
  }

  /**
   * What this caller may see of a verified ledger, at its stage. The seller's party sees its own data in
   * full, and the stage the buyer is at; the buyer side sees aggregates, then pseudonyms, then names the
   * seller released after the LOI. Every read is audited, and every read with names as unmasked.
   */
  async disclosure(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    query: { bidId?: string | undefined },
    requestId: string,
  ): Promise<VerifiedSourceDisclosureView> {
    const role = await this.access.require(
      tenant,
      dealId,
      (r) => r !== 'INVESTOR' && permissionsForDealRole(r).has('DEAL_READ'),
      { action: 'disclosure.viewed', requestId },
    );
    return withTenant(this.prisma, tenant, async (tx) => {
      const deal = await tx.deal.findFirst({
        where: { id: dealId },
        select: { initiatedBy: true },
      });
      if (!deal) throw new NotFoundException();
      const connection = await this.verifiedConnection(tx, dealId, connectionId);
      const sellerLed = deal.initiatedBy === 'SELLER';
      const seller = isSellerParty(role, deal.initiatedBy);
      // Whose view: a bidder sees its own bid's; the seller may preview a bid's; a buyer-led pact has one buyer.
      let bid: { id: string; firmName: string; ndaAcceptedAt: Date | null; status: string } | null = null;
      if (role === 'BIDDER') {
        const membership = await tx.dealMembership.findFirst({
          where: { dealId, userId: tenant.userId, status: 'ACTIVE', role: 'BIDDER' },
          select: { bidId: true },
        });
        bid = membership?.bidId ? await this.bidOf(tx, dealId, membership.bidId) : null;
        if (!bid) throw new ForbiddenException();
      } else if (seller && query.bidId) {
        if (!sellerLed) throw new NotFoundException();
        bid = await this.bidOf(tx, dealId, query.bidId);
        if (!bid) throw new NotFoundException();
      } else if (!seller && sellerLed) throw new ForbiddenException();
      const stage = await this.stageOf(tx, dealId, bid);
      const releases = await this.releasesOf(tx, dealId, connectionId, bid?.id ?? null);
      // An active clean-team member (T-200h) also reads CLEAN_TEAM releases; RLS hides them from everyone else.
      const cleanTeam = !seller && !sellerLed && (await this.isCleanTeamMember(tx, dealId));
      const records = await verifiedSources.records(tx, dealId, connectionId);
      // A ledger shows invoiced revenue; a CRM its won deals (T-200g), by the year of the close.
      const crm = isCrm(connection.provider);
      const invoices = records.filter((r) =>
        crm
          ? r.evidenceType === CRM_DEAL_EVIDENCE && r.canonical.won === 'true'
          : r.evidenceType === LEDGER_TRANSACTION_EVIDENCE && r.canonical.kind === 'INVOICE',
      );
      const key = this.pactKey(dealId, connectionId);
      const totals = new Map<string, { size: InstanceType<typeof D>; name: string | null }>();
      const byYear = new Map<string, InstanceType<typeof D>>();
      let total = new D(0);
      for (const invoice of invoices) {
        const amount = new D(invoice.canonical.amount ?? '0');
        total = total.plus(amount);
        const year = ((crm ? invoice.canonical.close_date : invoice.canonical.txn_date) ?? '').slice(0, 4);
        byYear.set(year, (byYear.get(year) ?? new D(0)).plus(amount));
        const customer = key(invoice.canonical.customer_ref ?? 'none');
        const entry = totals.get(customer) ?? {
          size: new D(0),
          name: invoice.canonical.customer_name ?? null,
        };
        totals.set(customer, { size: entry.size.plus(amount), name: entry.name });
      }
      const share = (value: InstanceType<typeof D>) =>
        total.isZero()
          ? '0'
          : value.dividedBy(total).toDecimalPlaces(4, D.ROUND_HALF_EVEN).toFixed();
      const ranked = [...totals].sort(([, a], [, b]) => b.size.comparedTo(a.size));
      const topShare = (n: number) =>
        share(ranked.slice(0, n).reduce((sum, [, c]) => sum.plus(c.size), new D(0)));
      const showDetail = seller ? !bid || stage !== 'TEASER' : stage !== 'TEASER';
      // Letters are stored at first disclosure to each counterparty, so a later pull never moves them (T-200b).
      // Nothing is stored before the counterparty sees detail: the order is fixed when detail is first shown.
      const letters = showDetail
        ? await verifiedSources.pseudonyms(
            tx,
            { organizationId: tenant.organizationId, dealId, connectionId, bidId: bid?.id ?? null },
            (existing) => assignPseudonyms(existing, ranked.map(([k, c]) => ({ key: k, size: c.size.toFixed() }))),
          )
        : new Map<string, string>();
      // Level 5 is derived from the current triangulation, never stored: a later mismatch or newer data takes it away.
      const triangulated = seller ? null : await this.currentTriangulation(tx, dealId, connectionId);
      // The seller previewing a bid sees what that bid sees; otherwise its own data in full.
      const asCounterparty = !seller || bid !== null;
      let unmasked = 0;
      let cleanTeamNamed = 0;
      const customers = showDetail
        ? ranked.slice(0, MAX_CUSTOMERS_SHOWN).map(([k, c]) => {
            const toBuyer = !asCounterparty || isNameReleased(stage, k, releases);
            const toCleanTeam = !toBuyer && cleanTeam && isNameReleased(stage, k, releases, 'CLEAN_TEAM');
            const named = toBuyer || toCleanTeam;
            if (named && !seller) unmasked += 1;
            if (toCleanTeam) cleanTeamNamed += 1;
            return {
              key: k,
              label: `Customer ${letters.get(k) ?? '?'}`,
              name: named ? c.name : null,
              share: share(c.size),
              revenue: c.size.toFixed(),
              cleanTeamOnly: toCleanTeam,
            };
          })
        : [];
      if (!seller)
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: unmasked > 0 ? 'disclosure.unmasked_read' : 'disclosure.viewed',
          targetType: 'connection',
          targetId: `${connectionId} · ${stage}${bid ? ` · bid ${bid.id}` : ''}${unmasked > 0 ? ` · ${unmasked} named` : ''}`,
          outcome: 'SUCCEEDED',
          requestId,
        });
      // Every read of clean-team detail is audited on its own, by the member who read it.
      if (cleanTeamNamed > 0)
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: 'clean_team.read',
          targetType: 'connection',
          targetId: `${connectionId} · ${cleanTeamNamed} named for the clean team`,
          outcome: 'SUCCEEDED',
          requestId,
        });
      const counterparties: DisclosureCounterparty[] = seller ? await this.counterpartiesOf(tx, dealId, sellerLed) : [];
      const releaseLog: DisclosureReleaseView[] = seller ? await this.releaseLog(tx, dealId, connectionId) : [];
      return {
        connectionId,
        stage,
        viewer: seller ? 'SELLER' : role === 'BIDDER' ? 'BIDDER' : 'BUYER',
        bidId: bid?.id ?? null,
        counterparties,
        releases: releaseLog,
        revoked: connection.revokedAt
          ? {
              on: connection.revokedAt.toISOString().slice(0, 10),
              label: `Connection revoked on ${connection.revokedAt.toISOString().slice(0, 10)}; data pulled before then`,
            }
          : null,
        trust: triangulated
          ? { level: 5, label: trustBadgeLabel(5, triangulated), triangulated: [triangulated] }
          : { level: 4, label: trustBadgeLabel(4), triangulated: [] },
        measure: crm ? 'CLOSED_WON' : 'INVOICED_REVENUE',
        revenueByYear: [...byYear]
          .filter(([year]) => year)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([year, amount]) => ({ year, amount: amount.toFixed() })),
        concentration: {
          customers: ranked.length,
          largest: topShare(1),
          top5: topShare(5),
          top10: topShare(10),
        },
        customers,
        customersShown: customers.length,
        cleanTeam: { member: cleanTeam },
      };
    });
  }

  // ---------------------------------------------------------------- the buyer side

  /** Runs the deterministic forensics over the full pulled data and drafts every FLAG, cited. */
  async runForensics(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    requestId: string,
  ): Promise<{ results: readonly ForensicResult[]; drafted: number; existing: number }> {
    const role = await this.access.require(tenant, dealId, 'DEAL_WRITE', {
      action: 'forensics.run',
      requestId,
    });
    if (isCounterpartyRole(role)) throw new ForbiddenException();
    const input = await withTenant(this.prisma, tenant, async (tx) => {
      const deal = await tx.deal.findFirst({
        where: { id: dealId },
        select: { initiatedBy: true, targetName: true },
      });
      if (!deal) throw new NotFoundException();
      const connection = await this.verifiedConnection(tx, dealId, connectionId);
      return {
        deal,
        connection,
        records: await verifiedSources.records(tx, dealId, connectionId),
        stripe: await this.stripeInvoiceLines(tx, dealId),
      };
    });
    const provider = input.connection.provider;
    if (isCrm(provider)) return this.runClosedWon(tenant, dealId, connectionId, provider, input.records, requestId);
    const ledger = ledgerOf(provider);
    const key = this.pactKey(dealId, connectionId);
    const companyRow = input.records.find((r) => r.evidenceType === LEDGER_COMPANY_EVIDENCE);
    if (!companyRow)
      throw refused('NOTHING_PULLED', 'Nothing has been pulled from this source yet.');
    const company: LedgerCompany = {
      companyName: companyRow.canonical.company_name ?? null,
      legalName: companyRow.canonical.legal_name ?? null,
      createdOn: companyRow.canonical.created_on ?? null,
      taxIdLast4: companyRow.canonical.tax_id_last4 ?? null,
      evidenceId: companyRow.id,
    };
    const transactions: LedgerTransaction[] = input.records.flatMap((r) => {
      const txnDate = r.canonical.txn_date;
      const amount = r.canonical.amount;
      if (r.evidenceType !== LEDGER_TRANSACTION_EVIDENCE || !txnDate || !amount) return [];
      return [
        {
          evidenceId: r.id,
          kind: (r.canonical.kind as LedgerTransaction['kind']) ?? 'INVOICE',
          recordId: r.sourceRecordId,
          docNumber: r.canonical.doc_number ?? null,
          customerKey: r.canonical.customer_ref ? key(r.canonical.customer_ref) : null,
          txnDate,
          createdAt: r.canonical.created_at ?? null,
          amount,
          voided: r.canonical.voided === 'true',
        },
      ];
    });
    const pullIds = [
      ...new Set(input.records.map((r) => r.providerPullId).filter((id): id is string => !!id)),
    ];
    const ledgerCurrency = mostCommon(
      input.records.flatMap((r) =>
        r.evidenceType === LEDGER_TRANSACTION_EVIDENCE && r.canonical.kind === 'INVOICE' && r.canonical.currency
          ? [r.canonical.currency.toUpperCase()]
          : [],
      ),
    );
    const results = [
      ...ledgerForensics({
        company,
        transactions,
        target: { names: [input.deal.targetName], taxIdLast4: null },
        pulledAt: this.now(),
        // Xero's invoice history and NetSuite's system notes are edit trails; QuickBooks offers none Pactlab has verified (ADR 0078 §8).
        auditLogAvailable:
          provider === QUICKBOOKS_PROVIDER
            ? QUICKBOOKS_AUDIT_LOG_AVAILABLE
            : input.records.some((r) => r.evidenceType === LEDGER_HISTORY_EVIDENCE),
      }).map((result) => ({ ...result, detail: inProvidersWords(provider, result.detail) })),
      this.revenueTriangulation(connectionId, ledger.label, transactions, input.stripe, ledgerCurrency),
    ];

    return this.draftAndStore(tenant, dealId, connectionId, { checks: ledger.label, readFrom: ledger.label }, results, pullIds, () => [], requestId);
  }

  // ---------------------------------------------------------------- internals

  /**
   * A CRM's checks (T-200g, ADR 0078 §3d): new customers' closed-won by quarter against their first invoices
   * in each ledger the pact has connected, through `triangulate`. Agreement is level 5 for both sources; a
   * mismatch is a −1 draft citing the deals and the invoices. Names match customers in memory only.
   */
  private async runClosedWon(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    provider: CrmProvider,
    records: Awaited<ReturnType<typeof verifiedSources.records>>,
    requestId: string,
  ): Promise<{ results: readonly ForensicResult[]; drafted: number; existing: number }> {
    const crm = CRMS[provider];
    const deals = records.flatMap((r) =>
      r.evidenceType === CRM_DEAL_EVIDENCE && r.canonical.won === 'true' && r.canonical.close_date && r.canonical.amount
        ? [{ evidenceId: r.id, customerName: r.canonical.customer_name ?? null, closeDate: r.canonical.close_date, amount: r.canonical.amount, currency: r.canonical.currency ?? null }]
        : [],
    );
    if (records.length === 0) throw refused('NOTHING_PULLED', 'Nothing has been pulled from this source yet.');
    const ledgers = await withTenant(this.prisma, tenant, async (tx) => {
      // bounded: the verified ledgers of one pact, at most MAX_LEDGERS_COMPARED.
      const rows = await tx.connection.findMany({
        where: { dealId, origin: 'VERIFIED_SOURCE', provider: { in: Object.keys(LEDGERS) } },
        orderBy: { createdAt: 'asc' },
        select: { id: true, provider: true },
        take: MAX_LEDGERS_COMPARED,
      });
      return Promise.all(rows.map(async (row) => ({ ...row, records: await verifiedSources.records(tx, dealId, row.id) })));
    });
    const outcomes = ledgers.map((ledger) => {
      const label = ledgerOf(ledger.provider).label;
      const invoices = ledger.records.flatMap((r) =>
        r.evidenceType === LEDGER_TRANSACTION_EVIDENCE && r.canonical.kind === 'INVOICE' && r.canonical.txn_date && r.canonical.amount
          ? [{ evidenceId: r.id, customerName: r.canonical.customer_name ?? null, txnDate: r.canonical.txn_date, amount: r.canonical.amount, currency: r.canonical.currency ?? null, voided: r.canonical.voided === 'true' }]
          : [],
      );
      const { result } = closedWonTriangulation({ crm: { system: crm.label, sourceKey: connectionId, deals }, ledger: { system: label, sourceKey: ledger.id, invoices }, asOf: this.now() });
      // Two ledgers of the same kind are two comparisons; the key names which.
      return { ledgerId: ledger.id, label, pullIds: ledger.records.map((r) => r.providerPullId), result: { ...result, key: `${result.key}:${ledger.id}` } };
    });
    const results: ForensicResult[] = outcomes.length
      ? outcomes.map((o) => o.result)
      : [
          {
            check: 'TRIANGULATION',
            version: FORENSICS_VERSION,
            key: `triangulation:${crm.label}:closed-won:no-ledger`,
            outcome: 'NOT_AVAILABLE',
            direction: 0,
            period: null,
            title: `Closed-won in ${crm.label} cannot be compared yet`,
            detail: 'No ledger is connected to this pact to compare closed-won against; the seller connects one from Verified sources.',
            figures: {},
            thresholds: {},
            evidenceIds: [],
          },
        ];
    // Were the won deals edited after the fact (T-200l)? HubSpot's history is read; Salesforce's is not yet, so those checks say NOT_AVAILABLE.
    results.push(
      ...dealEditChecks({
        system: crm.label,
        deals: records.flatMap((r) =>
          r.evidenceType === CRM_DEAL_EVIDENCE && r.canonical.record_id
            ? [{ evidenceId: r.id, recordId: r.canonical.record_id, won: r.canonical.won === 'true', stage: r.canonical.stage ?? null, closeDate: r.canonical.close_date ?? null, amount: r.canonical.amount ?? null, createdAt: r.canonical.created_at ?? null }]
            : [],
        ),
        history:
          provider === HUBSPOT_PROVIDER
            ? records.flatMap((r): CrmDealHistoryEntry[] => {
                const property = r.canonical.property;
                return r.evidenceType === CRM_DEAL_HISTORY_EVIDENCE && r.canonical.record_id && r.canonical.changed_at && (property === 'amount' || property === 'closedate' || property === 'dealstage')
                  ? [{ evidenceId: r.id, recordId: r.canonical.record_id, property, value: r.canonical.value ?? null, changedAt: r.canonical.changed_at }]
                  : [];
              })
            : null,
      }),
    );
    const pullIds = [...new Set([...records.map((r) => r.providerPullId), ...outcomes.flatMap((o) => o.pullIds)].filter((id): id is string => !!id))];
    const ledgerOfResult = new Map(outcomes.map((o) => [o.result.key, o]));
    const readFrom = outcomes.length ? `${crm.label} and ${[...new Set(outcomes.map((o) => o.label))].join(', ')}` : crm.label;
    return this.draftAndStore(tenant, dealId, connectionId, { checks: crm.label, readFrom }, results, pullIds, (result) => {
      const ledger = ledgerOfResult.get(result.key);
      return ledger ? [ledger.ledgerId] : [];
    }, requestId);
  }

  /**
   * Each FLAG becomes a cited buyer-side draft; every result is stored on the source it ran over (and on
   * the other side of a comparison), and the run is audited.
   */
  private async draftAndStore(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    labels: { readonly checks: string; readonly readFrom: string },
    results: readonly ForensicResult[],
    pullIds: readonly string[],
    alsoOn: (result: ForensicResult) => readonly string[],
    requestId: string,
  ): Promise<{ results: readonly ForensicResult[]; drafted: number; existing: number }> {
    // Each FLAG becomes a buyer-side evidence item a finding can cite, with lineage to the restricted records.
    const flags = results.filter((r) => r.outcome === 'FLAG');
    const evidenceIds = flags.length
      ? await this.recordResultEvidence(tenant, dealId, connectionId, labels.checks, flags, pullIds, requestId)
      : new Map<string, string>();
    const proposals: ProposedFinding[] = flags.flatMap((result) => {
      const evidenceItemId = evidenceIds.get(result.key);
      if (!evidenceItemId) return [];
      const direction =
        defaultDirectionFor(FORENSIC_RESULT_EVIDENCE_TYPE, SIGNALS[result.check]) ??
        result.direction;
      return [
        {
          domain: 'FINANCIAL',
          title: result.title.slice(0, 160),
          description: `${result.detail} ${
            result.check === 'TRIANGULATION' && result.title.includes(STRIPE_SYSTEM)
              ? `Ledger invoices read from ${labels.readFrom} server to server (level 4), against the pact's Stripe invoice lines, by calendar quarter.`
              : `Read from ${result.key.startsWith('deal-edits:') ? labels.checks : labels.readFrom} server to server (level 4: pulled from the system of record).`
          } A deterministic check (${result.version}); what it means is for a person to decide.`,
          severity: result.direction === -1 ? 'HIGH' : 'MEDIUM',
          confidence: 'HIGH',
          origin: 'HEURISTIC',
          fingerprint: `forensics:${connectionId}:${result.key}:${sha256Hex(JSON.stringify(result.figures)).slice(0, 16)}`,
          evidence: [
            {
              evidenceItemId,
              documentCitation: null,
              commitSha: null,
              toolName: 'pactlab-forensics',
              toolVersion: result.version,
              rulesetVersion: null,
              path: null,
              lineStart: null,
              lineEnd: null,
            },
          ],
          pricedRisk: null,
          direction: direction === 1 ? 0 : direction,
        } satisfies ProposedFinding,
      ];
    });
    const recorded = proposals.length
      ? await this.findings.recordProposals(
          tenant,
          dealId,
          proposals,
          { kind: 'SYSTEM', component: `forensics@${FORENSICS_VERSION}` },
          requestId,
        )
      : { created: [], existing: 0 };
    const byFingerprint = new Map(recorded.created.map((f) => [f.fingerprint, f.id]));
    await withTenant(this.prisma, tenant, async (tx) => {
      // bounded: one row per proposal of this run (at most one per check and period).
      const existing = proposals.length
        ? await tx.finding.findMany({
            where: { dealId, fingerprint: { in: proposals.map((p) => p.fingerprint) } },
            select: { id: true, fingerprint: true },
          })
        : [];
      for (const row of existing) if (row.fingerprint) byFingerprint.set(row.fingerprint, row.id);
      await tx.forensicResult.createMany({
        data: results.flatMap((result) => {
          const fingerprint = proposals.find((p) =>
            p.fingerprint.startsWith(`forensics:${connectionId}:${result.key}:`),
          )?.fingerprint;
          // A comparison between two sources is stored on each, so both show it.
          return [connectionId, ...alsoOn(result)].map((on) => ({
            id: newId(),
            organizationId: tenant.organizationId,
            dealId,
            connectionId: on,
            checkName: result.check,
            resultKey: result.key,
            engineVersion: result.version,
            outcome: result.outcome,
            direction: result.direction,
            period: result.period,
            title: result.title,
            detail: result.detail,
            figures: result.figures,
            thresholds: result.thresholds,
            evidenceIds: [],
            findingId: fingerprint ? (byFingerprint.get(fingerprint) ?? null) : null,
            runBy: tenant.userId,
          }));
        }),
      });
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'forensics.run',
        targetType: 'connection',
        targetId: `${connectionId} · ${flags.length} flagged`,
        outcome: 'SUCCEEDED',
        requestId,
      });
    });
    return { results, drafted: recorded.created.length, existing: recorded.existing };
  }

  private async runPull(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    requestId: string,
  ): Promise<void> {
    const { connection, runId } = await withTenant(this.prisma, tenant, async (tx) => {
      const found = await this.verifiedConnection(tx, dealId, connectionId);
      if (found.revokedAt)
        throw refused(
          'CONNECTION_REVOKED',
          `This connection was revoked on ${found.revokedAt.toISOString().slice(0, 10)}; data pulled before then stays as evidence.`,
        );
      const requested = await syncRuns.request(tx, {
        organizationId: tenant.organizationId,
        dealId,
        connectionId,
        connectorVersion: found.mode !== 'LIVE' ? sourceOf(found.provider).fixtureVersion : LIVE_VERSIONS[found.provider] ?? QUICKBOOKS_LIVE_VERSION,
        idempotencyKey: `verified-pull:${requestId}`,
        requestedBy: tenant.userId,
        correlationId: requestId,
      });
      return { connection: found, runId: requested.run.id };
    });
    const source = this.sourceFor(connection);
    await executeSyncRun(
      this.prisma,
      {
        organizationId: tenant.organizationId,
        dealId,
        requestedBy: tenant.userId,
        syncRunId: runId,
      },
      source,
      {
        notifySuccess: false,
        timeoutMs: 120_000,
        retainResponses: (responses) => this.retain(tenant, dealId, connectionId, runId, responses),
      },
    );
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'verified_source.pulled',
        targetType: 'sync_run',
        targetId: runId,
        outcome: 'SUCCEEDED',
        requestId,
      }),
    );
  }

  /** The synthetic company a fixture names, or the live company through the seller's stored grant (refreshed at pull time). */
  private sourceFor(connection: { provider: string; mode: string; config: unknown; credentialRef: string | null; externalAccountRef: string | null }): EvidenceSource {
    const company = (connection.config as { company?: unknown } | null)?.company;
    if (connection.provider === HUBSPOT_PROVIDER) {
      if (connection.mode === 'FIXTURE') {
        if (!isHubSpotFixturePortal(company)) throw refused('UNKNOWN_FIXTURE', 'Not a synthetic HubSpot portal.');
        return hubSpotSource(new HubSpotFixtureTransport(company, { now: this.now }));
      }
      const live = this.requireCrm(HUBSPOT_PROVIDER);
      if (!connection.credentialRef || !connection.externalAccountRef)
        throw refused('CONSENT_REQUIRED', 'The seller needs to connect HubSpot again.');
      return hubSpotSource(new HubSpotLiveTransport({
        portalId: connection.externalAccountRef,
        accessToken: crmAccessToken((token) => live.oauth.refresh(token), live.secrets, connection.credentialRef, () => this.now().getTime()),
        now: this.now,
        ...(live.fetch ? { fetch: live.fetch } : {}),
      }));
    }
    if (connection.provider === SALESFORCE_PROVIDER) {
      if (connection.mode === 'FIXTURE') {
        if (!isSalesforceFixtureOrg(company)) throw refused('UNKNOWN_FIXTURE', 'Not a synthetic Salesforce org.');
        return salesforceSource(new SalesforceFixtureTransport(company, { now: this.now }));
      }
      const live = this.requireCrm(SALESFORCE_PROVIDER);
      const config = (connection.config ?? {}) as { environment?: unknown; instanceUrl?: unknown };
      // A grant from the other login host (production against sandbox) cannot be refreshed here.
      if (!connection.credentialRef || !connection.externalAccountRef || typeof config.instanceUrl !== 'string' || config.environment !== live.oauth.environment)
        throw refused('CONSENT_REQUIRED', 'The seller needs to connect Salesforce again.');
      return salesforceSource(new SalesforceLiveTransport({
        orgId: connection.externalAccountRef,
        instanceUrl: config.instanceUrl,
        accessToken: crmAccessToken((token) => live.oauth.refresh(token), live.secrets, connection.credentialRef, () => this.now().getTime()),
        now: this.now,
        ...(live.fetch ? { fetch: live.fetch } : {}),
      }));
    }
    if (connection.provider === XERO_PROVIDER) {
      if (connection.mode !== 'FIXTURE' || !isXeroFixtureOrganisation(company))
        throw refused('UNKNOWN_FIXTURE', 'Not a synthetic Xero organisation.');
      return xeroSource(new XeroFixtureTransport(company, { now: this.now }));
    }
    if (connection.provider === NETSUITE_PROVIDER) {
      if (connection.mode === 'FIXTURE') {
        if (!isNetSuiteFixtureAccount(company)) throw refused('UNKNOWN_FIXTURE', 'Not a synthetic NetSuite account.');
        return netSuiteSource(new NetSuiteFixtureTransport(company, { now: this.now }));
      }
      const live = this.requireNetSuite();
      if (!connection.credentialRef || !connection.externalAccountRef)
        throw refused('CONSENT_REQUIRED', 'The seller needs to connect NetSuite again.');
      return netSuiteSource(new NetSuiteLiveTransport({
        accountId: connection.externalAccountRef,
        accessToken: netSuiteAccessToken(live.oauth, live.secrets, connection.credentialRef, connection.externalAccountRef, () => this.now().getTime()),
        now: this.now,
        ...(live.fetch ? { fetch: live.fetch } : {}),
      }));
    }
    if (connection.mode === 'FIXTURE') {
      if (!isQuickBooksFixtureCompany(company)) throw refused('UNKNOWN_FIXTURE', 'Not a synthetic QuickBooks company.');
      return quickBooksSource(new QuickBooksFixtureTransport(company, { now: this.now }));
    }
    const live = this.requireLive();
    if (!connection.credentialRef || !connection.externalAccountRef)
      throw refused('CONSENT_REQUIRED', 'The seller needs to connect QuickBooks again.');
    return quickBooksSource(new QuickBooksLiveTransport({
      realmId: connection.externalAccountRef,
      environment: live.quickBooks.environment,
      accessToken: quickBooksAccessToken(live.quickBooks, live.secrets, connection.credentialRef, () => this.now().getTime()),
      minorVersion: live.minorVersion,
      now: this.now,
      ...(live.fetch ? { fetch: live.fetch } : {}),
    }));
  }

  private requireLive() {
    const live = this.deps.live;
    if (!live)
      throw refused('LIVE_CONSENT_NOT_CONFIGURED', 'QuickBooks sign-in is not set up for this environment yet.');
    return live;
  }

  private requireNetSuite() {
    const live = this.deps.netSuite;
    if (!live)
      throw refused('LIVE_CONSENT_NOT_CONFIGURED', 'NetSuite sign-in is not set up for this environment yet.');
    return live;
  }

  private callbackUrl(): string {
    return `${this.requireLive().webOrigin.replace(/\/$/, '')}${QUICKBOOKS_CALLBACK_PATH}`;
  }

  private requireCrm(provider: typeof HUBSPOT_PROVIDER): LiveCrm<HubSpotOAuth>;
  private requireCrm(provider: typeof SALESFORCE_PROVIDER): LiveCrm<SalesforceOAuth>;
  private requireCrm(provider: CrmProvider): LiveCrm<HubSpotOAuth> | LiveCrm<SalesforceOAuth> {
    const live = provider === HUBSPOT_PROVIDER ? this.deps.hubSpot : this.deps.salesforce;
    if (!live)
      throw refused('LIVE_CONSENT_NOT_CONFIGURED', `${CRMS[provider].label} sign-in is not set up for this environment yet.`);
    return live;
  }

  private crmCallbackUrl(provider: CrmProvider): string {
    const live = provider === HUBSPOT_PROVIDER ? this.requireCrm(HUBSPOT_PROVIDER) : this.requireCrm(SALESFORCE_PROVIDER);
    return `${live.webOrigin.replace(/\/$/, '')}${provider === HUBSPOT_PROVIDER ? HUBSPOT_CALLBACK_PATH : SALESFORCE_CALLBACK_PATH}`;
  }

  private netSuiteCallbackUrl(): string {
    return `${this.requireNetSuite().webOrigin.replace(/\/$/, '')}${NETSUITE_CALLBACK_PATH}`;
  }

  /** A sign-in's PKCE verifier: only Pactlab, holding the secret, can derive it from the state's nonce. Each provider's is its own. */
  private pkceVerifier(secret: string, nonce: string, provider: 'netsuite' | 'salesforce'): string {
    return createHmac('sha384', secret).update(provider === 'netsuite' ? `verified-source-pkce:v1:${nonce}` : `verified-source-pkce:v1:${provider}:${nonce}`).digest('base64url');
  }

  private stateMac(payload: string, secret: string): string {
    return createHmac('sha256', secret).update(`verified-source-state:v2:${payload}`).digest('base64url');
  }

  private signState(state: ConsentState, secret: string): string {
    const payload = Buffer.from(JSON.stringify(state)).toString('base64url');
    return `${payload}.${this.stateMac(payload, secret)}`;
  }

  /** The state when its signature holds, it is for this provider and it has not expired; null otherwise (never a reason why). */
  private readState(text: string, provider: ConsentState['p'], secret: string): ConsentState | null {
    const [payload, signature, ...rest] = text.split('.');
    if (!payload || !signature || rest.length > 0) return null;
    const expected = Buffer.from(this.stateMac(payload, secret));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    let state: ConsentState;
    try {
      state = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as ConsentState;
    } catch {
      return null;
    }
    if (state.k !== 'VERIFIED_SOURCE' || state.p !== provider || typeof state.e !== 'number' || state.e < this.now().getTime()) return null;
    if (state.n !== undefined && (typeof state.n !== 'string' || !/^[A-Za-z0-9_-]{24}$/.test(state.n))) return null;
    if (typeof state.d !== 'string' || (state.v !== 'PACT' && state.v !== 'RINSE')) return null;
    return state;
  }

  /** The exact bodies, encrypted at rest under the pact's prefix. A store that cannot keep them leaves the key empty, shown on the provenance. */
  private async retain(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    runId: string,
    responses: readonly ProviderResponse[],
  ): Promise<Map<string, string>> {
    const keys = new Map<string, string>();
    for (const response of responses) {
      const objectKey = `${tenant.organizationId}/${dealId}/verified-source/${connectionId}/${runId}/${response.key}.json`;
      try {
        await this.deps.store.put(objectKey, new TextEncoder().encode(response.body), {
          contentType: 'application/json',
          sha256: response.sha256,
        });
        keys.set(response.key, objectKey);
      } catch {
        // handled: the provenance row shows "body not retained" (object key empty); the hash and pull are still recorded.
        break;
      }
    }
    return keys;
  }

  /** Forensic results as buyer-only evidence, through the sync engine, with DERIVED_FROM edges to the records. */
  private async recordResultEvidence(
    tenant: TenantContext,
    dealId: string,
    sourceConnectionId: string,
    ledgerLabel: string,
    flags: readonly ForensicResult[],
    pullIds: readonly string[],
    requestId: string,
  ): Promise<Map<string, string>> {
    const { checksConnectionId, runId } = await withTenant(this.prisma, tenant, async (tx) => {
      const found = await tx.connection.findFirst({
        where: {
          dealId,
          provider: VERIFIED_CHECKS_PROVIDER,
          config: { path: ['sourceConnectionId'], equals: sourceConnectionId },
        },
        select: { id: true },
      });
      const checks =
        found ??
        (await tx.connection.create({
          data: {
            organizationId: tenant.organizationId,
            dealId,
            provider: VERIFIED_CHECKS_PROVIDER,
            displayName: `Forensic checks on ${ledgerLabel} (verified source)`,
            mode: 'LIVE',
            credentialRef: null,
            config: { sourceConnectionId },
            evidenceVisibility: 'BUYER_ONLY',
            createdBy: tenant.userId,
          },
          select: { id: true },
        }));
      const requested = await syncRuns.request(tx, {
        organizationId: tenant.organizationId,
        dealId,
        connectionId: checks.id,
        connectorVersion: CHECKS_VERSION,
        idempotencyKey: `forensics:${requestId}`,
        requestedBy: tenant.userId,
        correlationId: requestId,
      });
      return { checksConnectionId: checks.id, runId: requested.run.id };
    });
    const records: NormalizedEvidence[] = flags.map((result) => {
      const canonical = {
        check: result.check,
        signal: SIGNALS[result.check],
        engine_version: result.version,
        period: result.period,
        title: result.title,
        detail: result.detail,
        figures: JSON.stringify(result.figures),
        thresholds: JSON.stringify(result.thresholds),
        source_connection_id: sourceConnectionId,
        source_trust_level: '4',
        compared_with: result.check === 'TRIANGULATION' ? STRIPE_PROVIDER : null,
        provider_pull_ids: pullIds.slice(0, 50).join(','),
      };
      return {
        evidenceType: FORENSIC_RESULT_EVIDENCE_TYPE,
        sourceSystem: 'pactlab-forensics',
        sourceRecordId: `${sourceConnectionId}:${result.key}`,
        observedAt: this.now().toISOString(),
        canonical,
        locator: {
          kind: 'provider_record',
          system: 'pactlab-forensics',
          site: sourceConnectionId,
          resource: result.check,
          id: result.key,
        },
        quote: JSON.stringify(canonical),
      };
    });
    await executeSyncRun(
      this.prisma,
      {
        organizationId: tenant.organizationId,
        dealId,
        requestedBy: tenant.userId,
        syncRunId: runId,
      },
      {
        provider: VERIFIED_CHECKS_PROVIDER,
        version: CHECKS_VERSION,
        pull: async () => ({ records, issues: [] }),
      },
      { notifySuccess: false },
    );
    return withTenant(this.prisma, tenant, async (tx) => {
      // void-ok: the rows this call just wrote, to cite them; nothing is read into a figure.
      const items = await tx.evidenceItem.findMany({
        where: {
          dealId,
          connectionId: checksConnectionId,
          sourceRecordId: { in: records.map((r) => r.sourceRecordId) },
        },
        orderBy: { id: 'desc' },
        select: { id: true, sourceRecordId: true },
        take: records.length * 10,
      });
      const ids = new Map<string, string>();
      for (const item of items) {
        const resultKey = item.sourceRecordId.slice(sourceConnectionId.length + 1);
        if (!ids.has(resultKey)) ids.set(resultKey, item.id);
      }
      for (const result of flags) {
        const from = ids.get(result.key);
        if (!from) continue;
        await tx.evidenceEdge.createMany({
          data: result.evidenceIds
            .slice(0, MAX_EDGES_PER_RESULT)
            .map((to) => ({
              organizationId: tenant.organizationId,
              dealId,
              fromEvidenceId: from,
              toEvidenceId: to,
              edgeType: 'DERIVED_FROM' as const,
              reason:
                result.check === 'TRIANGULATION'
                  ? 'Ledger ↔ Stripe triangulation: a record of a mismatched quarter'
                  : `Forensic check ${result.check} over the verified pull`,
            })),
          skipDuplicates: true,
        });
      }
      return ids;
    });
  }

  /** The pact's Stripe invoice lines, newest version of each, active imports only: the independent side of revenue. */
  private async stripeInvoiceLines(tx: Parameters<Parameters<typeof withTenant>[2]>[0], dealId: string) {
    const rows = await tx.evidenceItem.findMany({
      where: {
        dealId,
        evidenceType: INVOICE_LINE_EVIDENCE_TYPE,
        sourceSystem: { in: STRIPE_SOURCE_SYSTEMS },
        ...ACTIVE_EVIDENCE,
      },
      select: { id: true, connectionId: true, sourceRecordId: true, canonical: true },
      orderBy: { id: 'asc' },
      take: MAX_STRIPE_LINES + 1,
    });
    if (rows.length > MAX_STRIPE_LINES)
      throw refused('TOO_MANY_STRIPE_LINES', `More than ${MAX_STRIPE_LINES} Stripe invoice lines on this pact; triangulation cannot run on them yet.`);
    const latest = new Map<string, (typeof rows)[number]>();
    for (const row of rows) latest.set(`${row.connectionId}|${row.sourceRecordId}`, row);
    const lines = [...latest.values()].map((row) => {
      const canonical = (row.canonical ?? {}) as Record<string, string | null | undefined>;
      return {
        evidenceId: row.id,
        connectionId: row.connectionId,
        date: (canonical['created'] ?? canonical['period_start'] ?? '').slice(0, 10),
        amount: canonical['amount'] ?? '',
        currency: canonical['currency']?.toUpperCase() ?? null,
        status: canonical['invoice_status']?.toLowerCase() ?? null,
      };
    });
    return { lines, sourceKey: [...new Set(lines.map((l) => l.connectionId))].sort().join(',') };
  }

  /**
   * Ledger invoice revenue against the pact's Stripe invoice lines, by calendar quarter (ADR 0078 §3d):
   * a pass is level 5 on the disclosure view; a mismatch is a cited −1 draft. Only lines in the ledger's
   * currency are compared; lines Stripe never billed (void, draft) are left out, as voided invoices are.
   */
  private revenueTriangulation(
    connectionId: string,
    ledgerSystem: string,
    transactions: readonly LedgerTransaction[],
    stripe: { readonly lines: readonly { evidenceId: string; date: string; amount: string; currency: string | null; status: string | null }[]; readonly sourceKey: string },
    ledgerCurrency: string | null,
  ): ForensicResult {
    const ledger = quarterlyTotals(
      transactions
        .filter((t) => t.kind === 'INVOICE' && !t.voided)
        .map((t): DatedAmount => ({ date: t.txnDate, amount: t.amount, evidenceId: t.evidenceId })),
    );
    const billed = stripe.lines.filter((l) => !l.status || !UNBILLED_STATUSES.has(l.status));
    const comparable = billed.filter((l) => ledgerCurrency !== null && l.currency === ledgerCurrency);
    const other = billed.length - comparable.length;
    const right = quarterlyTotals(comparable.map((l): DatedAmount => ({ date: l.date, amount: l.amount, evidenceId: l.evidenceId })));
    const outcome = triangulate(
      { system: ledgerSystem, sourceKey: connectionId, figures: ledger.figures },
      { system: STRIPE_SYSTEM, sourceKey: stripe.sourceKey || 'none', figures: right.figures },
      undefined,
      'Revenue',
    );
    const notes = [
      other > 0 ? `${other} Stripe line${other === 1 ? '' : 's'} in another currency than the ledger's ${ledgerCurrency ?? '(unknown)'} were left out.` : '',
      right.skipped > 0 ? `${right.skipped} Stripe line${right.skipped === 1 ? '' : 's'} without a readable date or amount were left out.` : '',
    ].filter(Boolean);
    return notes.length ? { ...outcome.result, detail: `${outcome.result.detail} ${notes.join(' ')}` } : outcome.result;
  }

  /**
   * The basis of level 5 for a verified ledger: the newest triangulation, when it passed and nothing it
   * compared has changed since (a newer pull, newer Stripe lines, or a Stripe import withdrawn or restored). Null otherwise.
   */
  private async currentTriangulation(tx: Parameters<Parameters<typeof withTenant>[2]>[0], dealId: string, connectionId: string): Promise<string | null> {
    const latest = await tx.forensicResult.findFirst({
      where: { dealId, connectionId, checkName: 'TRIANGULATION' },
      orderBy: [{ runAt: 'desc' }, { id: 'desc' }],
      select: { outcome: true, title: true, runAt: true },
    });
    if (!latest || latest.outcome !== 'PASS') return null;
    const stripeLine = { evidenceType: INVOICE_LINE_EVIDENCE_TYPE, sourceSystem: { in: STRIPE_SOURCE_SYSTEMS } };
    const [newerPull, newerLines, withdrawnOrRestored] = await Promise.all([
      tx.syncRun.count({ where: { dealId, connectionId, status: 'SUCCEEDED', completedAt: { gt: latest.runAt } } }),
      // void-ok: staleness only; any Stripe line written after the run, withdrawn since or not, means the comparison is out of date.
      tx.evidenceItem.count({
        where: { dealId, ...stripeLine, createdAt: { gt: latest.runAt } },
      }),
      tx.evidenceVoid.count({
        where: { dealId, evidenceItem: stripeLine, OR: [{ voidedAt: { gt: latest.runAt } }, { restoredAt: { gt: latest.runAt } }] },
      }),
    ]);
    return newerPull + newerLines + withdrawnOrRestored === 0 ? latest.title : null;
  }

  private async requireSellerParty(
    tenant: TenantContext,
    dealId: string,
    action: string,
    requestId: string,
  ): Promise<{ initiatedBy: string }> {
    const role = await this.access.require(
      tenant,
      dealId,
      (r) => r !== 'INVESTOR' && r !== 'BIDDER',
      { action, requestId },
    );
    const deal = await withTenant(this.prisma, tenant, (tx) =>
      tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true } }),
    );
    if (!deal) throw new NotFoundException();
    if (!isSellerParty(role, deal.initiatedBy)) {
      await withTenant(this.prisma, tenant, (tx) =>
        appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action,
          targetType: 'deal',
          targetId: dealId,
          outcome: 'DENIED',
          requestId,
        }),
      );
      throw new ForbiddenException({
        code: 'SELLER_PARTY_ONLY',
        message: "Only the seller's side connects and releases its own systems.",
      });
    }
    return { initiatedBy: deal.initiatedBy };
  }

  private async verifiedConnection(
    tx: Parameters<Parameters<typeof withTenant>[2]>[0],
    dealId: string,
    connectionId: string,
  ) {
    const connection = await tx.connection.findFirst({
      where: { id: connectionId, dealId, origin: 'VERIFIED_SOURCE' },
    });
    if (!connection) throw new NotFoundException();
    return connection;
  }

  /**
   * The stage, derived from records, never typed. A buyer-led pact: the seller-recorded NDA and a
   * countersigned letter with running exclusivity. A seller-led sale, per bid: the bid's own NDA
   * acceptance, and LOI only for the bid the sale was awarded to (WON), while the pact's countersigned
   * letter keeps exclusivity running.
   */
  private async stageOf(
    tx: Parameters<Parameters<typeof withTenant>[2]>[0],
    dealId: string,
    bid: { ndaAcceptedAt: Date | null; status: string } | null,
  ): Promise<DisclosureStage> {
    const nda = bid
      ? null
      : await tx.pactNda.findFirst({
          where: { dealId },
          orderBy: { signedOn: 'asc' },
          select: { signedOn: true },
        });
    const loi = !bid || bid.status === 'WON'
      ? await tx.loiVersion.findFirst({
          where: { dealId, status: 'COUNTERSIGNED' },
          orderBy: { countersignedAt: 'desc' },
          select: { countersignedAt: true, exclusivityEndsAt: true },
        })
      : null;
    return disclosureStage({
      ndaAt: bid ? bid.ndaAcceptedAt : (nda?.signedOn ?? null),
      loiCountersignedAt: loi?.countersignedAt ?? null,
      exclusivityEndsAt: loi?.exclusivityEndsAt ?? null,
      now: this.now(),
    });
  }

  private async bidOf(tx: Parameters<Parameters<typeof withTenant>[2]>[0], dealId: string, bidId: string) {
    return tx.bid.findFirst({
      where: { id: bidId, dealId },
      select: { id: true, firmName: true, ndaAcceptedAt: true, status: true },
    });
  }

  /** The seller's list: each bid and its stage on a sale, else the pact's one buyer. */
  private async counterpartiesOf(
    tx: Parameters<Parameters<typeof withTenant>[2]>[0],
    dealId: string,
    sellerLed: boolean,
  ): Promise<DisclosureCounterparty[]> {
    if (!sellerLed) return [{ bidId: null, label: 'The buyer', stage: await this.stageOf(tx, dealId, null) }];
    // bounded: the bids on one sale, at most MAX_COUNTERPARTIES shown.
    const bids = await tx.bid.findMany({
      where: { dealId, status: { notIn: ['DECLINED', 'PASSED'] } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, firmName: true, ndaAcceptedAt: true, status: true },
      take: MAX_COUNTERPARTIES,
    });
    return Promise.all(bids.map(async (b) => ({ bidId: b.id, label: b.firmName, stage: await this.stageOf(tx, dealId, b) })));
  }

  private async releaseLog(
    tx: Parameters<Parameters<typeof withTenant>[2]>[0],
    dealId: string,
    connectionId: string,
  ): Promise<DisclosureReleaseView[]> {
    const rows = await tx.disclosureRelease.findMany({
      where: { dealId, connectionId },
      orderBy: { releasedAt: 'desc' },
      take: MAX_RELEASES_SHOWN,
    });
    const withdrawn = new Map(rows.filter((r) => r.withdrawsId).map((r) => [r.withdrawsId as string, r.releasedAt]));
    return rows
      .filter((r) => !r.withdrawsId)
      .map((r) => ({
        id: r.id,
        bidId: r.bidId,
        audience: r.audience === 'CLEAN_TEAM' ? 'CLEAN_TEAM' : 'BUYER',
        scope: r.scope === 'ALL' ? 'ALL' : 'RECORDS',
        customers: r.recordKeys.length,
        releasedAt: r.releasedAt.toISOString(),
        withdrawnAt: withdrawn.get(r.id)?.toISOString() ?? null,
      }));
  }

  private async releasesOf(
    tx: Parameters<Parameters<typeof withTenant>[2]>[0],
    dealId: string,
    connectionId: string,
    bidId: string | null,
  ): Promise<DisclosureRelease[]> {
    // bounded: a seller's releases on one source for one counterparty are a handful of rows (each names up to 500 customers).
    const rows = await tx.disclosureRelease.findMany({
      where: { dealId, connectionId, bidId },
      orderBy: { releasedAt: 'asc' },
    });
    const withdrawn = new Set(rows.filter((r) => r.withdrawsId).map((r) => r.withdrawsId));
    return rows
      .filter((r) => !r.withdrawsId)
      .map((r) => ({
        audience: r.audience as DisclosureRelease['audience'],
        scope:
          r.scope === 'ALL'
            ? { kind: 'ALL' as const }
            : { kind: 'RECORDS' as const, recordIds: r.recordKeys },
        withdrawnAt: withdrawn.has(r.id) ? r.releasedAt : null,
      }));
  }

  private async isCleanTeamMember(tx: Parameters<Parameters<typeof withTenant>[2]>[0], dealId: string): Promise<boolean> {
    const [row] = await tx.$queryRaw<{ member: boolean }[]>`SELECT app_is_clean_team_member(${dealId}::uuid) AS member`;
    return row?.member === true;
  }

  /** Opaque per-pact customer keys: an HMAC the provider's own ids cannot be read back from. */
  private pactKey(dealId: string, connectionId: string): (recordId: string) => string {
    const key = createHmac('sha256', this.deps.keySecret)
      .update(`pactlab-disclosure-1:${dealId}:${connectionId}`)
      .digest();
    return (recordId) => createHmac('sha256', key).update(recordId).digest('hex').slice(0, 24);
  }

  private async viewOne(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
  ): Promise<VerifiedSourceView> {
    return withTenant(this.prisma, tenant, async (tx) => {
      const connection = await this.verifiedConnection(tx, dealId, connectionId);
      const pulls = await verifiedSources.pulls(tx, dealId, connectionId, 5);
      const lastRun = await tx.syncRun.findFirst({
        where: { dealId, connectionId },
        orderBy: { createdAt: 'desc' },
        select: { status: true, recordsSeen: true, completedAt: true },
      });
      const revokedOn = connection.revokedAt?.toISOString().slice(0, 10) ?? null;
      return {
        id: connection.id,
        provider: connection.provider,
        displayName: connection.displayName,
        mode: connection.mode,
        connectedVia: (connection.connectedVia ?? 'PACT') as 'RINSE' | 'PACT',
        accountRef: connection.externalAccountRef ?? '',
        trustLevel: 4,
        trustLabel: trustBadgeLabel(4),
        status: revokedOn ? 'REVOKED' : 'ACTIVE',
        revokedLabel: revokedOn
          ? `Connection revoked on ${revokedOn}; data pulled before then`
          : null,
        lastPull: lastRun
          ? {
              status: lastRun.status,
              records: lastRun.recordsSeen,
              completedAt: lastRun.completedAt?.toISOString() ?? null,
            }
          : null,
        provenance: pulls.map((p) => ({
          endpoint: p.endpoint,
          pulledAt: p.pulledAt.toISOString(),
          requestId: p.requestId,
          httpStatus: p.httpStatus,
          bytes: p.bytes,
          sha256: p.responseSha256,
          bodyRetained: p.objectKey !== null,
        })),
      };
    });
  }
}

/** The most frequent value, or null when there is none; ties keep the first seen. */
function mostCommon(values: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: string | null = null;
  for (const [value, count] of counts) if (best === null || count > (counts.get(best) ?? 0)) best = value;
  return best;
}
