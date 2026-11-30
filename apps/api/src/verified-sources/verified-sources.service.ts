import { createHmac, timingSafeEqual } from 'node:crypto';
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
  ledgerForensics,
  quarterlyTotals,
  triangulate,
  type DatedAmount,
  type ForensicResult,
  type LedgerCompany,
  type LedgerTransaction,
} from '@pactlab/calculations';
import {
  FORENSIC_RESULT_EVIDENCE_TYPE,
  INVOICE_LINE_EVIDENCE_TYPE,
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
  type NormalizedEvidence,
  type ProposedFinding,
  type ProviderResponse,
  type TenantContext,
} from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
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
const LEDGER_SYSTEM = 'QuickBooks Online';
const STRIPE_SYSTEM = 'Stripe';

const refused = (code: string, message: string) =>
  new UnprocessableEntityException({ code, message });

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
    const { ids, initiatedBy } = await withTenant(this.prisma, tenant, async (tx) => ({
      ids: (await verifiedSources.list(tx, dealId)).map((row) => row.id),
      initiatedBy: (await tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true } }))?.initiatedBy ?? 'BUYER',
    }));
    return {
      items: await Promise.all(ids.map((id) => this.viewOne(tenant, dealId, id))),
      liveConsent: this.deps.live != null,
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
      // Level 5 is derived from the current triangulation, never stored: a later mismatch or newer data takes it away.
      const triangulated = seller ? null : await this.currentTriangulation(tx, dealId, connectionId);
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
        trust: triangulated
          ? { level: 5, label: trustBadgeLabel(5, triangulated), triangulated: [triangulated] }
          : { level: 4, label: trustBadgeLabel(4), triangulated: [] },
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
        auditLogAvailable: QUICKBOOKS_AUDIT_LOG_AVAILABLE,
      }),
      this.revenueTriangulation(connectionId, transactions, input.stripe, ledgerCurrency),
    ];

    // Each FLAG becomes a buyer-side evidence item a finding can cite, with lineage to the restricted records.
    const flags = results.filter((r) => r.outcome === 'FLAG');
    const evidenceIds = flags.length
      ? await this.recordResultEvidence(tenant, dealId, connectionId, flags, pullIds, requestId)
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
            result.check === 'TRIANGULATION'
              ? `Ledger invoices read from QuickBooks Online server to server (level 4), against the pact's Stripe invoice lines (${input.stripe.lines.length} lines), by calendar quarter.`
              : 'Read from QuickBooks Online server to server (level 4: pulled from the system of record).'
          } A deterministic check (${FORENSICS_VERSION}); what it means is for a person to decide.`,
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
      const existing = proposals.length
        ? await tx.finding.findMany({
            where: { dealId, fingerprint: { in: proposals.map((p) => p.fingerprint) } },
            select: { id: true, fingerprint: true },
          })
        : [];
      for (const row of existing) if (row.fingerprint) byFingerprint.set(row.fingerprint, row.id);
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
        action: 'forensics.run',
        targetType: 'connection',
        targetId: `${connectionId} · ${flags.length} flagged`,
        outcome: 'SUCCEEDED',
        requestId,
      });
    });
    return { results, drafted: recorded.created.length, existing: recorded.existing };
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
        connectorVersion: found.mode === 'LIVE' ? QUICKBOOKS_LIVE_VERSION : 'quickbooks-fixture-1',
        idempotencyKey: `verified-pull:${requestId}`,
        requestedBy: tenant.userId,
        correlationId: requestId,
      });
      return { connection: found, runId: requested.run.id };
    });
    const transport = this.transportFor(connection);
    await executeSyncRun(
      this.prisma,
      {
        organizationId: tenant.organizationId,
        dealId,
        requestedBy: tenant.userId,
        syncRunId: runId,
      },
      quickBooksSource(transport),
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
            displayName: 'Forensic checks on QuickBooks Online (verified source)',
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
      { system: LEDGER_SYSTEM, sourceKey: connectionId, figures: ledger.figures },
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
