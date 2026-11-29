import { ANONYMOUS_CREDENTIAL_REF, MemorySecretStore, type FetchLike } from '@pactlab/connectors';
import { SYNC_RUN_JOB_TYPE, syncRuns, withTenant } from '@pactlab/db';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
import type { JobEnvelope } from '@pactlab/contracts';
import { newId } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_RATE_LIMIT_DEFERRALS, processRepositorySyncJob } from '../src/jobs/repository-sync';

// Each test runs a full repository sync on PGlite; on a busy CI runner one took 5.3 s against vitest's 5 s default (2026-11-29).
describe('evidence.sync_run job (one repository of a GitHub account, T-056)', { timeout: 30_000 }, () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  const fixtureDeps = { app: null, secrets: new MemorySecretStore(), fetch: (async () => new Response(null, { status: 500 })) as FetchLike };

  /** An account connection with one repository, and a queued run for it, as the API leaves them. */
  async function queued(tenant: SyntheticTenant, repository: string, live = false) {
    return withTenant(db.prisma, tenant.context, async (tx) => {
      const base = { organizationId: tenant.organizationId, dealId: tenant.dealId, mode: live ? ('LIVE' as const) : ('FIXTURE' as const), credentialRef: live ? ANONYMOUS_CREDENTIAL_REF : null, evidenceVisibility: 'BUYER_ONLY' as const, createdBy: tenant.userId };
      const account = await tx.connection.create({ data: { ...base, provider: 'github_org', displayName: 'twinco', config: { owner: repository.split('/')[0] ?? '' } } });
      const child = await tx.connection.create({ data: { ...base, provider: 'github', displayName: repository, config: { repository }, parentConnectionId: account.id } });
      const { run } = await syncRuns.request(tx, { organizationId: tenant.organizationId, dealId: tenant.dealId, connectionId: child.id, connectorVersion: 'github-fixture-3', idempotencyKey: `test:${child.id}`, requestedBy: tenant.userId, correlationId: 'test' });
      return { syncRunId: run.id, connectionId: child.id };
    });
  }

  const envelope = (tenant: SyntheticTenant, syncRunId: string, deferrals = 0, overrides: Record<string, unknown> = {}) => ({
    jobId: newId(),
    organizationId: tenant.organizationId,
    dealId: tenant.dealId,
    type: SYNC_RUN_JOB_TYPE,
    schemaVersion: 1,
    idempotencyKey: `repository-sync:${syncRunId}`,
    attempt: 0,
    requestedBy: tenant.userId,
    correlationId: 'test',
    payload: { syncRunId, deferrals },
    ...overrides,
  });

  const run = async (id: string) => (await db.owner.query<{ status: string; error_class: string | null; issues: unknown }>(`SELECT status, error_class, issues FROM sync_runs WHERE id = $1`, [id])).rows[0];
  const evidence = async (connectionId: string) => (await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM evidence_items WHERE connection_id = $1`, [connectionId])).rows[0]?.n ?? 0;

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
  }, 60_000);

  afterAll(async () => {
    await db?.stop();
  });

  it('syncs the repository, drafts its code signals, and a replayed job writes nothing twice', async () => {
    const job = await queued(a, 'twinco/api');
    const first = await processRepositorySyncJob({ prisma: db.prisma, github: fixtureDeps }, envelope(a, job.syncRunId));
    expect(first).toEqual({ jobRunId: job.syncRunId, replayed: false });
    expect(await run(job.syncRunId)).toMatchObject({ status: 'SUCCEEDED', error_class: null });
    const written = await evidence(job.connectionId);
    expect(written).toBeGreaterThan(10);
    const findings = await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM findings WHERE deal_id = $1 AND fingerprint LIKE 'key-person:%'`, [a.dealId]);
    expect(findings.rows[0]?.n).toBeGreaterThan(0);
    expect(await processRepositorySyncJob({ prisma: db.prisma, github: fixtureDeps }, envelope(a, job.syncRunId))).toEqual({ jobRunId: job.syncRunId, replayed: true });
    expect(await evidence(job.connectionId)).toBe(written);
  });

  it('records a repository it cannot read and completes, so the others carry on', async () => {
    const job = await queued(a, 'twinco/vault');
    await expect(processRepositorySyncJob({ prisma: db.prisma, github: fixtureDeps }, envelope(a, job.syncRunId))).resolves.toMatchObject({ replayed: false });
    expect(await run(job.syncRunId)).toMatchObject({ status: 'FAILED', error_class: 'GitHubAdapterError:PERMISSION_DENIED' });
  });

  it('keeps the source issues a run reported', async () => {
    const job = await queued(a, 'scaleco/infra-config');
    await processRepositorySyncJob({ prisma: db.prisma, github: fixtureDeps }, envelope(a, job.syncRunId));
    const done = await run(job.syncRunId);
    expect(done?.status).toBe('SUCCEEDED');
    expect(done?.issues).toEqual([expect.objectContaining({ code: 'PERMISSION_DENIED', detail: expect.stringContaining('Pull requests') })]);
  });

  it('waits out a rate limit by deferring the job, a bounded number of times, never retrying at once', async () => {
    const now = Math.floor(Date.now() / 1000);
    const limited: FetchLike = async () => new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(now + 900) } });
    const job = await queued(a, 'acme/api', true);
    const deferred: { envelope: JobEnvelope; delayMs: number }[] = [];
    const deps = { prisma: db.prisma, github: { ...fixtureDeps, fetch: limited }, defer: async (next: JobEnvelope, delayMs: number) => void deferred.push({ envelope: next, delayMs }) };
    await processRepositorySyncJob(deps, envelope(a, job.syncRunId));
    expect(await run(job.syncRunId)).toMatchObject({ status: 'FAILED', error_class: 'GitHubAdapterError:RATE_LIMITED' });
    expect(deferred).toHaveLength(1);
    expect(deferred[0]?.delayMs).toBeGreaterThan(800_000);
    expect(deferred[0]?.envelope).toMatchObject({ idempotencyKey: `repository-sync:${job.syncRunId}:deferred:1`, payload: { syncRunId: job.syncRunId, deferrals: 1 } });
    // At the cap a person resumes it from Sources instead.
    await processRepositorySyncJob(deps, envelope(a, job.syncRunId, MAX_RATE_LIMIT_DEFERRALS));
    expect(deferred).toHaveLength(1);
  });

  it('refuses a job for another tenant’s deal', async () => {
    const job = await queued(a, 'twinco/web');
    await expect(processRepositorySyncJob({ prisma: db.prisma, github: fixtureDeps }, envelope(a, job.syncRunId, 0, { requestedBy: b.userId }))).rejects.toThrow();
    expect(await run(job.syncRunId)).toMatchObject({ status: 'QUEUED' });
  });
});
