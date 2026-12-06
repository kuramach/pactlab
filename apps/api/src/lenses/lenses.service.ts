import { ForbiddenException, Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { DealLensOverrideBody, LensHelpView, LensStart, OrgLensDefaultsView, PactLensesView } from '@pactlab/contracts';
import { appendAuditEvent, withTenant, type PrismaClient, type TransactionClient } from '@pactlab/db';
import { lensesOffered, lensHelp, newId, permissionsForDealRole, companyTypesWithLenses, type CompanyType, type DealRole, type LensRegistry, type TenantContext } from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { PRISMA } from '../tokens';
import { LENS_REGISTRY, orgLensDefaults, readLensSelection } from './lens-selection';

const canRead = (role: DealRole) => permissionsForDealRole(role).has('BUYER_ANALYSIS_READ');
/** Choosing which analyses run is a write to the pact; lenses are the buyer side's own configuration. */
const canOverride = (role: DealRole) => canRead(role) && permissionsForDealRole(role).has('DEAL_WRITE');
const isOrgAdmin = (tenant: TenantContext) => tenant.organizationRole === 'ORG_OWNER' || tenant.organizationRole === 'ORG_ADMIN';

/**
 * Pack lens selection (T-218, ADR 0083). The organization sets which lenses are on by default for its pacts of each
 * company type; a pact records its starting selection at creation and may override a lens later, always with a
 * reason; both are append-only and audited. Configuration only: no model suggests or changes a selection.
 * Buyer-confidential: counterparties never see a lens, a default or a choice.
 */
@Injectable()
export class LensesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(LENS_REGISTRY) private readonly registry: LensRegistry,
  ) {}

  private help(id: string): LensHelpView {
    const lens = this.registry[id];
    if (!lens) throw new UnprocessableEntityException({ code: 'LENS_UNKNOWN' });
    return lensHelp(lens);
  }

  /** Every company type's offered lenses with the organization's default (or the platform's, until it sets one). */
  async orgDefaults(tenant: TenantContext, companyType: CompanyType | undefined, requestId: string): Promise<OrgLensDefaultsView> {
    if (tenant.organizationRole === 'GUEST') throw new ForbiddenException();
    const types = companyTypesWithLenses(this.registry).filter((type) => !companyType || type === companyType);
    const defaults = await withTenant(this.prisma, tenant, async (tx) => {
      const rows = await orgLensDefaults(tx);
      await appendAuditEvent(tx, { organizationId: tenant.organizationId, actorUserId: tenant.userId, action: 'lenses.defaults_viewed', targetType: 'organization', targetId: tenant.organizationId, outcome: 'ALLOWED', requestId });
      return rows;
    });
    return {
      items: types.map((type) => ({
        companyType: type,
        lenses: lensesOffered(type, this.registry).map((lens) => {
          const stored = defaults.find((row) => row.companyType === type && row.lensId === lens.id);
          return { lens: lensHelp(lens), enabled: stored ? stored.enabled : lens.defaultOn, source: stored ? ('ORG_DEFAULT' as const) : ('PLATFORM_DEFAULT' as const) };
        }),
      })),
      canEdit: isOrgAdmin(tenant),
    };
  }

  /** An owner or admin sets the organization's default for one lens of one company type. Audited. */
  async setOrgDefault(tenant: TenantContext, companyType: CompanyType, lensId: string, enabled: boolean, requestId: string): Promise<OrgLensDefaultsView> {
    if (tenant.organizationRole === 'GUEST') throw new ForbiddenException();
    if (!isOrgAdmin(tenant)) {
      await withTenant(this.prisma, tenant, (tx) => appendAuditEvent(tx, { organizationId: tenant.organizationId, actorUserId: tenant.userId, action: 'organization.lens_default_set', targetType: 'organization', targetId: tenant.organizationId, outcome: 'DENIED', requestId }));
      throw new ForbiddenException({ code: 'ORG_ADMIN_REQUIRED', message: 'Only an organization owner or admin changes the organization’s lens defaults' });
    }
    if (!lensesOffered(companyType, this.registry).some((lens) => lens.id === lensId)) throw new UnprocessableEntityException({ code: 'LENS_NOT_OFFERED' });
    await withTenant(this.prisma, tenant, async (tx) => {
      await tx.organizationLensDefault.create({ data: { id: newId(), organizationId: tenant.organizationId, companyType, lensId, enabled, setBy: tenant.userId } });
      await appendAuditEvent(tx, { organizationId: tenant.organizationId, actorUserId: tenant.userId, action: 'organization.lens_default_set', targetType: 'organization', targetId: tenant.organizationId, outcome: 'SUCCEEDED', requestId });
    });
    return this.orgDefaults(tenant, undefined, requestId);
  }

  /** The pact's lens selection, each lens with its help, its source and the latest choice. Own side only. */
  async pact(tenant: TenantContext, dealId: string, requestId: string): Promise<PactLensesView> {
    const role = await this.access.require(tenant, dealId, canRead, { action: 'deal.lenses_read', requestId });
    return withTenant(this.prisma, tenant, async (tx) => {
      const read = await readLensSelection(tx, dealId, this.registry);
      const people = new Map((await this.names(tx, read.selection.flatMap((entry) => (entry.choice ? [entry.choice.setBy] : [])))).map((user) => [user.id, user.displayName]));
      return {
        companyType: read.companyType,
        canOverride: canOverride(role),
        lenses: read.selection.map((entry) => ({
          lens: this.help(entry.lensId),
          enabled: entry.enabled,
          source: entry.source,
          defaultEnabled: entry.defaultEnabled,
          choice: entry.choice ? { ...entry.choice, setByName: people.get(entry.choice.setBy) ?? null } : null,
        })),
      };
    });
  }

  /** Switch one lens on or off for this pact only, with a stamped reason. Audited. */
  async override(tenant: TenantContext, dealId: string, lensId: string, body: DealLensOverrideBody, requestId: string): Promise<PactLensesView> {
    await this.access.require(tenant, dealId, canOverride, { action: 'deal.lens_override_set', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const read = await readLensSelection(tx, dealId, this.registry);
      const lens = read.selection.find((entry) => entry.lensId === lensId);
      if (!lens) throw new UnprocessableEntityException({ code: 'LENS_NOT_OFFERED' });
      await tx.dealLensChoice.create({ data: { id: newId(), organizationId: tenant.organizationId, dealId, lensId, lensVersion: lens.version, enabled: body.enabled, origin: 'OVERRIDE', reason: body.reason, setBy: tenant.userId } });
      await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'deal.lens_override_set', targetType: 'deal', targetId: dealId, outcome: 'SUCCEEDED', requestId });
    });
    return this.pact(tenant, dealId, requestId);
  }

  /**
   * Record the starting selection made at pact creation, inside the creation's own transaction. Every lens offered
   * to the company type gets a row; a lens the request left out keeps its default. Refuses a lens the type does not
   * offer. No lenses offered, or none shown (null): nothing is recorded and the pact follows the defaults.
   */
  async recordStart(tx: TransactionClient, tenant: TenantContext, dealId: string, companyType: CompanyType | null, start: LensStart | null, requestId: string): Promise<void> {
    const offered = lensesOffered(companyType, this.registry);
    if (start === null) return;
    const refused = start.filter((entry) => !offered.some((lens) => lens.id === entry.id));
    if (refused.length > 0) throw new UnprocessableEntityException({ code: 'LENS_NOT_OFFERED', lenses: refused.map((entry) => entry.id) });
    if (offered.length === 0) return;
    const defaults = await orgLensDefaults(tx, companyType);
    for (const lens of offered) {
      const chosen = start.find((entry) => entry.id === lens.id);
      const fallback = defaults.find((row) => row.lensId === lens.id)?.enabled ?? lens.defaultOn;
      await tx.dealLensChoice.create({ data: { id: newId(), organizationId: tenant.organizationId, dealId, lensId: lens.id, lensVersion: lens.version, enabled: chosen ? chosen.enabled : fallback, origin: 'CREATION', reason: null, setBy: tenant.userId } });
    }
    await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'deal.lenses_started', targetType: 'deal', targetId: dealId, outcome: 'SUCCEEDED', requestId });
  }

  private async names(tx: TransactionClient, ids: readonly string[]) {
    if (ids.length === 0) return [];
    // bounded: the authors of one pact's lens choices (one per lens at most)
    return tx.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, displayName: true } });
  }
}
