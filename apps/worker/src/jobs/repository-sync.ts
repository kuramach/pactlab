import { jobEnvelopeSchema } from '@pactlab/contracts';
import { runRepositorySync, SYNC_RUN_JOB_TYPE, type RepositorySyncDependencies } from '@pactlab/db';
import { z } from 'zod';
import type { JobDependencies, JobOutcome } from './noop';

const payloadSchema = z.strictObject({
  syncRunId: z.uuid(),
  /** How many times this repository has waited out a rate limit already. */
  deferrals: z.number().int().min(0).max(100).default(0),
});

/** A repository waits out GitHub's rate limit at most this many times before a person resumes it. */
export const MAX_RATE_LIMIT_DEFERRALS = 6;
/** Never wait less than this, so a mis-set clock cannot turn deferral into a tight loop. */
const MIN_DEFERRAL_MS = 30_000;
/** Nor more than an hour: GitHub's primary limit resets hourly. */
const MAX_DEFERRAL_MS = 60 * 60_000;

/**
 * One repository of a GitHub account (T-056, ADR 0076), requested by the API.
 * Replay-safe: the engine skips a run that already succeeded and matches
 * records by content hash. A provider failure is recorded on the run and the
 * job completes (Sources shows it; one repository never stops the others). A
 * rate limit defers this job until the limit resets, a bounded number of
 * times, instead of retrying it at once.
 */
export async function processRepositorySyncJob(deps: JobDependencies, input: unknown): Promise<JobOutcome> {
  const envelope = jobEnvelopeSchema.parse(input);
  if (envelope.type !== SYNC_RUN_JOB_TYPE) throw new Error('Unexpected job type for repository sync handler');
  const payload = payloadSchema.parse(envelope.payload);
  if (!deps.github) throw new Error('Repository syncs are not configured on this worker');
  const github: RepositorySyncDependencies = deps.github;
  const result = await runRepositorySync(deps.prisma, github, {
    organizationId: envelope.organizationId,
    dealId: envelope.dealId,
    requestedBy: envelope.requestedBy,
    syncRunId: payload.syncRunId,
    requestId: envelope.correlationId,
  });
  if (result.status === 'RATE_LIMITED' && deps.defer && payload.deferrals < MAX_RATE_LIMIT_DEFERRALS) {
    const delayMs = Math.min(MAX_DEFERRAL_MS, Math.max(MIN_DEFERRAL_MS, result.retryAfterMs));
    await deps.defer(
      { ...envelope, idempotencyKey: `${envelope.idempotencyKey}:deferred:${payload.deferrals + 1}`, payload: { ...payload, deferrals: payload.deferrals + 1 } },
      delayMs,
    );
  }
  return { jobRunId: result.syncRunId, replayed: result.status === 'REPLAYED' };
}
