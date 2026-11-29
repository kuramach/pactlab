import { jobEnvelopeSchema, NOOP_JOB_TYPE, type JobEnvelope } from '@pactlab/contracts';
import type { SigningProvider, SigningProviderName } from '@pactlab/connectors';
import { jobRuns, resolveJobContext, withTenant, type PrismaClient, type RepositorySyncDependencies, type TenantObjectStore } from '@pactlab/db';

export interface JobDependencies {
  prisma: PrismaClient;
  /** Uploaded originals (background imports). Fails closed where none is configured. */
  objectStore?: TenantObjectStore;
  /** The adapters the signing sweep polls through (T-144), by the provider an envelope was sent with. */
  signingProviders?: Partial<Record<SigningProviderName, SigningProvider>>;
  /** GitHub access for repository syncs (T-056): Pactlab's App, the secret store and the HTTP client. */
  github?: RepositorySyncDependencies;
  /** Put a job back on the queue to run after `delayMs` (a rate limit's wait), under a new idempotency key. */
  defer?: (envelope: JobEnvelope, delayMs: number) => Promise<void>;
}

export interface JobOutcome {
  jobRunId: string;
  replayed: boolean;
}

/**
 * No-op job proving the pipeline end to end: validate the job contract,
 * re-establish tenant context from the envelope, record an idempotent run.
 */
export async function processNoopJob(deps: JobDependencies, input: unknown): Promise<JobOutcome> {
  const envelope: JobEnvelope = jobEnvelopeSchema.parse(input);
  if (envelope.type !== NOOP_JOB_TYPE) throw new Error(`Unexpected job type for noop handler`);

  const tenant = await resolveJobContext(deps.prisma, envelope);
  return withTenant(deps.prisma, tenant, async (tx) => {
    const run = await jobRuns.start(tx, envelope);
    if (!run.replayed) await jobRuns.complete(tx, run.id, 'SUCCEEDED');
    return { jobRunId: run.id, replayed: run.replayed };
  });
}
