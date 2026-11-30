import { createHmac } from 'node:crypto';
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
  depositsByMonth,
  ledgerForensics,
  occupancyVsHistoryCheck,
  propertyForensics,
  rentCollectedByMonth,
  rentRollVsT12Check,
  triangulate,
  type PmLease,
  type PmLedgerEntry,
  type PmUnit,
  type ForensicResult,
  type LedgerCompany,
  type LedgerTransaction,
} from '@pactlab/calculations';
import {
  BUILDIUM_FIXTURE_ACCOUNTS,
  BUILDIUM_PROVIDER,
  BuildiumFixtureTransport,
  PM_DELINQUENCY_EVIDENCE,
  PM_LEASE_EVIDENCE,
  PM_LEDGER_ENTRY_EVIDENCE,
  PM_PROPERTY_EVIDENCE,
  PM_RENT_ROLL_EVIDENCE,
  isBuildiumFixtureAccount,
  propertyManagementSource,
  FORENSIC_RESULT_EVIDENCE_TYPE,
  LEDGER_COMPANY_EVIDENCE,
  LEDGER_TRANSACTION_EVIDENCE,
  QUICKBOOKS_AUDIT_LOG_AVAILABLE,
  QUICKBOOKS_FIXTURE_COMPANIES,
  QUICKBOOKS_PROVIDER,
  QuickBooksFixtureTransport,
  defaultDirectionFor,
  isQuickBooksFixtureCompany,
  quickBooksSource,
} from '@pactlab/connectors';
import type {
  ConnectPropertyManagementBody,
  ConnectQuickBooksBody,
  PropertyDisclosureUnit,
  PropertyDisclosureView,
  DisclosureReleaseBody,
  RecordNdaBody,
  VerifiedSourceDisclosureView,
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
}

/** The buyer-side connection that holds forensic results as evidence a finding can cite. */
export const VERIFIED_CHECKS_PROVIDER = 'verified-checks';
const CHECKS_VERSION = 'verified-checks-1';
const MAX_CUSTOMERS_SHOWN = 25;
const MAX_EDGES_PER_RESULT = 25;
const MAX_UNITS_SHOWN = 500;
/** How each verified-source provider is named in drafts and on the checks connection. */
const PROVIDER_LABELS: Readonly<Record<string, string>> = { [QUICKBOOKS_PROVIDER]: 'QuickBooks Online', [BUILDIUM_PROVIDER]: 'Buildium' };
const providerLabel = (provider: string) => PROVIDER_LABELS[provider] ?? provider;
/** The imported pack evidence the property cross-checks compare against (read buyer-side, never restricted). */
const T12_EVIDENCE = 'multifamily.t12_month';
const OCCUPANCY_EVIDENCE = 'property.occupancy_period';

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
  PROPERTY_ADDED_LATE: 'property-added-late',
  LEASE_BACKDATING: 'lease-backdating',
  OCCUPIED_NO_PAYMENTS: 'occupied-no-payments',
  RENT_BUMP_CLUSTER: 'rent-bump-cluster',
  CONCESSION_MISMATCH: 'concession-mismatch',
  RENT_ROLL_VS_T12: 'rent-roll-vs-t12',
  OCCUPANCY_VS_HISTORY: 'occupancy-vs-history',
} as const satisfies Record<ForensicResult['check'], string>;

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
    const { initiatedBy } = await this.requireSellerParty(
      tenant,
      dealId,
      'verified_source.connect_started',
      requestId,
    );
    if (initiatedBy === 'SELLER')
      throw refused(
        'SELLER_LED_NOT_YET',
        'Verified sources reach bidders per bid in a later release; on a seller-led sale, share documents for now.',
      );
    // The live consent flow (Intuit sign-in, the registered callback) is the next slice; nothing live is reachable yet.
    if (body.mode !== 'FIXTURE')
      throw refused(
        'LIVE_CONSENT_NOT_CONFIGURED',
        'QuickBooks sign-in is not set up for this environment yet.',
      );
    if (!isQuickBooksFixtureCompany(body.company))
      throw refused('UNKNOWN_FIXTURE', 'Not a synthetic QuickBooks company.');
    return this.connectFixture(
      tenant,
      dealId,
      {
        provider: QUICKBOOKS_PROVIDER,
        accountRef: QUICKBOOKS_FIXTURE_COMPANIES[body.company].realmId,
        config: { company: body.company },
        via: body.via,
      },
      requestId,
    );
  }

  /**
   * A property-management system (T-201): the seller connects Buildium and Pactlab pulls the rent roll,
   * leases, tenant ledgers, deposits and books server to server, at level 4. Buildium's API reference
   * could not be verified from the build environment, so only the synthetic accounts connect for now.
   */
  async connectPropertyManagement(
    tenant: TenantContext,
    dealId: string,
    body: ConnectPropertyManagementBody,
    requestId: string,
  ): Promise<VerifiedSourceView> {
    const { initiatedBy } = await this.requireSellerParty(
      tenant,
      dealId,
      'verified_source.connect_started',
      requestId,
    );
    if (initiatedBy === 'SELLER')
      throw refused(
        'SELLER_LED_NOT_YET',
        'Verified sources reach bidders per bid in a later release; on a seller-led sale, share documents for now.',
      );
    if (body.mode !== 'FIXTURE')
      throw refused(
        'LIVE_NOT_VERIFIED',
        "Connecting a live Buildium account waits on verifying Buildium's API reference; until then, export the rent roll and ledgers and import them.",
      );
    if (!isBuildiumFixtureAccount(body.account))
      throw refused('UNKNOWN_FIXTURE', 'Not a synthetic Buildium account.');
    return this.connectFixture(
      tenant,
      dealId,
      {
        provider: BUILDIUM_PROVIDER,
        accountRef: BUILDIUM_FIXTURE_ACCOUNTS[body.account].accountRef,
        config: { account: body.account },
        via: body.via,
      },
      requestId,
    );
  }

  private async connectFixture(
    tenant: TenantContext,
    dealId: string,
    input: { provider: string; accountRef: string; config: Record<string, string>; via: 'RINSE' | 'PACT' },
    requestId: string,
  ): Promise<VerifiedSourceView> {
    const connection = await withTenant(this.prisma, tenant, async (tx) => {
      const existing = (await verifiedSources.list(tx, dealId)).find(
        (row) =>
          row.provider === input.provider &&
          row.externalAccountRef === input.accountRef &&
          row.revokedAt === null,
      );
      if (existing) return existing;
      const created = await verifiedSources.create(tx, {
        organizationId: tenant.organizationId,
        dealId,
        provider: input.provider,
        displayName: `${providerLabel(input.provider)} (verified source)`,
        mode: 'FIXTURE',
        credentialRef: null,
        config: input.config,
        externalAccountRef: input.accountRef,
        connectedVia: input.via,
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
      // A live grant would be revoked at Intuit here and its stored credential destroyed; a fixture holds none.
      await verifiedSources.revoke(tx, connectionId, tenant.userId);
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'verified_source.revoked',
        targetType: 'connection',
        targetId: connectionId,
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
    await this.requireSellerParty(tenant, dealId, 'disclosure.released', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      await this.verifiedConnection(tx, dealId, connectionId);
      const id = newId();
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
            releasedBy: tenant.userId,
          },
        });
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: 'disclosure.released',
          targetType: 'disclosure_release',
          targetId: id,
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
  ): Promise<{ items: VerifiedSourceView[] }> {
    await this.access.require(tenant, dealId, (role) => role !== 'INVESTOR' && role !== 'BIDDER', {
      action: 'verified_source.listed',
      requestId,
    });
    const ids = await withTenant(this.prisma, tenant, async (tx) =>
      (await verifiedSources.list(tx, dealId)).map((row) => row.id),
    );
    return { items: await Promise.all(ids.map((id) => this.viewOne(tenant, dealId, id))) };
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
    requestId: string,
  ): Promise<VerifiedSourceDisclosureView> {
    const role = await this.access.require(
      tenant,
      dealId,
      (r) => r !== 'INVESTOR' && r !== 'BIDDER' && permissionsForDealRole(r).has('DEAL_READ'),
      { action: 'disclosure.viewed', requestId },
    );
    return withTenant(this.prisma, tenant, async (tx) => {
      const deal = await tx.deal.findFirst({
        where: { id: dealId },
        select: { initiatedBy: true },
      });
      if (!deal) throw new NotFoundException();
      const connection = await this.verifiedConnection(tx, dealId, connectionId);
      if (connection.provider !== QUICKBOOKS_PROVIDER)
        throw refused('NOT_A_LEDGER', 'This source is a property-management system: read its property disclosure.');
      const seller = isSellerParty(role, deal.initiatedBy);
      if (!seller && deal.initiatedBy === 'SELLER') throw new ForbiddenException();
      const stage = await this.stageOf(tx, dealId);
      const releases = await this.releasesOf(tx, dealId, connectionId);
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
      const letters = assignPseudonyms(
        new Map(),
        ranked.map(([k, c]) => ({ key: k, size: c.size.toFixed() })),
      );
      const checks = seller
        ? []
        : await tx.forensicResult.findMany({
            where: { dealId, connectionId, checkName: 'TRIANGULATION', outcome: 'PASS' },
            orderBy: { runAt: 'desc' },
            take: 5,
          });
      const showDetail = seller || stage !== 'TEASER';
      let unmasked = 0;
      const customers = showDetail
        ? ranked.slice(0, MAX_CUSTOMERS_SHOWN).map(([k, c]) => {
            const named = seller || isNameReleased(stage, k, releases);
            if (named && !seller) unmasked += 1;
            return {
              key: k,
              label: `Customer ${letters.get(k)}`,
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
          targetId: `${connectionId} · ${stage}${unmasked > 0 ? ` · ${unmasked} named` : ''}`,
          outcome: 'SUCCEEDED',
          requestId,
        });
      return {
        connectionId,
        stage,
        viewer: seller ? 'SELLER' : 'BUYER',
        revoked: connection.revokedAt
          ? {
              on: connection.revokedAt.toISOString().slice(0, 10),
              label: `Connection revoked on ${connection.revokedAt.toISOString().slice(0, 10)}; data pulled before then`,
            }
          : null,
        trust: { level: 4, label: trustBadgeLabel(4), triangulated: checks.map((c) => c.title) },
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
      if (deal.initiatedBy === 'SELLER')
        throw refused(
          'SELLER_LED_NOT_YET',
          'Forensics on a seller-led sale run per bid in a later release.',
        );
      const connection = await this.verifiedConnection(tx, dealId, connectionId);
      return { deal, connection, records: await verifiedSources.records(tx, dealId, connectionId) };
    });
    const key = this.pactKey(dealId, connectionId);
    const pullIds = [
      ...new Set(input.records.map((r) => r.providerPullId).filter((id): id is string => !!id)),
    ];
    const sourceProvider = input.connection.provider;
    const results =
      sourceProvider === BUILDIUM_PROVIDER
        ? await this.propertyResults(tenant, dealId, connectionId, input.records)
        : this.ledgerResults(input.records, input.deal.targetName, key);

    // Each FLAG becomes a buyer-side evidence item a finding can cite, with lineage to the restricted records.
    const flags = results.filter((r) => r.outcome === 'FLAG');
    const evidenceIds = flags.length
      ? await this.recordResultEvidence(tenant, dealId, connectionId, flags, pullIds, requestId, sourceProvider)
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
          description: `${result.detail} Read from ${providerLabel(sourceProvider)} server to server (level 4: pulled from the system of record). A deterministic check (${FORENSICS_VERSION}); what it means is for a person to decide.`,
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


  /** Multifamily forensics and cross-checks over a property-management pull (T-201). */
  private async propertyResults(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    records: Awaited<ReturnType<typeof verifiedSources.records>>,
  ): Promise<ForensicResult[]> {
    const of = (type: string) => records.filter((r) => r.evidenceType === type);
    const properties = of(PM_PROPERTY_EVIDENCE).map((r) => ({ evidenceId: r.id, ref: r.canonical.property_ref ?? '', createdAt: r.canonical.created_at ?? null }));
    if (properties.length === 0) throw refused('NOTHING_PULLED', 'Nothing has been pulled from this source yet.');
    const leases: PmLease[] = of(PM_LEASE_EVIDENCE).flatMap((r) =>
      r.canonical.start && r.canonical.rent && r.canonical.lease_ref
        ? [{ evidenceId: r.id, leaseRef: r.canonical.lease_ref, unitRef: r.canonical.unit_ref ?? null, propertyRef: r.canonical.property_ref ?? null, status: r.canonical.status ?? null, start: r.canonical.start, createdAt: r.canonical.created_at ?? null, rent: r.canonical.rent, previousRent: r.canonical.previous_rent ?? null, rentChangedOn: r.canonical.rent_changed_on ?? null }]
        : [],
    );
    const units: PmUnit[] = of(PM_RENT_ROLL_EVIDENCE).map((r) => ({ evidenceId: r.id, unitRef: r.canonical.unit_ref ?? r.sourceRecordId, status: r.canonical.status === 'occupied' ? 'occupied' : 'vacant', leaseRef: r.canonical.lease_ref ?? null, inPlaceRent: r.canonical.in_place_rent ?? '0' }));
    const ledger: PmLedgerEntry[] = of(PM_LEDGER_ENTRY_EVIDENCE).flatMap((r) =>
      r.canonical.date && r.canonical.amount ? [{ evidenceId: r.id, leaseRef: r.canonical.lease_ref ?? null, unitRef: r.canonical.unit_ref ?? null, kind: r.canonical.kind ?? '', date: r.canonical.date, amount: r.canonical.amount }] : [],
    );
    const results = propertyForensics({ properties, leases, units, ledger, pulledAt: this.now() });
    const imported = await withTenant(this.prisma, tenant, async (tx) => {
      // The seller's imported T-12 and occupancy history (buyer-visible imports, never this restricted source).
      const rows = await tx.evidenceItem.findMany({
        where: { dealId, evidenceType: { in: [T12_EVIDENCE, OCCUPANCY_EVIDENCE] }, connectionId: { not: connectionId }, ...ACTIVE_EVIDENCE },
        orderBy: { createdAt: 'desc' },
        select: { id: true, evidenceType: true, sourceRecordId: true, canonical: true },
        take: 1000,
      });
      // Independent books on the pact: another verified source, a different provider and credential.
      const books = (await verifiedSources.list(tx, dealId)).filter((c) => c.id !== connectionId && c.provider === QUICKBOOKS_PROVIDER && c.revokedAt === null);
      const deposits: { evidenceId: string; date: string; amount: string; bookId: string }[] = [];
      for (const book of books)
        for (const r of await verifiedSources.records(tx, dealId, book.id))
          if (r.evidenceType === LEDGER_TRANSACTION_EVIDENCE && r.canonical.kind === 'DEPOSIT' && r.canonical.txn_date && r.canonical.amount)
            deposits.push({ evidenceId: r.id, date: r.canonical.txn_date, amount: r.canonical.amount, bookId: book.id });
      return { rows, books, deposits };
    });
    const seen = new Set<string>();
    const latest = imported.rows.filter((r) => !seen.has(`${r.evidenceType}|${r.sourceRecordId}`) && seen.add(`${r.evidenceType}|${r.sourceRecordId}`));
    const canonical = (r: (typeof latest)[number]) => (r.canonical ?? {}) as Record<string, string | null>;
    const t12 = latest.filter((r) => r.evidenceType === T12_EVIDENCE).flatMap((r) => {
      const c = canonical(r);
      return c.month && c.rental_income ? [{ evidenceId: r.id, month: c.month, rentalIncome: c.rental_income }] : [];
    });
    const history = latest.filter((r) => r.evidenceType === OCCUPANCY_EVIDENCE).flatMap((r) => {
      const c = canonical(r);
      return c.period && c.units && c.occupied_units && (c.unit_type ?? 'All').toLowerCase() === 'all' ? [{ evidenceId: r.id, period: c.period, units: c.units, occupiedUnits: c.occupied_units }] : [];
    });
    results.push(rentRollVsT12Check(units, t12), occupancyVsHistoryCheck(units, history));
    const book = imported.books[0];
    if (book) {
      // Rent collected against the owner's books, month by month, over the months both hold in full.
      const deposits = depositsByMonth(imported.deposits.filter((d) => d.bookId === book.id));
      const collected = rentCollectedByMonth(ledger);
      const pullMonth = this.now().toISOString().slice(0, 7);
      const months = new Set(deposits.map((d) => d.period));
      const outcome = triangulate(
        { system: BUILDIUM_PROVIDER, sourceKey: connectionId, figures: collected.filter((f) => months.has(f.period) && f.period < pullMonth) },
        { system: QUICKBOOKS_PROVIDER, sourceKey: book.id, figures: deposits.filter((f) => f.period < pullMonth) },
      );
      results.push({ ...outcome.result, title: outcome.agrees ? outcome.result.title.replace(`${BUILDIUM_PROVIDER} verified against ${QUICKBOOKS_PROVIDER}`, 'Rent collected verified against the books') : outcome.result.title.replace(`${BUILDIUM_PROVIDER} doesn't match ${QUICKBOOKS_PROVIDER}`, "Rent collected doesn't match the books' deposits") });
    }
    return results;
  }

  /**
   * What this caller may see of a property-management source, at its stage (T-201). The seller's party sees
   * its own rent roll in full. The buyer sees aggregates and the trust badge at the teaser; pseudonymised
   * units ("Unit A-12, tenant 47") with rents, occupancy and concessions after the NDA; unit numbers and
   * tenant names only where the seller released them after the LOI. Tenant contact and payment details are
   * never kept, so never shown. Every buyer read is audited, and every read with names as unmasked.
   */
  async propertyDisclosure(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    requestId: string,
  ): Promise<PropertyDisclosureView> {
    const role = await this.access.require(
      tenant,
      dealId,
      (r) => r !== 'INVESTOR' && r !== 'BIDDER' && permissionsForDealRole(r).has('DEAL_READ'),
      { action: 'disclosure.viewed', requestId },
    );
    return withTenant(this.prisma, tenant, async (tx) => {
      const deal = await tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true } });
      if (!deal) throw new NotFoundException();
      const connection = await this.verifiedConnection(tx, dealId, connectionId);
      if (connection.provider !== BUILDIUM_PROVIDER)
        throw refused('NOT_A_PROPERTY_SYSTEM', 'This source is a ledger: read its disclosure.');
      const seller = isSellerParty(role, deal.initiatedBy);
      if (!seller && deal.initiatedBy === 'SELLER') throw new ForbiddenException();
      const stage = await this.stageOf(tx, dealId);
      const releases = await this.releasesOf(tx, dealId, connectionId);
      const records = await verifiedSources.records(tx, dealId, connectionId);
      const key = this.pactKey(dealId, connectionId);
      const rentRoll = records.filter((r) => r.evidenceType === PM_RENT_ROLL_EVIDENCE);
      const leases = new Map(records.filter((r) => r.evidenceType === PM_LEASE_EVIDENCE).map((r) => [r.canonical.lease_ref ?? '', r.canonical]));
      const delinquent = records.filter((r) => r.evidenceType === PM_DELINQUENCY_EVIDENCE);
      const occupied = rentRoll.filter((r) => r.canonical.status === 'occupied');
      const money = (value: string | null | undefined) => new D(value && /^-?\d+(\.\d+)?$/.test(value) ? value : '0');
      const monthly = occupied.reduce((sum, r) => sum.plus(money(r.canonical.in_place_rent)), new D(0));
      const concessions = occupied.reduce((sum, r) => sum.plus(money(leases.get(r.canonical.lease_ref ?? '')?.concession_monthly)), new D(0));
      const arrears = delinquent.reduce((sum, r) => sum.plus(money(r.canonical.balance_due)), new D(0));
      // Stable pseudonyms: buildings lettered and units numbered in the order of their per-pact keys, tenants likewise.
      const unitKey = (r: (typeof rentRoll)[number]) => key(r.canonical.unit_ref ?? r.sourceRecordId);
      const buildings = [...new Set(rentRoll.map((r) => r.canonical.building ?? ''))].sort((a, b) => (key(`building:${a}`) < key(`building:${b}`) ? -1 : 1));
      const letter = new Map(buildings.map((b, i) => [b, String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : '')]));
      const ordered = [...rentRoll].sort((a, b) => (unitKey(a) < unitKey(b) ? -1 : 1));
      const numberInBuilding = new Map<string, number>();
      const unitLabel = new Map<string, string>();
      for (const r of ordered) {
        const b = r.canonical.building ?? '';
        const n = (numberInBuilding.get(b) ?? 0) + 1;
        numberInBuilding.set(b, n);
        unitLabel.set(unitKey(r), `Unit ${letter.get(b)}-${n}`);
      }
      const tenantNumber = new Map(ordered.filter((r) => r.canonical.status === 'occupied').map((r, i) => [unitKey(r), i + 1]));
      const showDetail = seller || stage !== 'TEASER';
      let unmasked = 0;
      const units: PropertyDisclosureUnit[] = showDetail
        ? ordered.slice(0, MAX_UNITS_SHOWN).map((r) => {
            const k = unitKey(r);
            const lease = leases.get(r.canonical.lease_ref ?? '');
            const named = seller || isNameReleased(stage, k, releases);
            if (named && !seller) unmasked += 1;
            const tenantNo = tenantNumber.get(k);
            return {
              key: k,
              label: unitLabel.get(k) ?? 'Unit',
              tenantLabel: tenantNo ? `Tenant ${tenantNo}` : null,
              unit: named ? (r.canonical.unit ?? null) : null,
              tenant: named && lease ? (lease.tenant_name ?? null) : null,
              status: r.canonical.status === 'occupied' ? 'occupied' : 'vacant',
              type: r.canonical.type ?? null,
              rent: money(r.canonical.in_place_rent).toFixed(2),
              marketRent: r.canonical.market_rent ?? null,
              concession: money(lease?.concession_monthly).toFixed(2),
              leaseStart: r.canonical.lease_start ?? null,
              leaseEnd: r.canonical.lease_end ?? null,
            };
          })
        : [];
      // The latest outcome of each cross-check; level 5 only while rent collected agrees with an independent source.
      const checks = seller
        ? []
        : await tx.forensicResult.findMany({
            where: { dealId, connectionId, checkName: { in: ['TRIANGULATION', 'RENT_ROLL_VS_T12', 'OCCUPANCY_VS_HISTORY'] } },
            orderBy: { runAt: 'desc' },
            take: 30,
          });
      const latestCheck = new Map<string, (typeof checks)[number]>();
      for (const c of checks) if (!latestCheck.has(c.checkName)) latestCheck.set(c.checkName, c);
      const passed = [...latestCheck.values()].filter((c) => c.outcome === 'PASS');
      const level: 4 | 5 = latestCheck.get('TRIANGULATION')?.outcome === 'PASS' ? 5 : 4;
      if (!seller)
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: unmasked > 0 ? 'disclosure.unmasked_read' : 'disclosure.viewed',
          targetType: 'connection',
          targetId: `${connectionId} · ${stage}${unmasked > 0 ? ` · ${unmasked} named` : ''}`,
          outcome: 'SUCCEEDED',
          requestId,
        });
      const revokedOn = connection.revokedAt?.toISOString().slice(0, 10) ?? null;
      return {
        connectionId,
        stage,
        viewer: seller ? 'SELLER' : 'BUYER',
        revoked: revokedOn ? { on: revokedOn, label: `Connection revoked on ${revokedOn}; data pulled before then` } : null,
        trust: { level, label: trustBadgeLabel(level), triangulated: passed.map((c) => c.title) },
        summary: {
          properties: records.filter((r) => r.evidenceType === PM_PROPERTY_EVIDENCE).length,
          units: rentRoll.length,
          occupied: occupied.length,
          occupancy: rentRoll.length ? new D(occupied.length).dividedBy(rentRoll.length).toDecimalPlaces(4, D.ROUND_HALF_EVEN).toFixed() : '0',
          monthlyRent: monthly.toFixed(2),
          averageRent: occupied.length ? monthly.dividedBy(occupied.length).toDecimalPlaces(2, D.ROUND_HALF_EVEN).toFixed(2) : '0.00',
          concessionsMonthly: concessions.toFixed(2),
          delinquentUnits: delinquent.length,
          delinquentBalance: arrears.toFixed(2),
        },
        units,
        unitsShown: units.length,
      };
    });
  }

  // ---------------------------------------------------------------- internals

  private ledgerResults(
    records: Awaited<ReturnType<typeof verifiedSources.records>>,
    targetName: string,
    key: (recordId: string) => string,
  ): ForensicResult[] {
    const input = { records, deal: { targetName } };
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
    return ledgerForensics({
      company,
      transactions,
      target: { names: [input.deal.targetName], taxIdLast4: null },
      pulledAt: this.now(),
      auditLogAvailable: QUICKBOOKS_AUDIT_LOG_AVAILABLE,
    });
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
        connectorVersion: this.sourceFor(found).version,
        idempotencyKey: `verified-pull:${requestId}`,
        requestedBy: tenant.userId,
        correlationId: requestId,
      });
      return { connection: found, runId: requested.run.id };
    });
    const source = this.sourceFor(connection);
    // Tenant data is people data (rule 7): a property-management pull keeps each response's hash, never its body.
    const retain = connection.provider === QUICKBOOKS_PROVIDER;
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
        ...(retain
          ? { retainResponses: (responses: readonly ProviderResponse[]) => this.retain(tenant, dealId, connectionId, runId, responses) }
          : {}),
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

  /** The source a verified connection pulls through. Only synthetic accounts are reachable until the live consent flows land. */
  private sourceFor(connection: { provider: string; mode: string; config: unknown }) {
    const config = (connection.config ?? {}) as { company?: unknown; account?: unknown };
    if (connection.mode === 'FIXTURE' && connection.provider === QUICKBOOKS_PROVIDER && isQuickBooksFixtureCompany(config.company))
      return quickBooksSource(new QuickBooksFixtureTransport(config.company, { now: this.now }));
    if (connection.mode === 'FIXTURE' && connection.provider === BUILDIUM_PROVIDER && isBuildiumFixtureAccount(config.account))
      return propertyManagementSource(new BuildiumFixtureTransport(config.account, { now: this.now }));
    throw refused('LIVE_CONSENT_NOT_CONFIGURED', `${providerLabel(connection.provider)} sign-in is not set up for this environment yet.`);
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
    sourceProvider: string = QUICKBOOKS_PROVIDER,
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
            displayName: `Forensic checks on ${providerLabel(sourceProvider)} (verified source)`,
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

  private async stageOf(
    tx: Parameters<Parameters<typeof withTenant>[2]>[0],
    dealId: string,
  ): Promise<DisclosureStage> {
    const nda = await tx.pactNda.findFirst({
      where: { dealId },
      orderBy: { signedOn: 'asc' },
      select: { signedOn: true },
    });
    const loi = await tx.loiVersion.findFirst({
      where: { dealId, status: 'COUNTERSIGNED' },
      orderBy: { countersignedAt: 'desc' },
      select: { countersignedAt: true, exclusivityEndsAt: true },
    });
    return disclosureStage({
      ndaAt: nda?.signedOn ?? null,
      loiCountersignedAt: loi?.countersignedAt ?? null,
      exclusivityEndsAt: loi?.exclusivityEndsAt ?? null,
      now: this.now(),
    });
  }

  private async releasesOf(
    tx: Parameters<Parameters<typeof withTenant>[2]>[0],
    dealId: string,
    connectionId: string,
  ): Promise<DisclosureRelease[]> {
    // bounded: a seller's releases on one source are a handful of rows (each names up to 500 customers).
    const rows = await tx.disclosureRelease.findMany({
      where: { dealId, connectionId },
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
