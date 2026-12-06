import { workingLanguageOf } from '@pactlab/contracts';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type {
  AskingPriceInput,
  AskingPriceView,
  DealPartiesResponse,
  DealPartyView,
  DealSummary,
  PackModuleView,
  SourcePlanResponse,
  StartPactCommand,
  UpdatePartyCommand,
} from '@pactlab/contracts';
import {
  appendAuditEvent,
  askingPrices,
  connections,
  createDealWithLead,
  dealParties,
  deals,
  billing,
  withTenant,
  type AskingPriceRecord,
  type DealPartyRecord,
  type PrismaClient,
} from '@pactlab/db';
import { BillingService } from '../billing/billing.service';
import {
  activeModules,
  CONNECT_METHODS,
  deriveTransactionType,
  isReleasedCompanyType,
  modulesOffered,
  type CompanyType,
  type PackModuleId,
  sourceKindForProvider,
  sourcesFor,
  type PartyRole,
  type SourceKind,
  type TenantContext,
  phaseOf,
} from '@pactlab/domain';
import { LensesService } from '../lenses/lenses.service';
import { DealAccess } from '../deals/deal-access';
import { PACK_RELEASE, PRISMA } from '../tokens';

function toPartyView(party: DealPartyRecord): DealPartyView {
  return { ...party, updatedAt: party.updatedAt.toISOString() };
}

function toAskingView(record: AskingPriceRecord): AskingPriceView {
  return { ...record, recordedAt: record.recordedAt.toISOString() };
}

function derivedFrom(parties: readonly DealPartyRecord[]) {
  const buyer = parties.find((party) => party.role === 'BUYER');
  const seller = parties.find((party) => party.role === 'SELLER');
  return buyer && seller ? deriveTransactionType(buyer, seller) : null;
}

/**
 * Pacts: a deal created together with its buying and selling entities. The
 * transaction type is derived from their ownership once, at creation.
 */
@Injectable()
export class PactsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(PACK_RELEASE) private readonly release: { readonly preview: boolean },
    @Inject(BillingService) private readonly billingService: BillingService,
    @Inject(LensesService) private readonly lenses: LensesService,
  ) {}

  /** Any active organization member may start a Pact; they become its DEAL_LEAD. */
  async start(tenant: TenantContext, command: StartPactCommand, requestId: string): Promise<DealSummary> {
    // A seller-led pact has no single buyer yet: it is typed as a private acquisition until one is chosen.
    const transactionType = deriveTransactionType(command.buyer ?? { ownership: 'PRIVATE' }, command.seller);
    // Guests work inside the pacts they were invited to; they never start one in another organization (ADR 0014).
    if (tenant.organizationRole === 'GUEST') throw new ForbiddenException();
    // Packs launch one at a time (Kumar, 2026-11-01): outside preview, only released company types start a pact.
    if (!this.release.preview && !isReleasedCompanyType(command.seller.companyType ?? 'OTHER')) {
      throw new UnprocessableEntityException({ code: 'PACK_NOT_RELEASED' });
    }
    if (command.linkedSale) {
      const sale = command.linkedSale;
      const [won, existing] = await withTenant(this.prisma, tenant, async (tx) => [
        (await tx.$queryRaw<{ won: boolean }[]>`SELECT app_won_sale(${sale.organizationId}::uuid, ${sale.dealId}::uuid) AS won`)[0]?.won === true,
        await tx.deal.findFirst({ where: { linkedOrganizationId: sale.organizationId, linkedDealId: sale.dealId }, select: { id: true } }),
      ] as const);
      // Only the winner of that sale links a pact to it, once.
      if (!won) throw new ForbiddenException();
      if (existing) throw new ConflictException({ code: 'ALREADY_LINKED', dealId: existing.id });
      if (command.initiatedBy !== 'BUYER') throw new UnprocessableEntityException({ code: 'LINKED_PACT_IS_BUYER_LED' });
    }
    const deal = await createDealWithLead(
      this.prisma,
      tenant,
      {
        name: command.name,
        targetName: command.seller.name,
        transactionType,
        baseCurrency: command.baseCurrency,
        initiatedBy: command.initiatedBy,
        linkedOrganizationId: command.linkedSale?.organizationId ?? null,
        linkedDealId: command.linkedSale?.dealId ?? null,
        // A seller-led pact has no buyer to price for.
        persona: command.initiatedBy === 'BUYER' ? command.persona : null,
        // Only the seller's pack's modules (the schema refuses others).
        packModules: activeModules(command.seller.companyType, command.packModules),
      },
      async (tx, created) => {
        const scope = { organizationId: tenant.organizationId, dealId: created.id };
        if (command.buyer) await dealParties.create(tx, { ...scope, role: 'BUYER', ...command.buyer });
        await dealParties.create(tx, { ...scope, role: 'SELLER', ...command.seller });
        // A seller-led pact runs a bid process (T-097, ADR 0015).
        if (command.initiatedBy === 'SELLER') {
          await tx.saleProcess.create({ data: { ...scope, updatedBy: tenant.userId } });
        }
        if (command.askingPrice) {
          await askingPrices.record(tx, { ...scope, ...command.askingPrice, recordedBy: tenant.userId });
          await appendAuditEvent(tx, {
            organizationId: tenant.organizationId,
            dealId: created.id,
            actorUserId: tenant.userId,
            action: 'asking_price.recorded',
            targetType: 'deal',
            targetId: created.id,
            outcome: 'SUCCEEDED',
            requestId,
          });
        }
        // What pays for it (T-087): pilot, subscription allowance or a credit; in this transaction,
        // so a pact that can't be paid for is never created. Not gated while enforcement is off.
        const paidBy = await billing.consume(tx, {
          organizationId: tenant.organizationId,
          dealId: created.id,
          kind: command.initiatedBy === 'SELLER' ? 'SELL_SIDE' : command.seller.companyType === 'VENTURE_RAISE' ? 'VENTURE_ROUND' : 'PACT',
          companyType: command.seller.companyType ?? 'OTHER',
          enforce: this.billingService.enforced,
        });
        if (!paidBy) throw new UnprocessableEntityException({ code: 'PAYMENT_REQUIRED' });
        if (created.packModules.length > 0) await this.auditModules(tx, tenant, created.id, requestId);
        // The starting lens selection made in the creation flow (T-218), recorded with the pact.
        await this.lenses.recordStart(tx, tenant, created.id, command.seller.companyType, command.lenses, requestId);
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId: created.id,
          actorUserId: tenant.userId,
          action: 'pact.started',
          targetType: 'deal',
          targetId: created.id,
          outcome: 'SUCCEEDED',
          requestId,
        });
      },
    );
    // The live period is set as the pact is paid for, after this row was read: a new pact is never read-only.
    const { liveUntil: _before, ...started } = deal;
    return {
      ...started,
      phase: phaseOf(deal.stage),
      workingLanguage: workingLanguageOf(deal.workingLanguage),
      packModules: activeModules(command.seller.companyType, deal.packModules),
      readOnly: false,
      createdAt: deal.createdAt.toISOString(),
    };
  }

  /**
   * Switch the pact's pack modules (T-199): only those the seller's pack offers; the deal lead or anyone who may
   * write the pact; every change audited. Off, the pact reads its pack as it is; evidence already imported for a
   * module stays where it is and is simply not read.
   */
  async setPackModules(tenant: TenantContext, dealId: string, modules: readonly PackModuleId[], requestId: string): Promise<{ modules: PackModuleView[] }> {
    await this.access.require(tenant, dealId, 'DEAL_WRITE', { action: 'deal.pack_modules_set', requestId });
    return withTenant(this.prisma, tenant, async (tx) => {
      const seller = (await dealParties.list(tx, dealId)).find((party) => party.role === 'SELLER');
      const type = (seller?.companyType ?? null) as CompanyType | null;
      const offered = modulesOffered(type).map((module) => module.id);
      const refused = modules.filter((id) => !offered.includes(id));
      if (refused.length > 0) throw new UnprocessableEntityException({ code: 'MODULE_NOT_OFFERED', modules: refused });
      const current = (await deals.get(tx, dealId))?.packModules ?? [];
      const next = activeModules(type, modules);
      if (current.join(',') !== next.join(',')) {
        const updated = await deals.update(tx, dealId, { packModules: next });
        if (!updated) throw new NotFoundException();
        await this.auditModules(tx, tenant, dealId, requestId);
      }
      return { modules: this.moduleViews(type, next) };
    });
  }

  private moduleViews(type: CompanyType | null, on: readonly string[]): PackModuleView[] {
    return modulesOffered(type).map((module) => ({ id: module.id, label: module.label, description: module.description, on: on.includes(module.id) }));
  }

  private async auditModules(tx: Parameters<typeof appendAuditEvent>[0], tenant: TenantContext, dealId: string, requestId: string) {
    await appendAuditEvent(tx, {
      organizationId: tenant.organizationId,
      dealId,
      actorUserId: tenant.userId,
      action: 'deal.pack_modules_set',
      targetType: 'deal',
      targetId: dealId,
      outcome: 'SUCCEEDED',
      requestId,
    });
  }

  /** The current asking price and its history. Buyer-side analysis only. */
  async askingPrice(
    tenant: TenantContext,
    dealId: string,
    requestId: string,
  ): Promise<{ current: AskingPriceView | null; history: AskingPriceView[] }> {
    await this.access.require(tenant, dealId, 'BUYER_ANALYSIS_READ', { action: 'asking_price.read', requestId });
    const history = (await withTenant(this.prisma, tenant, (tx) => askingPrices.history(tx, dealId))).map(toAskingView);
    return { current: history[0] ?? null, history };
  }

  /** Record the seller's (revised) asking price as the next version. */
  async recordAskingPrice(
    tenant: TenantContext,
    dealId: string,
    input: AskingPriceInput,
    requestId: string,
  ): Promise<{ current: AskingPriceView | null; history: AskingPriceView[] }> {
    await this.access.require(tenant, dealId, 'DEAL_WRITE', { action: 'asking_price.recorded', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const { created } = await askingPrices.record(tx, {
        ...input,
        organizationId: tenant.organizationId,
        dealId,
        recordedBy: tenant.userId,
      });
      if (created) {
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: 'asking_price.recorded',
          targetType: 'deal',
          targetId: dealId,
          outcome: 'SUCCEEDED',
          requestId,
        });
      }
    });
    return this.askingPrice(tenant, dealId, requestId);
  }

  async parties(tenant: TenantContext, dealId: string, requestId: string): Promise<DealPartiesResponse> {
    await this.access.require(tenant, dealId, 'DEAL_READ', { action: 'deal.parties.list', requestId });
    return withTenant(this.prisma, tenant, async (tx) => {
      const deal = await deals.get(tx, dealId);
      if (!deal) throw new NotFoundException();
      const rows = await dealParties.list(tx, dealId);
      return {
        items: rows.map(toPartyView),
        derivedTransactionType: derivedFrom(rows),
        transactionType: deal.transactionType,
      };
    });
  }

  /**
   * Correct a party. The deal's transaction type stays as created; a change
   * in ownership shows up as `derivedTransactionType` differing from it.
   * Renaming the seller keeps the deal's target name in step.
   */
  async updateParty(
    tenant: TenantContext,
    dealId: string,
    role: PartyRole,
    command: UpdatePartyCommand,
    requestId: string,
  ): Promise<DealPartiesResponse> {
    await this.access.require(tenant, dealId, 'DEAL_WRITE', { action: 'deal.party.updated', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const current = (await dealParties.list(tx, dealId)).find((party) => party.role === role);
      if (!current) throw new NotFoundException();
      const ownership = command.ownership ?? current.ownership;
      const listing =
        ownership === 'PRIVATE'
          ? { ticker: null, exchange: null }
          : { ticker: command.ticker ?? current.ticker, exchange: command.exchange ?? current.exchange };
      // A public company is named by its ticker.
      if (ownership === 'PUBLIC' && !listing.ticker) throw new BadRequestException('A public company needs its ticker');
      await dealParties.update(tx, dealId, role, { ...command, ownership, ...listing });
      if (role === 'SELLER' && command.name) await deals.update(tx, dealId, { targetName: command.name });
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'deal.party.updated',
        targetType: role === 'BUYER' ? 'deal_buyer' : 'deal_seller',
        targetId: dealId,
        outcome: 'SUCCEEDED',
        requestId,
      });
    });
    return this.parties(tenant, dealId, requestId);
  }

  /**
   * The sources to collect for this deal, from the seller's company type,
   * merged with the connections that already feed each one. Deals that
   * predate Pacts fall back to the software sources.
   */
  async sourcePlan(tenant: TenantContext, dealId: string, requestId: string): Promise<SourcePlanResponse> {
    await this.access.require(tenant, dealId, 'DEAL_READ', { action: 'deal.source_plan.read', requestId });
    return withTenant(this.prisma, tenant, async (tx) => {
      const seller = (await dealParties.list(tx, dealId)).find((party) => party.role === 'SELLER');
      const stored = (await deals.get(tx, dealId))?.packModules ?? [];
      const plan = sourcesFor(seller?.companyType ?? 'SOFTWARE_SAAS', stored);
      const rows = await connections.list(tx, dealId);
      const attached: { kind: SourceKind | null; view: SourcePlanResponse['sources'][number]['connections'][number] }[] = [];
      for (const row of rows) {
        const run = await tx.syncRun.findFirst({
          where: { dealId, connectionId: row.id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { status: true },
        });
        attached.push({
          kind: sourceKindForProvider(row.provider),
          view: {
            id: row.id,
            provider: row.provider,
            displayName: row.displayName,
            mode: row.mode,
            lastSyncStatus: run?.status ?? null,
          },
        });
      }
      return {
        companyType: seller?.companyType ?? null,
        modules: this.moduleViews((seller?.companyType ?? null) as CompanyType | null, activeModules(seller?.companyType ?? null, stored)),
        packAvailable: plan.packAvailable,
        note: plan.note,
        sources: plan.sources.map((source) => {
          const feeding = attached.filter((entry) => entry.kind === source.kind).map((entry) => entry.view);
          return {
            kind: source.kind,
            label: source.label,
            provider: source.provider,
            providerLabel: source.providerLabel,
            why: source.why,
            produces: source.produces,
            upload: source.upload,
            methods: CONNECT_METHODS.flatMap((method) => {
              const availability = source.availability[method];
              return availability ? [{ method, availability }] : [];
            }),
            connections: feeding,
            status: feeding.length > 0 ? ('CONNECTED' as const) : ('NOT_CONNECTED' as const),
          };
        }),
      };
    });
  }
}
