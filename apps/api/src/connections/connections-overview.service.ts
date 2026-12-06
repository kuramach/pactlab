import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { ConnectionOverviewItem, ConnectionsOverview, PageQuery } from '@pactlab/contracts';
import { decodeCursor, encodeCursor, operatorOps, prismaExecutor, withTenant, type PrismaClient } from '@pactlab/db';
import { connectorEntry, DEAL_ROLES, permissionsForDealRole, type TenantContext } from '@pactlab/domain';
import { PRISMA } from '../tokens';

/** Roles that read the buyer's analysis: they may see where its evidence comes from. */
const ANALYSING_ROLES = DEAL_ROLES.filter((role) => permissionsForDealRole(role).has('BUYER_ANALYSIS_READ'));
/** Internal: the forensic results' own connection is not a source. */
const NOT_SOURCES = ['verified-checks'];

interface Row {
  id: string;
  kind: 'CONNECTION' | 'DOCUMENT_SOURCE';
  provider: string;
  display_name: string;
  mode: string;
  status: string;
  origin: string;
  revoked: boolean;
  deal_id: string;
  deal_name: string;
  last_sync_at: Date | null;
  last_sync_status: string | null;
}

/**
 * Every source on every pact the caller analyses (T-202): evidence connections (top-level ones; a GitHub
 * account's repositories sit under it) and document sources, newest first, keyset-paged on the UUIDv7 id
 * (T-126). Row-level security applies inside the tenant transaction; the role filter keeps
 * counterparties (sellers, bidders, investors) out, as the per-pact source pages do.
 */
@Injectable()
export class ConnectionsOverviewService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async overview(tenant: TenantContext, query: PageQuery): Promise<ConnectionsOverview> {
    if (tenant.organizationRole === 'GUEST') throw new ForbiddenException();
    const after = decodeCursor(query.cursor)?.id ?? null;
    const fixtureOnly = await operatorOps.organizationFixtureOnly(prismaExecutor(this.prisma), tenant.organizationId, tenant.userId);
    const { rows, total } = await withTenant(this.prisma, tenant, async (tx) => {
      // The caller's analysing pacts as a semi-join, never read into the application (T-204c): a deal lead on
      // 2,000 pacts returned 2,000 membership rows before the page was read.
      const mine = `SELECT m.deal_id FROM deal_memberships m
                     WHERE m.user_id = $4::uuid AND m.status = 'ACTIVE' AND m.role::text = ANY($2::text[])`;
      // The total counts the same rows without each connection's two sync-run lookups (T-204c): only a page needs them.
      const sources = (detail: boolean) => `
        WITH sources AS (
          SELECT c.id, 'CONNECTION'::text AS kind, c.provider, c.display_name, c.mode::text AS mode, c.status::text AS status, c.origin,
                 c.revoked_at IS NOT NULL AS revoked, c.deal_id, d.name AS deal_name${
                   detail
                     ? `,
                 (SELECT max(r.completed_at) FROM sync_runs r WHERE r.connection_id = c.id AND r.status = 'SUCCEEDED') AS last_sync_at,
                 (SELECT r.status::text FROM sync_runs r WHERE r.connection_id = c.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1) AS last_sync_status`
                     : ''
                 }
            FROM connections c JOIN deals d ON d.id = c.deal_id AND d.organization_id = c.organization_id
           WHERE c.organization_id = $1::uuid AND c.deal_id IN (${mine}) AND c.parent_connection_id IS NULL AND d.status <> 'DELETED' AND c.provider <> ALL($3::text[])
          UNION ALL
          SELECT s.id, 'DOCUMENT_SOURCE', s.provider, s.display_name, s.mode, s.status, 'STANDARD', false, s.deal_id, d.name${
            detail ? `,
                 s.last_synced_at, CASE WHEN s.last_synced_at IS NULL THEN NULL ELSE 'SUCCEEDED' END` : ''
          }
            FROM document_sources s JOIN deals d ON d.id = s.deal_id AND d.organization_id = s.organization_id
           WHERE s.organization_id = $1::uuid AND s.deal_id IN (${mine}) AND d.status <> 'DELETED'
        )`;
      const params = [tenant.organizationId, ANALYSING_ROLES, NOT_SOURCES, tenant.userId];
      const page = await tx.$queryRawUnsafe<Row[]>(`${sources(true)} SELECT * FROM sources WHERE ($5::uuid IS NULL OR id < $5::uuid) ORDER BY id DESC LIMIT $6`, ...params, after, query.limit + 1);
      const [count] = await tx.$queryRawUnsafe<{ n: bigint }[]>(`${sources(false)} SELECT count(*) AS n FROM sources`, ...params);
      return { rows: page, total: Number(count?.n ?? 0) };
    });
    const items = rows.slice(0, query.limit).map(toItem);
    const last = items.at(-1);
    return { items, nextCursor: rows.length > query.limit && last ? encodeCursor(null, last.id) : null, total, limit: query.limit, fixtureOnly };
  }
}

function toItem(row: Row): ConnectionOverviewItem {
  const entry = connectorEntry(row.provider);
  return {
    id: row.id,
    kind: row.kind,
    provider: row.provider,
    label: entry.label,
    category: entry.category,
    trustLevel: entry.trustLevel,
    proves: entry.proves,
    displayName: row.display_name,
    synthetic: row.mode === 'FIXTURE',
    status: row.revoked ? 'REVOKED' : row.status === 'ACTIVE' ? 'CONNECTED' : 'DISABLED',
    verifiedSource: row.origin === 'VERIFIED_SOURCE',
    lastSyncAt: row.last_sync_at ? new Date(row.last_sync_at).toISOString() : null,
    lastSyncStatus: row.last_sync_status,
    dealId: row.deal_id,
    dealName: row.deal_name,
  };
}
