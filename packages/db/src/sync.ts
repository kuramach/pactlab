import { THIRD_PARTY_CONFIRMATION_PROVIDER, canonicalJson, isCounterpartyRole, newId, type EvidenceSource, type NormalizedEvidence, type StoredEvidenceVisibility, type ProviderResponse } from '@pactlab/domain';
import { appendAuditEvent, enqueueOutboxEvent } from './audit';
import type { PrismaClient, TransactionClient } from './client';
import { sha256Hex } from './hash';
import { contributorDirectory } from './people';
import { resolveJobContext, withTenant } from './tenant';

export const SYNC_RUN_JOB_TYPE = 'evidence.sync_run';

/** Job payload: everything else is re-read from the database under RLS. */
export interface SyncRunJob {
  organizationId: string;
  dealId: string;
  requestedBy: string;
  syncRunId: string;
}

export interface SyncRunOutcome {
  syncRunId: string;
  /** True when the run had already completed; nothing was written. */
  replayed: boolean;
  recordsSeen: number;
  recordsCreated: number;
  recordsUnchanged: number;
  issuesCount: number;
}

export function evidenceContentHash(record: NormalizedEvidence): string {
  return sha256Hex(
    canonicalJson({ evidenceType: record.evidenceType, canonical: { ...record.canonical } }),
  );
}

async function ingestRecord(
  tx: TransactionClient,
  run: { id: string; organizationId: string; dealId: string; connectionId: string },
  visibility: StoredEvidenceVisibility,
  record: NormalizedEvidence,
  provenance: { trustLevel: number; providerPullId: string } | null = null,
): Promise<{ outcome: 'CREATED' | 'UNCHANGED'; evidenceItemId: string }> {
  const contentHash = evidenceContentHash(record);
  // void-ok: ingestion matches a record's identity, voided or not; a later import restores what it reads again.
  const existing = await tx.evidenceItem.findUnique({
    where: {
      organizationId_dealId_connectionId_sourceRecordId_contentHash: {
        organizationId: run.organizationId,
        dealId: run.dealId,
        connectionId: run.connectionId,
        sourceRecordId: record.sourceRecordId,
        contentHash,
      },
    },
    select: { id: true },
  });
  if (existing) {
    await tx.evidenceItem.update({ where: { id: existing.id }, data: { lastSyncRunId: run.id } });
    return { outcome: 'UNCHANGED', evidenceItemId: existing.id };
  }

  // Changed content for a known record becomes a new version, never an overwrite.
  // void-ok: lineage links the new version to the previous one, whatever its state.
  const previous = await tx.evidenceItem.findFirst({
    where: { connectionId: run.connectionId, sourceRecordId: record.sourceRecordId },
    orderBy: { id: 'desc' },
    select: { id: true },
  });
  const created = await tx.evidenceItem.create({
    data: {
      organizationId: run.organizationId,
      dealId: run.dealId,
      connectionId: run.connectionId,
      firstSyncRunId: run.id,
      lastSyncRunId: run.id,
      evidenceType: record.evidenceType,
      sourceSystem: record.sourceSystem,
      sourceRecordId: record.sourceRecordId,
      observedAt: record.observedAt ? new Date(record.observedAt) : null,
      canonical: { ...record.canonical },
      contentHash,
      visibility,
      ...(provenance ? { trustLevel: provenance.trustLevel, providerPullId: provenance.providerPullId } : {}),
    },
    select: { id: true },
  });
  await tx.citation.create({
    data: {
      organizationId: run.organizationId,
      dealId: run.dealId,
      evidenceItemId: created.id,
      locator: { ...record.locator },
      quoteHash: sha256Hex(record.quote),
    },
  });
  if (previous) {
    await tx.evidenceEdge.create({
      data: {
        organizationId: run.organizationId,
        dealId: run.dealId,
        fromEvidenceId: created.id,
        toEvidenceId: previous.id,
        edgeType: 'SUPERSEDES',
        reason: 'Source record content changed between syncs',
      },
    });
  }
  return { outcome: 'CREATED', evidenceItemId: created.id };
}

/** Rows per insert when recording which evidence a run read. */
const RUN_EVIDENCE_BATCH = 5_000;

/** The trust level of a record pulled server to server from a verified source (T-200, ADR 0078 §1). */
export const PULLED_TRUST_LEVEL = 4;

/**
 * Record each provider response a verified-source pull read (T-200): endpoint, time, request id and the
 * SHA-256 of the exact body. Returns the stored id per response key. Bodies are not stored here.
 */
async function recordProviderPulls(
  tx: TransactionClient,
  run: { id: string; organizationId: string; dealId: string; connectionId: string },
  responses: readonly ProviderResponse[],
  objectKeys: ReadonlyMap<string, string>,
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  if (responses.length === 0) return ids;
  const rows = responses.map((response) => {
    const id = newId();
    ids.set(response.key, id);
    return {
      id,
      organizationId: run.organizationId,
      dealId: run.dealId,
      connectionId: run.connectionId,
      syncRunId: run.id,
      pullKey: response.key,
      provider: response.provider,
      accountRef: response.accountRef,
      endpoint: response.endpoint.slice(0, 2000),
      pulledAt: new Date(response.pulledAt),
      requestId: response.requestId?.slice(0, 200) ?? null,
      httpStatus: response.httpStatus,
      bytes: response.bytes,
      responseSha256: response.sha256,
      objectKey: objectKeys.get(response.key) ?? null,
    };
  });
  await tx.providerPull.createMany({ data: rows });
  return ids;
}

/**
 * Record every evidence item the run read, created or unchanged (T-154): a
 * withdrawn import voids only what no active import still holds.
 */
async function recordRunEvidence(
  tx: TransactionClient,
  run: { id: string; organizationId: string; dealId: string },
  evidenceItemIds: readonly string[],
): Promise<void> {
  const unique = [...new Set(evidenceItemIds)];
  for (let start = 0; start < unique.length; start += RUN_EVIDENCE_BATCH) {
    await tx.syncRunEvidence.createMany({
      data: unique.slice(start, start + RUN_EVIDENCE_BATCH).map((evidenceItemId) => ({
        organizationId: run.organizationId,
        dealId: run.dealId,
        syncRunId: run.id,
        evidenceItemId,
      })),
      skipDuplicates: true,
    });
  }
}

/**
 * Execute one sync run. Replay-safe: a completed run is returned untouched;
 * an interrupted run can be re-executed; unchanged records are matched by
 * (connection, source record id, content hash) and never duplicated.
 * Runs as a BullMQ job handler or inline; the tenant context is always
 * re-established from the job and re-checked against deal membership.
 */
/** Optional hooks for long runs: report progress outside the run's transaction, and allow it longer. */
export interface SyncRunOptions {
  /** Called every `PROGRESS_EVERY` records written, and once at the end. Must not use the run's transaction. */
  onProgress?: (written: number, total: number) => Promise<void>;
  /** Transaction timeout for the write phase (Prisma's default is 5 s). */
  timeoutMs?: number;
  /**
   * Tell the person who started it when the run finishes (default). A
   * repository of a large account syncs as one run each (T-056): its
   * successes are shown on Sources instead of hundreds of notifications;
   * failures are always told.
   */
  notifySuccess?: boolean;
  /**
   * Verified sources only (T-200): keep each provider response's exact body (encrypted, outside the
   * database) before its pull is recorded. Returns the object key per response key.
   */
  retainResponses?: (responses: readonly ProviderResponse[]) => Promise<ReadonlyMap<string, string>>;
}

/** Source issues kept on a run (T-056); the count is always complete. */
export const MAX_STORED_ISSUES = 25;

/** The class of a failure, with a provider adapter's code when it has one (`GitHubAdapterError:RATE_LIMITED`). */
export function errorClassOf(error: unknown): string {
  if (!(error instanceof Error)) return 'Unknown';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && /^[A-Z][A-Z_]{1,39}$/.test(code) ? `${error.name}:${code}` : error.name;
}

export const PROGRESS_EVERY = 1_000;

export async function executeSyncRun(
  prisma: PrismaClient,
  job: SyncRunJob,
  source: EvidenceSource,
  options: SyncRunOptions = {},
): Promise<SyncRunOutcome> {
  const tenant = await resolveJobContext(prisma, job);

  const run = await withTenant(prisma, tenant, async (tx) => {
    const found = await tx.syncRun.findFirst({
      where: { id: job.syncRunId, dealId: job.dealId },
      include: {
        connection: { select: { provider: true, evidenceVisibility: true, status: true, origin: true } },
      },
    });
    if (!found) throw new Error('Sync run not found');
    if (found.status === 'SUCCEEDED') return { ...found, alreadyDone: true };
    if (found.connection.provider !== source.provider)
      throw new Error('Source does not match connection provider');
    if (found.connection.status !== 'ACTIVE') throw new Error('Connection is disabled');
    await tx.syncRun.update({
      where: { id: found.id },
      data: { status: 'RUNNING', startedAt: new Date(), errorClass: null },
    });
    return { ...found, alreadyDone: false };
  });
  if (run.alreadyDone) {
    return {
      syncRunId: run.id,
      replayed: true,
      recordsSeen: run.recordsSeen,
      recordsCreated: run.recordsCreated,
      recordsUnchanged: run.recordsUnchanged,
      issuesCount: run.issuesCount,
    };
  }

  try {
    const pull = await source.pull();
    // Only a verified source, or a counterparty's own answer (T-200h), records provider responses; a record
    // naming none is never level 4.
    const responses = run.connection.origin === 'VERIFIED_SOURCE' || run.connection.provider === THIRD_PARTY_CONFIRMATION_PROVIDER ? (pull.responses ?? []) : [];
    const objectKeys = responses.length > 0 && options.retainResponses ? await options.retainResponses(responses) : new Map<string, string>();
    return await withTenant(prisma, tenant, async (tx) => {
      // Serialize concurrent executions of the same run; the loser sees SUCCEEDED.
      const [locked] = await tx.$queryRaw<{ status: string }[]>`
        SELECT status::text FROM sync_runs WHERE id = ${run.id}::uuid FOR UPDATE`;
      if (locked?.status === 'SUCCEEDED') {
        const done = await tx.syncRun.findUniqueOrThrow({ where: { id: run.id } });
        return {
          syncRunId: run.id,
          replayed: true,
          recordsSeen: done.recordsSeen,
          recordsCreated: done.recordsCreated,
          recordsUnchanged: done.recordsUnchanged,
          issuesCount: done.issuesCount,
        };
      }
      let created = 0;
      let unchanged = 0;
      const read: string[] = [];
      const pullIds = await recordProviderPulls(tx, run, responses, objectKeys);
      for (const [index, record] of pull.records.entries()) {
        const pullId = record.responseKey ? pullIds.get(record.responseKey) : undefined;
        const ingested = await ingestRecord(tx, run, run.connection.evidenceVisibility, record, pullId ? { trustLevel: PULLED_TRUST_LEVEL, providerPullId: pullId } : null);
        read.push(ingested.evidenceItemId);
        if (ingested.outcome === 'CREATED') created += 1;
        else unchanged += 1;
        if (options.onProgress && (index + 1) % PROGRESS_EVERY === 0) await options.onProgress(index + 1, pull.records.length);
      }
      await recordRunEvidence(tx, run, read);
      if (options.onProgress) await options.onProgress(pull.records.length, pull.records.length);
      // People behind the records go to the gated directory — only when a
      // buyer-side member runs the sync (target contributors cannot see it).
      if (pull.people?.length) {
        const requester = await tx.dealMembership.findFirst({
          where: { dealId: run.dealId, userId: job.requestedBy, status: 'ACTIVE' },
          select: { role: true },
        });
        if (requester && !isCounterpartyRole(requester.role)) {
          await contributorDirectory.upsert(tx, { organizationId: run.organizationId, dealId: run.dealId }, pull.people);
        }
      }
      const counts = {
        recordsSeen: pull.records.length,
        recordsCreated: created,
        recordsUnchanged: unchanged,
        issuesCount: pull.issues.length,
      };
      await tx.syncRun.update({
        where: { id: run.id },
        data: {
          ...counts,
          issues: pull.issues.slice(0, MAX_STORED_ISSUES).map((issue) => ({ code: issue.code, dataset: issue.dataset, row: issue.row, detail: issue.detail.slice(0, 300) })),
          status: 'SUCCEEDED',
          connectorVersion: source.version,
          completedAt: new Date(),
        },
      });
      await appendAuditEvent(tx, {
        organizationId: run.organizationId,
        dealId: run.dealId,
        actorUserId: job.requestedBy,
        action: 'sync_run.completed',
        targetType: 'sync_run',
        targetId: run.id,
        outcome: 'SUCCEEDED',
        requestId: run.correlationId,
        // T-145: the person who started the sync hears it finished, in their digest.
        ...(options.notifySuccess === false
          ? {}
          : { notify: { type: 'SYNC_FINISHED', dedupeKey: `sync:${run.id}:finished`, visibility: 'SHARED', audience: 'USERS', users: [job.requestedBy], includeActor: true } as const }),
      });
      await enqueueOutboxEvent(tx, {
        organizationId: run.organizationId,
        dealId: run.dealId,
        aggregateType: 'sync_run',
        aggregateId: run.id,
        eventType: 'evidence.synced',
        payload: { syncRunId: run.id, connectionId: run.connectionId, ...counts },
        idempotencyKey: `sync_run:${run.id}:completed`,
      });
      return { syncRunId: run.id, replayed: false, ...counts };
    }, options.timeoutMs ? { timeoutMs: options.timeoutMs } : undefined);
  } catch (error) {
    await withTenant(prisma, tenant, async (tx) => {
      await tx.syncRun.updateMany({
        where: { id: run.id, status: { not: 'SUCCEEDED' } },
        data: {
          status: 'FAILED',
          errorClass: errorClassOf(error),
          completedAt: new Date(),
        },
      });
      await appendAuditEvent(tx, {
        organizationId: run.organizationId,
        dealId: run.dealId,
        actorUserId: job.requestedBy,
        action: 'sync_run.completed',
        targetType: 'sync_run',
        targetId: run.id,
        outcome: 'FAILED',
        requestId: run.correlationId,
        // T-125, T-145: a failed sync is never silent; its starter hears of it.
        notify: { type: 'SYNC_FAILED', dedupeKey: `sync:${run.id}:failed`, visibility: 'SHARED', audience: 'USERS', users: [job.requestedBy], includeActor: true },
      });
    });
    throw error;
  }
}
