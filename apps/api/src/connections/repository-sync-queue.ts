import { DEFAULT_JOB_QUEUE, jobEnvelopeSchema, queueJobId } from '@pactlab/contracts';
import { runRepositorySync, SYNC_RUN_JOB_TYPE, type PrismaClient, type RepositorySyncDependencies } from '@pactlab/db';
import { newId } from '@pactlab/domain';
import { Queue } from 'bullmq';

/** One repository's sync run to execute (T-056): ids only; everything else is re-read under RLS. */
export interface RepositorySyncJob {
  readonly organizationId: string;
  readonly dealId: string;
  readonly requestedBy: string;
  readonly syncRunId: string;
  readonly correlationId: string;
}

/** Where repository sync runs go: the worker's queue, or the API process itself. */
export interface RepositorySyncQueue {
  enqueue(jobs: readonly RepositorySyncJob[]): Promise<void>;
}

export const REPOSITORY_SYNC_QUEUE = Symbol('REPOSITORY_SYNC_QUEUE');

/** At most this many repositories sync at once in the API process. */
export const INLINE_SYNC_CONCURRENCY = 4;

/**
 * Runs repository syncs in the API process, in the background, a few at a
 * time (no queue configured, or the worker cannot read GitHub yet). Each run
 * records its own outcome; a failure in one never stops the others. A rate
 * limit is recorded and waits for a person's resume: nothing is retried here.
 */
export class InlineRepositorySyncQueue implements RepositorySyncQueue {
  private readonly pending: RepositorySyncJob[] = [];
  private active = 0;
  private waiters: (() => void)[] = [];

  constructor(
    private readonly prisma: PrismaClient,
    private readonly deps: RepositorySyncDependencies,
    private readonly concurrency = INLINE_SYNC_CONCURRENCY,
  ) {}

  async enqueue(jobs: readonly RepositorySyncJob[]): Promise<void> {
    this.pending.push(...jobs);
    while (this.active < this.concurrency && this.pending.length > 0) this.start();
  }

  private start(): void {
    const job = this.pending.shift();
    if (!job) return;
    this.active += 1;
    runRepositorySync(this.prisma, this.deps, { ...job, requestId: job.correlationId })
      // handled: the run is FAILED with its error class, shown per repository on Sources.
      .catch(() => undefined)
      .finally(() => {
        this.active -= 1;
        if (this.pending.length > 0) this.start();
        else if (this.active === 0) for (const resolve of this.waiters.splice(0)) resolve();
      });
  }

  /** Resolves when nothing is left to run (tests). */
  settled(): Promise<void> {
    return this.active === 0 && this.pending.length === 0 ? Promise.resolve() : new Promise((resolve) => this.waiters.push(resolve));
  }
}

/**
 * Hands each repository to the worker as its own `evidence.sync_run` job.
 * The job id comes from the run's idempotency key, so asking twice queues once.
 */
export class BullMqRepositorySyncQueue implements RepositorySyncQueue {
  private readonly queue: Queue;

  constructor(redisUrl: string) {
    this.queue = new Queue(DEFAULT_JOB_QUEUE, {
      connection: { url: redisUrl, maxRetriesPerRequest: null },
      defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: { age: 86_400, count: 5_000 }, removeOnFail: false },
    });
  }

  async enqueue(jobs: readonly RepositorySyncJob[]): Promise<void> {
    for (const job of jobs) {
      const envelope = jobEnvelopeSchema.parse({
        jobId: newId(),
        organizationId: job.organizationId,
        dealId: job.dealId,
        type: SYNC_RUN_JOB_TYPE,
        schemaVersion: 1,
        idempotencyKey: `repository-sync:${job.syncRunId}`,
        attempt: 0,
        requestedBy: job.requestedBy,
        correlationId: job.correlationId,
        payload: { syncRunId: job.syncRunId, deferrals: 0 },
      });
      await this.queue.add(envelope.type, envelope, { jobId: queueJobId(envelope) });
    }
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}
