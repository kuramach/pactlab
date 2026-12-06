import { storedTrustLevel, type ConnectionOrigin } from '@pactlab/domain';
import type {
  ConnectionMode,
  EvidenceEdgeType,
  EvidenceItemView,
  EvidenceLineage,
  EvidenceVisibility,
  SourceLocator,
  StoredEvidenceVisibility,
} from '@pactlab/domain';
import type { Prisma, TransactionClient } from './client';
import { ACTIVE_EVIDENCE, ACTIVE_EVIDENCE_SQL } from './withdrawal';

export interface ConnectionRecord {
  id: string;
  organizationId: string;
  dealId: string;
  provider: string;
  displayName: string;
  mode: ConnectionMode;
  credentialRef: string | null;
  config: Prisma.JsonValue;
  status: 'ACTIVE' | 'DISABLED';
  evidenceVisibility: StoredEvidenceVisibility;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  /** Set on a repository of a GitHub account connection (T-056). */
  parentConnectionId: string | null;
}

export const connections = {
  async list(tx: TransactionClient, dealId: string): Promise<ConnectionRecord[]> {
    // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
    return tx.connection.findMany({ where: { dealId }, orderBy: { createdAt: 'asc' } });
  },

  async get(
    tx: TransactionClient,
    dealId: string,
    connectionId: string,
  ): Promise<ConnectionRecord | null> {
    return tx.connection.findFirst({ where: { id: connectionId, dealId } });
  },

  async create(
    tx: TransactionClient,
    input: {
      organizationId: string;
      dealId: string;
      provider: string;
      displayName: string;
      mode: ConnectionMode;
      credentialRef: string | null;
      config: Prisma.InputJsonValue;
      evidenceVisibility: EvidenceVisibility;
      createdBy: string;
    },
  ): Promise<ConnectionRecord> {
    return tx.connection.create({ data: input });
  },

  async setMode(
    tx: TransactionClient,
    connectionId: string,
    input: { mode: ConnectionMode; credentialRef: string | null },
  ): Promise<ConnectionRecord> {
    return tx.connection.update({ where: { id: connectionId }, data: input });
  },
};

export interface SyncRunRecord {
  id: string;
  organizationId: string;
  dealId: string;
  connectionId: string;
  connectorVersion: string;
  idempotencyKey: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  recordsSeen: number;
  recordsCreated: number;
  recordsUnchanged: number;
  issuesCount: number;
  errorClass: string | null;
  requestedBy: string;
  correlationId: string;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

const syncRunSelect = {
  id: true,
  organizationId: true,
  dealId: true,
  connectionId: true,
  connectorVersion: true,
  idempotencyKey: true,
  status: true,
  recordsSeen: true,
  recordsCreated: true,
  recordsUnchanged: true,
  issuesCount: true,
  errorClass: true,
  requestedBy: true,
  correlationId: true,
  createdAt: true,
  startedAt: true,
  completedAt: true,
} as const;

export const syncRuns = {
  async get(tx: TransactionClient, dealId: string, runId: string): Promise<SyncRunRecord | null> {
    return tx.syncRun.findFirst({ where: { id: runId, dealId }, select: syncRunSelect });
  },

  async listForConnection(
    tx: TransactionClient,
    dealId: string,
    connectionId: string,
  ): Promise<SyncRunRecord[]> {
    return tx.syncRun.findMany({
      where: { dealId, connectionId },
      select: syncRunSelect,
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
  },

  /**
   * Idempotent request: the same (deal, idempotency key) always resolves to
   * one run. A key reused for a different connection is a conflict.
   */
  async request(
    tx: TransactionClient,
    input: {
      organizationId: string;
      dealId: string;
      connectionId: string;
      connectorVersion: string;
      idempotencyKey: string;
      requestedBy: string;
      correlationId: string;
    },
  ): Promise<{ run: SyncRunRecord; replayed: boolean }> {
    const existing = await tx.syncRun.findUnique({
      where: {
        organizationId_dealId_idempotencyKey: {
          organizationId: input.organizationId,
          dealId: input.dealId,
          idempotencyKey: input.idempotencyKey,
        },
      },
      select: syncRunSelect,
    });
    if (existing) {
      if (existing.connectionId !== input.connectionId) throw new IdempotencyConflictError();
      return { run: existing, replayed: true };
    }
    const run = await tx.syncRun.create({
      data: { ...input, status: 'QUEUED' },
      select: syncRunSelect,
    });
    return { run, replayed: false };
  },
};

export class IdempotencyConflictError extends Error {
  constructor() {
    super('Idempotency key already used for a different request');
    this.name = 'IdempotencyConflictError';
  }
}

const evidenceSelect = {
  id: true,
  dealId: true,
  evidenceType: true,
  sourceSystem: true,
  sourceRecordId: true,
  observedAt: true,
  contentHash: true,
  visibility: true,
  connectionId: true,
  createdAt: true,
  canonical: true,
  trustLevel: true,
  providerPullId: true,
  connection: { select: { provider: true, origin: true } },
} as const;

type EvidenceRow = Prisma.EvidenceItemGetPayload<{ select: typeof evidenceSelect }>;

export function toEvidenceView({ trustLevel, providerPullId, connection, ...row }: EvidenceRow): EvidenceItemView {
  return {
    ...row,
    observedAt: row.observedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    canonical: row.canonical as Record<string, string | null>,
    trustLevel: storedTrustLevel(trustLevel, { kind: 'evidence', provider: connection.provider, origin: connection.origin as ConnectionOrigin, providerPullId, rinsed: false }),
  };
}

export interface EvidenceFilter {
  evidenceType?: string;
  connectionId?: string;
  visibility?: EvidenceVisibility;
  /** Matches source record id (exact prefix) — never free text over payloads. */
  sourceRecordId?: string;
  /** Opaque cursor: the last id of the previous page (UUIDv7, time ordered). */
  after?: string;
  limit: number;
}

export const evidence = {
  async list(
    tx: TransactionClient,
    dealId: string,
    filter: EvidenceFilter,
  ): Promise<{ items: EvidenceItemView[]; nextCursor: string | null; total: number; limit: number }> {
    // Voided evidence (a withdrawn import) leaves the browser; it still resolves by id and in lineage.
    const matching = {
      dealId,
      ...ACTIVE_EVIDENCE,
      ...(filter.evidenceType ? { evidenceType: filter.evidenceType } : {}),
      ...(filter.connectionId ? { connectionId: filter.connectionId } : {}),
      ...(filter.visibility ? { visibility: filter.visibility } : {}),
      ...(filter.sourceRecordId ? { sourceRecordId: { startsWith: filter.sourceRecordId } } : {}),
    };
    // void-ok: `matching` carries ACTIVE_EVIDENCE.
    const rows = await tx.evidenceItem.findMany({
      where: { ...matching, ...(filter.after ? { id: { lt: filter.after } } : {}) },
      select: evidenceSelect,
      orderBy: { id: 'desc' },
      take: filter.limit + 1,
    });
    // Same filters and the same transaction (so the same RLS scope) as the page, ignoring the cursor.
    // void-ok: `matching` carries ACTIVE_EVIDENCE.
    const total = await tx.evidenceItem.count({ where: matching });
    const page = rows.slice(0, filter.limit);
    return {
      items: page.map(toEvidenceView),
      nextCursor: rows.length > filter.limit ? (page.at(-1)?.id ?? null) : null,
      total,
      limit: filter.limit,
    };
  },

  async types(tx: TransactionClient, dealId: string): Promise<string[]> {
    // One index probe per type (a loose index scan over (organization, pact, type)), never the pact's rows:
    // Prisma's `distinct` reads every row and drops duplicates in the application (a million on a big pact).
    // bounded: the distinct evidence types, a fixed catalog
    const rows = await tx.$queryRawUnsafe<{ evidence_type: string }[]>(
      `WITH RECURSIVE types AS (
        (SELECT evidence_type FROM evidence_items
          WHERE deal_id = $1::uuid AND ${ACTIVE_EVIDENCE_SQL}
          ORDER BY evidence_type LIMIT 1)
        UNION ALL
        SELECT (SELECT evidence_type FROM evidence_items
                 WHERE deal_id = $1::uuid AND evidence_type > types.evidence_type AND ${ACTIVE_EVIDENCE_SQL}
                 ORDER BY evidence_type LIMIT 1)
          FROM types WHERE types.evidence_type IS NOT NULL)
      SELECT evidence_type FROM types WHERE evidence_type IS NOT NULL`,
      dealId,
    );
    return rows.map((row) => row.evidence_type);
  },

  async get(
    tx: TransactionClient,
    dealId: string,
    evidenceId: string,
  ): Promise<EvidenceItemView | null> {
    // void-ok: one item by id, so a citation to withdrawn data still explains what was seen.
    const row = await tx.evidenceItem.findFirst({
      where: { id: evidenceId, dealId },
      select: evidenceSelect,
    });
    return row ? toEvidenceView(row) : null;
  },

  /** Explicit share by a deal lead; recorded with who and when. */
  async share(
    tx: TransactionClient,
    dealId: string,
    evidenceId: string,
    sharedBy: string,
  ): Promise<EvidenceItemView | null> {
    const updated = await tx.evidenceItem.updateMany({
      where: { id: evidenceId, dealId },
      data: { visibility: 'SHARED', sharedBy, sharedAt: new Date() },
    });
    return updated.count === 0 ? null : evidence.get(tx, dealId, evidenceId);
  },

  /**
   * Full lineage: source record → citation → sync run → connection, plus
   * every version/derivation reachable through evidence edges (recursive CTE,
   * depth-bounded). All reads run under RLS, so nothing invisible is reachable.
   */
  async lineage(
    tx: TransactionClient,
    dealId: string,
    evidenceId: string,
  ): Promise<EvidenceLineage | null> {
    // void-ok: lineage explains an item whatever its state, voids included.
    const row = await tx.evidenceItem.findFirst({
      where: { id: evidenceId, dealId },
      select: {
        ...evidenceSelect,
        voids: { select: { sourceUploadId: true, voidedAt: true, restoredAt: true, restoredByUploadId: true }, orderBy: { voidedAt: 'asc' }, take: 50 },
        lastSyncRunId: true,
        citations: {
          select: { id: true, locator: true, quoteHash: true },
          orderBy: { createdAt: 'asc' },
        },
        firstSyncRun: {
          select: {
            id: true,
            connectorVersion: true,
            status: true,
            startedAt: true,
            completedAt: true,
          },
        },
        connection: { select: { id: true, provider: true, displayName: true, mode: true, origin: true } },
      },
    });
    if (!row) return null;
    const related = await tx.$queryRaw<
      {
        evidence_id: string;
        edge_type: EvidenceEdgeType;
        direction: 'OUTGOING' | 'INCOMING';
        depth: number;
      }[]
    >`
      WITH RECURSIVE outgoing AS (
        SELECT e.to_evidence_id AS evidence_id, e.edge_type, 1 AS depth
          FROM evidence_edges e WHERE e.from_evidence_id = ${evidenceId}::uuid
        UNION
        SELECT e.to_evidence_id, e.edge_type, o.depth + 1
          FROM evidence_edges e JOIN outgoing o ON e.from_evidence_id = o.evidence_id
         WHERE o.depth < 25
      ), incoming AS (
        SELECT e.from_evidence_id AS evidence_id, e.edge_type, 1 AS depth
          FROM evidence_edges e WHERE e.to_evidence_id = ${evidenceId}::uuid
        UNION
        SELECT e.from_evidence_id, e.edge_type, i.depth + 1
          FROM evidence_edges e JOIN incoming i ON e.to_evidence_id = i.evidence_id
         WHERE i.depth < 25
      )
      SELECT evidence_id::text, edge_type::text AS edge_type, 'OUTGOING' AS direction, min(depth)::int AS depth
        FROM outgoing GROUP BY evidence_id, edge_type
      UNION ALL
      SELECT evidence_id::text, edge_type::text, 'INCOMING', min(depth)::int
        FROM incoming GROUP BY evidence_id, edge_type
      ORDER BY direction, depth, evidence_id`;
    const { citations, firstSyncRun, connection: { origin, ...connection }, lastSyncRunId, voids, ...item } = row;
    return {
      evidence: toEvidenceView({ ...item, connection: { provider: connection.provider, origin } }),
      citations: citations.map((citation) => ({
        id: citation.id,
        locator: citation.locator as unknown as SourceLocator,
        quoteHash: citation.quoteHash,
      })),
      syncRun: {
        ...firstSyncRun,
        startedAt: firstSyncRun.startedAt?.toISOString() ?? null,
        completedAt: firstSyncRun.completedAt?.toISOString() ?? null,
      },
      lastSeenSyncRunId: lastSyncRunId,
      connection,
      voids: voids.map((entry) => ({
        sourceUploadId: entry.sourceUploadId,
        voidedAt: entry.voidedAt.toISOString(),
        restoredAt: entry.restoredAt?.toISOString() ?? null,
        restoredByUploadId: entry.restoredByUploadId,
      })),
      related: related.map((edge) => ({
        evidenceId: edge.evidence_id,
        edgeType: edge.edge_type,
        direction: edge.direction,
        depth: Number(edge.depth),
      })),
    };
  },
};
