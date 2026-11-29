import { Inject, Injectable, SetMetadata, UnprocessableEntityException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { appendAuditEvent, withTenant, type PrismaClient } from '@pactlab/db';
import { livePeriodEnded, type TenantContext } from '@pactlab/domain';
import type { AuthenticatedRequest } from '../auth/auth.guard';
import { PRISMA } from '../tokens';

const AFTER_LIVE_PERIOD = 'pactlab:after-live-period';
/**
 * The few writes that stay open once a pact's live period has ended (T-087b): deleting the pact,
 * revoking an invitation, and exports that only read. Everything else on the pact is read-only.
 */
export const AllowedAfterLivePeriod = () => SetMetadata(AFTER_LIVE_PERIOD, true);

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * A pact's live period (T-087, ADR 0025): 12 months (6 for a sale) from when it started. Past
 * `deals.live_until` every write to the pact is refused with 422 PACT_READ_ONLY, audited, and reads
 * keep working. Reopening an expired pact is a later purchase option.
 */
@Injectable()
export class LivePeriod {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  /** When the pact's live period ends; null for a pact without one (pilots before T-087, imports). */
  async liveUntil(tenant: TenantContext, dealId: string): Promise<Date | null> {
    const deal = await withTenant(this.prisma, tenant, (tx) => tx.deal.findUnique({ where: { id: dealId }, select: { liveUntil: true } }));
    return deal?.liveUntil ?? null;
  }

  /** Refuses a write to a pact whose live period has ended. A pact the caller cannot see is left to DealAccess (404). */
  async assertWritable(tenant: TenantContext, dealId: string, audit: { action: string; requestId: string }): Promise<void> {
    if (!tenant.dealIds.includes(dealId as never)) return;
    if (!livePeriodEnded(await this.liveUntil(tenant, dealId))) return;
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: audit.action,
        targetType: 'deal',
        targetId: dealId,
        outcome: 'DENIED',
        requestId: audit.requestId,
      }),
    );
    throw new UnprocessableEntityException({ code: 'PACT_READ_ONLY' });
  }
}

/**
 * The one check every write to a pact goes through (T-087b): a global guard, after AuthGuard, on
 * every non-read request whose route names a `:dealId`. DealAccess decides who may act; this decides
 * whether the pact can change at all. MCP tools that write call LivePeriod.assertWritable themselves.
 */
@Injectable()
export class LivePeriodGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(LivePeriod) private readonly livePeriod: LivePeriod,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (READS.has(request.method)) return true;
    const dealId = (request.params as Record<string, string | undefined> | undefined)?.['dealId'];
    if (!dealId || !request.tenant) return true;
    if (this.reflector.getAllAndOverride<boolean>(AFTER_LIVE_PERIOD, [context.getHandler(), context.getClass()])) return true;
    await this.livePeriod.assertWritable(request.tenant, dealId, { action: 'deal.write_after_live_period', requestId: String(request.id) });
    return true;
  }
}
