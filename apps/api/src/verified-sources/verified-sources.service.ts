import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  D,
  FORENSICS_VERSION,
  bankDeposits,
  bankTriangulations,
  ledgerForensics,
  type BankTransaction,
  type ForensicResult,
  type TriangulationOutcome,
  type LedgerCompany,
  type LedgerTransaction,
} from '@pactlab/calculations';
import {
  BANK_ACCOUNT_EVIDENCE,
  BANK_TRANSACTION_EVIDENCE,
  FORENSIC_RESULT_EVIDENCE_TYPE,
  INVOICE_LINE_EVIDENCE_TYPE,
  PLAID_FIXTURE_VERSION,
  PLAID_HISTORY_DAYS,
  PLAID_LIVE_VERSION,
  PLAID_PROVIDER,
  PlaidError,
  PlaidFixtureTransport,
  PlaidLiveTransport,
  STRIPE_PROVIDER,
  bankAccountKeyer,
  isPlaidFixtureBank,
  parseInvoiceLine,
  parsePlaidCredential,
  plaidFixtureAccountCount,
  plaidSource,
  type PlaidClient,
  LEDGER_COMPANY_EVIDENCE,
  LEDGER_TRANSACTION_EVIDENCE,
  QUICKBOOKS_AUDIT_LOG_AVAILABLE,
  QUICKBOOKS_FIXTURE_COMPANIES,
  QUICKBOOKS_PROVIDER,
  QUICKBOOKS_LIVE_VERSION,
  QuickBooksFixtureTransport,
  QuickBooksLiveTransport,
  QuickBooksOAuthError,
  defaultDirectionFor,
  destroySecret,
  quickBooksAccessToken,
  storedQuickBooksRefreshToken,
  type QuickBooksOAuth,
  type SecretStore,
  isQuickBooksFixtureCompany,
  quickBooksSource,
} from '@pactlab/connectors';
import type {
  BankLinkStart,
  CompleteBankLinkBody,
  ConnectBankBody,
  StartBankLinkBody,
  TriangulationRun,
  TriangulationView,
  ConnectQuickBooksBody,
  DisclosureCounterparty,
  DisclosureReleaseBody,
  DisclosureReleaseView,
  QuickBooksCallbackBody,
  QuickBooksConsentResult,
  QuickBooksConsentStart,
  RecordNdaBody,
  StartQuickBooksConsentBody,
  VerifiedSourceDisclosureView,
  VerifiedSourcesList,
  VerifiedSourceView,
} from '@pactlab/contracts';
import {
  ACTIVE_EVIDENCE,
  appendAuditEvent,
  executeSyncRun,
  sha256Hex,
  syncRuns,
  verifiedSources,
  withTenant,
  type PrismaClient,
  type VerifiedRecord,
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
  type NormalizedEvidence,
  type ProposedFinding,
  type ProviderResponse,
  type TenantContext,
} from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { PactEndHooks, type PactEndReason } from '../deals/pact-end';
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
   * The bank feed through Plaid (T-200d): Pactlab's Plaid client and the credential store each Item's access
   * token lives in. Absent, only the synthetic banks connect. Turned on only with Kumar's cost approval recorded.
   */
  readonly plaid?: {
    readonly client: PlaidClient;
    readonly secrets: SecretStore;
  } | null;
}

/** Intuit's one registered callback for every verified-source sign-in. */
export const QUICKBOOKS_CALLBACK_PATH = '/settings/verified-sources/quickbooks/callback';
const STATE_TTL_MS = 10 * 60_000;

/** The signed OAuth state of a verified-source sign-in: who, which pact, how, until when (ADR 0038 v2 format, kind VERIFIED_SOURCE). */
interface ConsentState {
  readonly k: 'VERIFIED_SOURCE';
  readonly p: 'quickbooks';
  readonly o: string;
  readonly u: string;
  readonly d: string;
  readonly v: 'RINSE' | 'PACT';
  readonly e: number;
}

/** The buyer-side connection that holds forensic results as evidence a finding can cite. */
export const VERIFIED_CHECKS_PROVIDER = 'verified-checks';
const CHECKS_VERSION = 'verified-checks-1';
const MAX_CUSTOMERS_SHOWN = 25;
const MAX_EDGES_PER_RESULT = 25;
const MAX_COUNTERPARTIES = 50;
const MAX_RELEASES_SHOWN = 50;
/** Stripe invoice lines read for the Stripe ↔ bank comparison. */
const MAX_STRIPE_LINES = 100_000;
const SOURCE_LABELS: Record<string, string> = { [QUICKBOOKS_PROVIDER]: 'QuickBooks Online', [PLAID_PROVIDER]: 'the bank feed (Plaid)' };
const sourceLabel = (provider: string) => SOURCE_LABELS[provider] ?? provider;
/** The latest triangulations that make a figure level 5, by key. */
const LEDGER_BANK_KEY = 'triangulation:ledger-bank';
const STRIPE_BANK_KEY = 'triangulation:stripe-bank';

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

const refused = (code: string, message: string) =>
  new UnprocessableEntityException({ code, message });

/** Evidence is versioned: the newest row of each record (UUIDv7 ids grow with time). */
function latestVersions<T extends { readonly id: string; readonly sourceRecordId: string }>(rows: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const row of rows) {
    const seen = latest.get(row.sourceRecordId);
    if (!seen || seen.id < row.id) latest.set(row.sourceRecordId, row);
  }
  return [...latest.values()];
}

/** The newest result of each comparison (rows arrive newest first). */
function latestTriangulations<T extends { readonly connectionId: string; readonly resultKey: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = `${row.connectionId}|${row.resultKey}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Whether a view is shaped for a counterparty: anyone but the seller, or the seller previewing a bid. */
const asCounterpartyOf = (seller: boolean, bid: unknown) => !seller || bid !== null;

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
export class VerifiedSourcesService implements OnModuleInit {
  private readonly now: () => Date;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(FindingsService) private readonly findings: FindingsService,
    @Inject(VERIFIED_SOURCE_DEPENDENCIES) private readonly deps: VerifiedSourceDependencies,
    @Optional() @Inject(PactEndHooks) private readonly pactEnd?: PactEndHooks,
  ) {
    this.now = deps.now ?? (() => new Date());
  }

  /** A pact that closes, is withdrawn or deleted stops its bank feeds at Plaid (Kumar's guard, 2026-11-29). */
  onModuleInit(): void {
    this.pactEnd?.register((tenant, dealId, reason, requestId) => this.disconnectBankFeeds(tenant, dealId, reason, requestId));
  }

  // ---------------------------------------------------------------- the bank feed (T-200d)

  /** A synthetic bank (fixture): connected and pulled at once, within the pact's cap on bank accounts. */
  async connectBank(tenant: TenantContext, dealId: string, body: ConnectBankBody, requestId: string): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    if (!isPlaidFixtureBank(body.bank)) throw refused('UNKNOWN_FIXTURE', 'Not a synthetic bank.');
    const transport = new PlaidFixtureTransport(body.bank, { now: this.now });
    const accounts = plaidFixtureAccountCount(body.bank);
    const connection = await withTenant(this.prisma, tenant, async (tx) => {
      const existing = (await verifiedSources.list(tx, dealId)).find((row) => row.provider === PLAID_PROVIDER && row.externalAccountRef === transport.itemRef && row.revokedAt === null);
      if (existing) return existing;
      await this.requireUnderCap(tx, tenant, dealId, accounts, requestId);
      const created = await verifiedSources.create(tx, {
        organizationId: tenant.organizationId,
        dealId,
        provider: PLAID_PROVIDER,
        displayName: 'Bank feed through Plaid (verified source)',
        mode: 'FIXTURE',
        credentialRef: null,
        config: { bank: body.bank, accounts: String(accounts) },
        externalAccountRef: transport.itemRef,
        connectedVia: body.via,
        rinseBindingId: null,
        createdBy: tenant.userId,
      });
      await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'verified_source.connected', targetType: 'connection', targetId: `${created.id} · plaid · ${accounts} account(s)`, outcome: 'SUCCEEDED', requestId });
      return created;
    });
    await this.runPull(tenant, dealId, connection.id, requestId);
    return this.viewOne(tenant, dealId, connection.id);
  }

  /** The seller's own bank: Plaid's Link token for the seller's browser (Transactions and Identity, never Auth). */
  async startBankLink(tenant: TenantContext, dealId: string, body: StartBankLinkBody, requestId: string): Promise<BankLinkStart> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connect_started', requestId);
    const plaid = this.requirePlaid();
    // A pact already at its cap is told before the seller signs in at their bank, never after.
    await withTenant(this.prisma, tenant, (tx) => this.requireUnderCap(tx, tenant, dealId, 1, requestId));
    let started: { linkToken: string; expiration: string | null };
    try {
      started = await plaid.client.createLinkToken({ clientUserId: tenant.userId, language: 'en', days: PLAID_HISTORY_DAYS });
    } catch {
      throw refused('PLAID_UNAVAILABLE', 'Plaid could not be reached. Nothing changed; try again in a minute.');
    }
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'verified_source.connect_started', targetType: 'deal', targetId: `${dealId} · plaid · ${body.via}`, outcome: 'SUCCEEDED', requestId }),
    );
    return { linkToken: started.linkToken, expiresAt: started.expiration };
  }

  /**
   * The seller finished Link in their browser: the public token is exchanged server side, the accounts are
   * counted against the pact's cap (over it, the Item is removed at Plaid at once and nothing is kept), the
   * access token goes only to the credential store, and the first pull runs.
   */
  async completeBankLink(tenant: TenantContext, dealId: string, body: CompleteBankLinkBody, requestId: string): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.connected', requestId);
    const plaid = this.requirePlaid();
    let item: { accessToken: string; itemId: string };
    try {
      item = await plaid.client.exchangePublicToken(body.publicToken);
    } catch {
      throw refused('PLAID_UNAVAILABLE', 'Plaid did not accept this bank sign-in. Connect the bank again.');
    }
    let accounts: number;
    try {
      const identity = await plaid.client.identity(item.accessToken);
      accounts = ((JSON.parse(identity.body) as { accounts?: unknown[] }).accounts ?? []).length;
    } catch {
      const removed = await plaid.client.removeItem(item.accessToken);
      await this.auditRemoval(tenant, dealId, item.itemId, 'failed', removed, requestId);
      throw refused('PLAID_UNAVAILABLE', 'Plaid could not list the bank accounts. Nothing was kept; connect the bank again.');
    }
    try {
      await withTenant(this.prisma, tenant, (tx) => this.requireUnderCap(tx, tenant, dealId, accounts, requestId));
    } catch (error) {
      // Over the cap: the Item is removed at Plaid straight away, so nothing keeps billing.
      const removed = await plaid.client.removeItem(item.accessToken);
      await this.auditRemoval(tenant, dealId, item.itemId, 'over the cap', removed, requestId);
      throw error;
    }
    const connectionId = newId();
    const credentialRef = `secretref:${tenant.organizationId}/${dealId}/verified-source/${connectionId}`;
    await plaid.secrets.put(credentialRef, JSON.stringify(item));
    try {
      await withTenant(this.prisma, tenant, async (tx) => {
        await verifiedSources.create(tx, {
          id: connectionId,
          organizationId: tenant.organizationId,
          dealId,
          provider: PLAID_PROVIDER,
          displayName: 'Bank feed through Plaid (verified source)',
          mode: 'LIVE',
          credentialRef,
          config: { environment: plaid.client.environment, accounts: String(accounts) },
          externalAccountRef: item.itemId,
          connectedVia: body.via,
          rinseBindingId: null,
          createdBy: tenant.userId,
        });
        await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'verified_source.connected', targetType: 'connection', targetId: `${connectionId} · plaid · ${accounts} account(s)`, outcome: 'SUCCEEDED', requestId });
      });
    } catch (error) {
      // handled: the Item is removed at Plaid and the token destroyed, so nothing usable or billable is left; the error reaches the seller's page.
      await plaid.client.removeItem(item.accessToken).catch(() => false);
      // handled: the token was just written; a store that cannot delete it leaves an unused secret, never a live connection.
      await destroySecret(plaid.secrets, credentialRef).catch(() => undefined);
      throw error;
    }
    try {
      await this.runPull(tenant, dealId, connectionId, requestId);
    } catch {
      // handled: the connection exists and the pull's failure is on its sync run, shown on the Sources page with Pull again.
    }
    return this.viewOne(tenant, dealId, connectionId);
  }

  /** Every bank feed of a pact that ended: removed at Plaid, its token destroyed, the connection revoked. Data pulled before stays. */
  async disconnectBankFeeds(tenant: TenantContext, dealId: string, reason: PactEndReason, requestId: string): Promise<void> {
    const feeds = await withTenant(this.prisma, tenant, async (tx) => (await verifiedSources.list(tx, dealId)).filter((row) => row.provider === PLAID_PROVIDER && row.revokedAt === null));
    for (const feed of feeds) {
      const plaid = await this.removeAtPlaid(feed);
      await withTenant(this.prisma, tenant, async (tx) => {
        await verifiedSources.revoke(tx, feed.id, tenant.userId);
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: 'verified_source.revoked',
          targetType: 'connection',
          targetId: `${feed.id} · pact ${reason.toLowerCase()}${plaid ? ` · removed at Plaid: ${plaid}` : ''}`,
          outcome: plaid === 'not confirmed' ? 'FAILED' : 'SUCCEEDED',
          requestId,
        });
      });
    }
  }

  /**
   * The buyer side compares the bank with the ledger and with Stripe (ADR 0078 §3d), by complete quarter.
   * A pass makes the figures it covers level 5 while it is the latest result; a mismatch is a cited −1 draft.
   */
  async runTriangulation(tenant: TenantContext, dealId: string, requestId: string): Promise<TriangulationRun> {
    const role = await this.access.require(tenant, dealId, 'DEAL_WRITE', { action: 'triangulation.run', requestId });
    if (isCounterpartyRole(role)) throw new ForbiddenException();
    const key = this.pactKey(dealId, 'triangulation');
    const input = await withTenant(this.prisma, tenant, async (tx) => {
      const sources = await verifiedSources.list(tx, dealId);
      const banks = sources.filter((row) => row.provider === PLAID_PROVIDER);
      const ledger = [...sources].reverse().find((row) => row.provider === QUICKBOOKS_PROVIDER && row.revokedAt === null) ?? [...sources].reverse().find((row) => row.provider === QUICKBOOKS_PROVIDER) ?? null;
      const bankRecords = (await Promise.all(banks.map((b) => verifiedSources.records(tx, dealId, b.id)))).flat();
      const ledgerRecords = ledger ? await verifiedSources.records(tx, dealId, ledger.id) : [];
      const stripe = await tx.evidenceItem.findMany({
        where: { dealId, evidenceType: INVOICE_LINE_EVIDENCE_TYPE, connection: { provider: STRIPE_PROVIDER }, ...ACTIVE_EVIDENCE },
        select: { id: true, connectionId: true, sourceRecordId: true, canonical: true },
        orderBy: { id: 'asc' },
        take: MAX_STRIPE_LINES,
      });
      return { banks, ledger, bankRecords: latestVersions(bankRecords), ledgerRecords: latestVersions(ledgerRecords), stripe };
    });
    const bank: BankTransaction[] = input.bankRecords.flatMap((r) => {
      const c = r.canonical;
      if (r.evidenceType !== BANK_TRANSACTION_EVIDENCE || !c.date || !c.amount || (c.direction !== 'IN' && c.direction !== 'OUT')) return [];
      return [{ evidenceId: r.id, accountKey: c.account_key ?? '', direction: c.direction, amount: c.amount, date: c.date, counterparty: c.counterparty ?? null }];
    });
    const stripeLines = latestVersions(input.stripe.map((row) => ({ ...row, id: row.id, sourceRecordId: `${row.connectionId}:${row.sourceRecordId}` }))).flatMap((row) => {
      const line = parseInvoiceLine(row.canonical as Record<string, string | null>);
      const date = line?.periodStart ?? null;
      if (!line?.amount || !date || (line.status && !['paid', 'PAID'].includes(line.status))) return [];
      return [{ evidenceId: row.id, amount: line.amount, date }];
    });
    const outcome = bankTriangulations({
      ledger: input.ledger ? { system: 'QuickBooks Online', sourceKey: `${QUICKBOOKS_PROVIDER}:${input.ledger.id}`, transactions: this.ledgerTransactions(input.ledgerRecords, key) } : null,
      bank: { system: 'Plaid', sourceKey: PLAID_PROVIDER, transactions: bank },
      stripe: stripeLines.length ? { system: 'Stripe', sourceKey: STRIPE_PROVIDER, lines: stripeLines } : null,
    });
    const [firstBank] = input.banks;
    if (!firstBank) throw refused('NO_BANK_FEED', 'Connect the seller\'s bank first: there is nothing to compare with.');
    const bankConnectionId = firstBank.id;
    const runs: { connectionId: string; outcome: TriangulationOutcome; label: string }[] = [];
    if (outcome.ledgerBank && input.ledger) runs.push({ connectionId: input.ledger.id, outcome: outcome.ledgerBank, label: 'QuickBooks Online and the bank feed (Plaid)' });
    if (outcome.stripeBank) runs.push({ connectionId: bankConnectionId, outcome: outcome.stripeBank, label: 'Stripe and the bank feed (Plaid)' });
    let drafted = 0;
    let existing = 0;
    const pullIds = [...new Set([...input.bankRecords, ...input.ledgerRecords].map((r) => r.providerPullId).filter((id): id is string => !!id))];
    for (const run of runs) {
      const recorded = await this.recordResults(tenant, dealId, run.connectionId, [run.outcome.result], pullIds, run.label, requestId);
      drafted += recorded.drafted;
      existing += recorded.existing;
    }
    return {
      results: runs.map(({ outcome: o }): TriangulationView => ({ key: o.result.key, outcome: o.result.outcome, title: o.result.title, detail: o.result.detail, period: o.result.period, periods: o.periods })),
      drafted,
      existing,
    };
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
    const realmId = QUICKBOOKS_FIXTURE_COMPANIES[body.company].realmId;
    const connection = await withTenant(this.prisma, tenant, async (tx) => {
      const existing = (await verifiedSources.list(tx, dealId)).find(
        (row) =>
          row.provider === QUICKBOOKS_PROVIDER &&
          row.externalAccountRef === realmId &&
          row.revokedAt === null,
      );
      if (existing) return existing;
      const created = await verifiedSources.create(tx, {
        organizationId: tenant.organizationId,
        dealId,
        provider: QUICKBOOKS_PROVIDER,
        displayName: 'QuickBooks Online (verified source)',
        mode: 'FIXTURE',
        credentialRef: null,
        config: { company: body.company },
        externalAccountRef: realmId,
        connectedVia: body.via,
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
    const state = this.signState({ k: 'VERIFIED_SOURCE', p: 'quickbooks', o: tenant.organizationId, u: tenant.userId, d: dealId, v: body.via, e: expires });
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
    const state = this.readState(body.state);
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
    const existing = await withTenant(this.prisma, tenant, async (tx) =>
      (await verifiedSources.list(tx, dealId)).find(
        (row) => row.provider === QUICKBOOKS_PROVIDER && row.mode === 'LIVE' && row.externalAccountRef === body.realmId && row.revokedAt === null,
      ) ?? null,
    );
    const connectionId = existing?.id ?? newId();
    const credentialRef = existing?.credentialRef ?? `secretref:${tenant.organizationId}/${dealId}/verified-source/${connectionId}`;
    await live.secrets.put(credentialRef, JSON.stringify(tokens));
    if (!existing) {
      try {
        await withTenant(this.prisma, tenant, async (tx) => {
          await verifiedSources.create(tx, {
            id: connectionId,
            organizationId: tenant.organizationId,
            dealId,
            provider: QUICKBOOKS_PROVIDER,
            displayName: 'QuickBooks Online (verified source)',
            mode: 'LIVE',
            credentialRef,
            config: { environment: live.quickBooks.environment },
            externalAccountRef: body.realmId,
            connectedVia: state.v,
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
        await destroySecret(live.secrets, credentialRef).catch(() => undefined);
        throw error;
      }
    }
    try {
      await this.runPull(tenant, dealId, connectionId, requestId);
    } catch {
      // handled: the connection exists and the pull's failure is on its sync run, shown on the Sources page with Pull again.
    }
    return { dealId, connectionId };
  }

  async pull(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    await this.requireSellerParty(tenant, dealId, 'verified_source.pulled', requestId);
    await this.runPull(tenant, dealId, connectionId, requestId);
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
      // A bank feed's Item is removed at Plaid (its monthly billing stops) and its token destroyed.
      if (connection.provider === PLAID_PROVIDER) {
        const plaid = await this.removeAtPlaid(connection);
        await verifiedSources.revoke(tx, connectionId, tenant.userId);
        await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'verified_source.revoked', targetType: 'connection', targetId: plaid ? `${connectionId} · removed at Plaid: ${plaid}` : connectionId, outcome: 'SUCCEEDED', requestId });
        return;
      }
      // A live grant is revoked at Intuit and its stored credential destroyed; a fixture holds none.
      let intuit: 'confirmed' | 'not confirmed' | null = null;
      if (connection.mode === 'LIVE' && connection.credentialRef && this.deps.live) {
        const live = this.deps.live;
        const token = await storedQuickBooksRefreshToken(live.secrets, connection.credentialRef);
        intuit = token && (await live.quickBooks.revoke(token)) ? 'confirmed' : 'not confirmed';
        await destroySecret(live.secrets, connection.credentialRef);
      }
      await verifiedSources.revoke(tx, connectionId, tenant.userId);
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'verified_source.revoked',
        targetType: 'connection',
        targetId: intuit ? `${connectionId} · revoked at Intuit: ${intuit}` : connectionId,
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
            audience: 'BUYER',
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
          targetId: bidId ? `${id} · bid ${bidId}` : id,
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
    const { ids, initiatedBy, cap, inUse } = await withTenant(this.prisma, tenant, async (tx) => ({
      ids: (await verifiedSources.list(tx, dealId)).map((row) => row.id),
      initiatedBy: (await tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true } }))?.initiatedBy ?? 'BUYER',
      cap: await verifiedSources.bankAccountCap(tx, tenant.organizationId),
      inUse: await this.bankAccountsInUse(tx, dealId),
    }));
    return {
      items: await Promise.all(ids.map((id) => this.viewOne(tenant, dealId, id))),
      liveConsent: this.deps.live != null,
      canManage: isSellerParty(role, initiatedBy),
      bankLink: this.deps.plaid != null,
      bankAccountCap: cap,
      bankAccountsConnected: inUse,
      canTriangulate: !isCounterpartyRole(role) && permissionsForDealRole(role).has('DEAL_WRITE'),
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
      const records = await verifiedSources.records(tx, dealId, connectionId);
      const invoices = records.filter(
        (r) => r.evidenceType === LEDGER_TRANSACTION_EVIDENCE && r.canonical.kind === 'INVOICE',
      );
      const key = this.pactKey(dealId, connectionId);
      const totals = new Map<string, { size: InstanceType<typeof D>; name: string | null }>();
      const byYear = new Map<string, InstanceType<typeof D>>();
      let total = new D(0);
      for (const invoice of invoices) {
        const amount = new D(invoice.canonical.amount ?? '0');
        total = total.plus(amount);
        const year = (invoice.canonical.txn_date ?? '').slice(0, 4);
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
      // Level 5 while the latest comparison with an independent system agrees; a later mismatch takes it away.
      const isBank = connection.provider === PLAID_PROVIDER;
      const checks = seller
        ? []
        : latestTriangulations(
            // bounded: the latest comparisons on this pact (a handful of pairs, each run a few times).
            await tx.forensicResult.findMany({
              where: { dealId, checkName: 'TRIANGULATION' },
              orderBy: [{ runAt: 'desc' }, { id: 'desc' }],
              select: { connectionId: true, resultKey: true, outcome: true, title: true },
              take: 50,
            }),
          ).filter((c) => c.outcome === 'PASS' && (isBank ? c.resultKey === LEDGER_BANK_KEY || c.resultKey === STRIPE_BANK_KEY : c.connectionId === connectionId));
      const bankView = isBank ? this.bankView(records, stage, asCounterpartyOf(seller, bid)) : null;
      // The seller previewing a bid sees what that bid sees; otherwise its own data in full.
      const asCounterparty = !seller || bid !== null;
      let unmasked = 0;
      const customers = showDetail
        ? ranked.slice(0, MAX_CUSTOMERS_SHOWN).map(([k, c]) => {
            const named = !asCounterparty || isNameReleased(stage, k, releases);
            if (named && !seller) unmasked += 1;
            return {
              key: k,
              label: `Customer ${letters.get(k) ?? '?'}`,
              name: named ? c.name : null,
              share: share(c.size),
              revenue: c.size.toFixed(),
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
        kind: isBank ? 'BANK' : 'LEDGER',
        trust: checks[0]
          ? { level: 5, label: trustBadgeLabel(5, checks[0].title), triangulated: checks.map((c) => c.title) }
          : { level: 4, label: trustBadgeLabel(4), triangulated: [] },
        bank: bankView,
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
      };
    });
  }

  // ---------------------------------------------------------------- the buyer side

  /** Runs the deterministic forensics over the full pulled ledger and drafts every FLAG, cited. */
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
      return { deal, connection, records: latestVersions(await verifiedSources.records(tx, dealId, connectionId)) };
    });
    // A bank feed is checked against the ledger and Stripe (triangulate), not with the ledger's own forensics.
    if (input.connection.provider !== QUICKBOOKS_PROVIDER)
      throw refused('NOT_A_LEDGER', 'Ledger checks run on a connected ledger; compare the bank feed with Compare instead.');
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
    const pullIds = [
      ...new Set(input.records.map((r) => r.providerPullId).filter((id): id is string => !!id)),
    ];
    const results = ledgerForensics({
      company,
      transactions: this.ledgerTransactions(input.records, key),
      target: { names: [input.deal.targetName], taxIdLast4: null },
      pulledAt: this.now(),
      auditLogAvailable: QUICKBOOKS_AUDIT_LOG_AVAILABLE,
    });
    const recorded = await this.recordResults(tenant, dealId, connectionId, results, pullIds, sourceLabel(QUICKBOOKS_PROVIDER), requestId);
    return { results, drafted: recorded.drafted, existing: recorded.existing };
  }

  /** A verified ledger's transactions as the forensics read them, customers by their opaque per-pact key. */
  private ledgerTransactions(records: readonly VerifiedRecord[], key: (recordId: string) => string): LedgerTransaction[] {
    return records.flatMap((r) => {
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
  }

  /**
   * Stores every result of a run and drafts each FLAG as a cited finding. A FLAG first becomes buyer-side
   * evidence (with lineage to the restricted records) so the draft has something the buyer can open.
   */
  private async recordResults(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    results: readonly ForensicResult[],
    pullIds: readonly string[],
    label: string,
    requestId: string,
  ): Promise<{ drafted: number; existing: number }> {
    const flags = results.filter((r) => r.outcome === 'FLAG');
    const evidenceIds = flags.length
      ? await this.recordResultEvidence(tenant, dealId, connectionId, flags, pullIds, label, requestId)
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
          description: `${result.detail} Read from ${label} server to server (level 4: pulled from the system of record). A deterministic check (${FORENSICS_VERSION}); what it means is for a person to decide.`,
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
              toolVersion: FORENSICS_VERSION,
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
      const found = proposals.length
        ? await tx.finding.findMany({
            where: { dealId, fingerprint: { in: proposals.map((p) => p.fingerprint) } },
            select: { id: true, fingerprint: true },
          })
        : [];
      for (const row of found) if (row.fingerprint) byFingerprint.set(row.fingerprint, row.id);
      await tx.forensicResult.createMany({
        data: results.map((result) => {
          const fingerprint = proposals.find((p) =>
            p.fingerprint.startsWith(`forensics:${connectionId}:${result.key}:`),
          )?.fingerprint;
          return {
            id: newId(),
            organizationId: tenant.organizationId,
            dealId,
            connectionId,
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
          };
        }),
      });
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: results.every((r) => r.check === 'TRIANGULATION') ? 'triangulation.run' : 'forensics.run',
        targetType: 'connection',
        targetId: `${connectionId} · ${flags.length} flagged`,
        outcome: 'SUCCEEDED',
        requestId,
      });
    });
    return { drafted: recorded.created.length, existing: recorded.existing };
  }

  // ---------------------------------------------------------------- internals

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
        connectorVersion:
          found.provider === PLAID_PROVIDER
            ? found.mode === 'LIVE' ? PLAID_LIVE_VERSION : PLAID_FIXTURE_VERSION
            : found.mode === 'LIVE' ? QUICKBOOKS_LIVE_VERSION : 'quickbooks-fixture-1',
        idempotencyKey: `verified-pull:${requestId}`,
        requestedBy: tenant.userId,
        correlationId: requestId,
      });
      return { connection: found, runId: requested.run.id };
    });
    const source =
      connection.provider === PLAID_PROVIDER
        ? plaidSource(this.bankTransportFor(connection), { accountKey: this.bankAccountKey(dealId, connection.id), now: this.now })
        : quickBooksSource(this.transportFor(connection));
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
  private transportFor(connection: { mode: string; config: unknown; credentialRef: string | null; externalAccountRef: string | null }) {
    if (connection.mode === 'FIXTURE') {
      const company = (connection.config as { company?: unknown } | null)?.company;
      if (!isQuickBooksFixtureCompany(company)) throw refused('UNKNOWN_FIXTURE', 'Not a synthetic QuickBooks company.');
      return new QuickBooksFixtureTransport(company, { now: this.now });
    }
    const live = this.requireLive();
    if (!connection.credentialRef || !connection.externalAccountRef)
      throw refused('CONSENT_REQUIRED', 'The seller needs to connect QuickBooks again.');
    return new QuickBooksLiveTransport({
      realmId: connection.externalAccountRef,
      environment: live.quickBooks.environment,
      accessToken: quickBooksAccessToken(live.quickBooks, live.secrets, connection.credentialRef, () => this.now().getTime()),
      minorVersion: live.minorVersion,
      now: this.now,
      ...(live.fetch ? { fetch: live.fetch } : {}),
    });
  }

  /** A synthetic bank, or the seller's bank through the access token in the credential store (read at pull time). */
  private bankTransportFor(connection: { id: string; mode: string; config: unknown; credentialRef: string | null; externalAccountRef: string | null }) {
    if (connection.mode === 'FIXTURE') {
      const bank = (connection.config as { bank?: unknown } | null)?.bank;
      if (!isPlaidFixtureBank(bank)) throw refused('UNKNOWN_FIXTURE', 'Not a synthetic bank.');
      return new PlaidFixtureTransport(bank, { now: this.now });
    }
    const plaid = this.requirePlaid();
    const ref = connection.credentialRef;
    if (!ref || !connection.externalAccountRef) throw refused('CONSENT_REQUIRED', 'The seller needs to connect the bank again.');
    return new PlaidLiveTransport(plaid.client, connection.externalAccountRef, async () => {
      const credential = parsePlaidCredential(await plaid.secrets.get(ref));
      if (!credential) throw new PlaidError('UNAUTHORIZED', 'The bank connection needs the seller to connect again');
      return credential.accessToken;
    });
  }

  /** Accounts are stored by an HMAC of Plaid's id under a per-pact, per-connection key, beside the bank's mask. */
  private bankAccountKey(dealId: string, connectionId: string) {
    return bankAccountKeyer(this.deps.keySecret, `${dealId}:${connectionId}`);
  }

  private requirePlaid() {
    const plaid = this.deps.plaid;
    if (!plaid) throw refused('BANK_LINK_NOT_CONFIGURED', 'Connecting a bank through Plaid is not set up for this environment yet.');
    return plaid;
  }

  /** Bank accounts already connected on the pact (revoked feeds no longer bill, so they do not count). */
  private async bankAccountsInUse(tx: Parameters<Parameters<typeof withTenant>[2]>[0], dealId: string): Promise<number> {
    return (await verifiedSources.list(tx, dealId))
      .filter((row) => row.provider === PLAID_PROVIDER && row.revokedAt === null)
      .reduce((sum, row) => sum + (Number((row.config as { accounts?: unknown } | null)?.accounts) || 0), 0);
  }

  /** Refuses, plainly and audited, a connection that would take the pact past its cap on bank accounts. */
  private async requireUnderCap(tx: Parameters<Parameters<typeof withTenant>[2]>[0], tenant: TenantContext, dealId: string, adding: number, requestId: string): Promise<void> {
    const cap = await verifiedSources.bankAccountCap(tx, tenant.organizationId);
    const inUse = await this.bankAccountsInUse(tx, dealId);
    if (inUse + adding <= cap) return;
    await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'verified_source.connect_refused', targetType: 'deal', targetId: `${dealId} · bank accounts ${inUse} + ${adding} over the cap of ${cap}`, outcome: 'DENIED', requestId });
    throw refused(
      'BANK_ACCOUNT_CAP',
      inUse >= cap
        ? `This pact already has ${inUse} bank account${inUse === 1 ? '' : 's'} connected, its limit of ${cap}. Revoke a bank you no longer need first, or ask Pactlab to raise the limit.`
        : `This bank has ${adding} account${adding === 1 ? '' : 's'}; with the ${inUse} already connected that is more than this pact's limit of ${cap}. Nothing was kept. Revoke a bank you no longer need first, or ask Pactlab to raise the limit.`,
    );
  }

  /** Removes a live Item at Plaid and destroys its token. Null for a synthetic bank (nothing at Plaid). */
  private async removeAtPlaid(connection: { mode: string; credentialRef: string | null }): Promise<'confirmed' | 'not confirmed' | null> {
    if (connection.mode !== 'LIVE' || !connection.credentialRef) return null;
    const plaid = this.deps.plaid;
    if (!plaid) return 'not confirmed';
    let removed: boolean;
    try {
      const credential = parsePlaidCredential(await plaid.secrets.get(connection.credentialRef));
      removed = credential ? await plaid.client.removeItem(credential.accessToken) : false;
    } catch {
      removed = false;
    }
    await destroySecret(plaid.secrets, connection.credentialRef);
    return removed ? 'confirmed' : 'not confirmed';
  }

  private async auditRemoval(tenant: TenantContext, dealId: string, itemId: string, why: string, removed: boolean, requestId: string) {
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'verified_source.connect_refused', targetType: 'deal', targetId: `${dealId} · plaid item ${itemId.slice(0, 12)} · ${why} · removed at Plaid: ${removed ? 'confirmed' : 'not confirmed'}`, outcome: 'DENIED', requestId }),
    );
  }

  private requireLive() {
    const live = this.deps.live;
    if (!live)
      throw refused('LIVE_CONSENT_NOT_CONFIGURED', 'QuickBooks sign-in is not set up for this environment yet.');
    return live;
  }

  private callbackUrl(): string {
    return `${this.requireLive().webOrigin.replace(/\/$/, '')}${QUICKBOOKS_CALLBACK_PATH}`;
  }

  private stateMac(payload: string): string {
    return createHmac('sha256', this.requireLive().stateSecret).update(`verified-source-state:v2:${payload}`).digest('base64url');
  }

  private signState(state: ConsentState): string {
    const payload = Buffer.from(JSON.stringify(state)).toString('base64url');
    return `${payload}.${this.stateMac(payload)}`;
  }

  /** The state when its signature holds and it has not expired; null otherwise (never a reason why). */
  private readState(text: string): ConsentState | null {
    const [payload, signature, ...rest] = text.split('.');
    if (!payload || !signature || rest.length > 0) return null;
    const expected = Buffer.from(this.stateMac(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    let state: ConsentState;
    try {
      state = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as ConsentState;
    } catch {
      return null;
    }
    if (state.k !== 'VERIFIED_SOURCE' || state.p !== 'quickbooks' || typeof state.e !== 'number' || state.e < this.now().getTime()) return null;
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
    flags: readonly ForensicResult[],
    pullIds: readonly string[],
    label: string,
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
            displayName: `Forensic checks on ${label} (verified source)`,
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
              reason: `Forensic check ${result.check} over the verified pull`,
            })),
          skipDuplicates: true,
        });
      }
      return ids;
    });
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

  /**
   * A bank feed at a stage: deposits by year at every stage (money in, less transfers between the
   * company's own accounts); accounts as a count at the teaser, then by name and the bank's mask only.
   * Never an account or routing number: Pactlab never receives one (no Auth).
   */
  private bankView(records: readonly VerifiedRecord[], stage: DisclosureStage, asCounterparty: boolean) {
    const latest = latestVersions(records);
    const accounts = latest.filter((r) => r.evidenceType === BANK_ACCOUNT_EVIDENCE);
    const transactions: BankTransaction[] = latest.flatMap((r) => {
      const c = r.canonical;
      if (r.evidenceType !== BANK_TRANSACTION_EVIDENCE || !c.date || !c.amount || (c.direction !== 'IN' && c.direction !== 'OUT')) return [];
      return [{ evidenceId: r.id, accountKey: c.account_key ?? '', direction: c.direction, amount: c.amount, date: c.date, counterparty: c.counterparty ?? null }];
    });
    const byYear = new Map<string, InstanceType<typeof D>>();
    for (const deposit of bankDeposits(transactions)) byYear.set(deposit.date.slice(0, 4), (byYear.get(deposit.date.slice(0, 4)) ?? new D(0)).plus(deposit.amount));
    const showAccounts = !asCounterparty || stage !== 'TEASER';
    return {
      accountCount: accounts.length,
      accounts: showAccounts
        ? accounts.map((a) => ({ label: `${a.canonical.name ?? 'Account'}${a.canonical.mask ? ` ••${a.canonical.mask}` : ''}`, type: a.canonical.subtype ?? a.canonical.type ?? null }))
        : [],
      depositsByYear: [...byYear].sort(([a], [b]) => (a < b ? -1 : 1)).map(([year, amount]) => ({ year, amount: amount.toFixed() })),
    };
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
        kind: connection.provider === PLAID_PROVIDER ? 'BANK' : 'LEDGER',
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
