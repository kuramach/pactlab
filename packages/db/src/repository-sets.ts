import {
  CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE,
  createGitHubAdapter,
  createGitHubEvidenceSource,
  GitHubAdapterError,
  githubAuthResolver,
  readAllCommits,
  type AppAuth,
  type FetchLike,
  type SecretStore,
} from '@pactlab/connectors';
import type { EvidenceSource, FindingActor } from '@pactlab/domain';
import type { PrismaClient, TransactionClient } from './client';
import { recordCodeSignalFindings } from './code-signals';
import { decodeCursor, encodeCursor, type PageResult } from './pagination';
import { errorClassOf, executeSyncRun, type SyncRunJob } from './sync';
import { resolveJobContext, withTenant } from './tenant';
import { ACTIVE_EVIDENCE_SQL } from './withdrawal';

/**
 * Repositories of a GitHub account connection (T-056, ADR 0076): one child
 * `github` connection per approved repository, each with its own runs.
 */
export const REPOSITORY_STATES = ['SYNCED', 'ISSUES', 'FAILED', 'RATE_LIMITED', 'RUNNING', 'NEVER', 'REMOVED'] as const;
export type RepositoryState = (typeof REPOSITORY_STATES)[number];

export interface RepositoryRunIssue {
  readonly code: string;
  readonly detail: string;
}

export interface RepositoryEntry {
  readonly connectionId: string;
  readonly repository: string;
  readonly state: RepositoryState;
  readonly lastRun: {
    readonly id: string;
    readonly status: string;
    readonly recordsSeen: number;
    readonly issuesCount: number;
    readonly errorClass: string | null;
    readonly completedAt: string | null;
  } | null;
  /** The latest run's source issues (truncation, unreadable pull requests or checks). */
  readonly issues: readonly RepositoryRunIssue[];
}

interface Row {
  id: string;
  repository: string;
  status: string;
  run_id: string | null;
  run_status: string | null;
  records_seen: number | null;
  issues_count: number | null;
  error_class: string | null;
  completed_at: Date | null;
  issues: unknown;
  state: RepositoryState;
}

/** The state of one repository, from its connection status and latest run (SQL mirrors this). */
const STATE_SQL = `CASE
    WHEN c.status = 'DISABLED' THEN 'REMOVED'
    WHEN r.id IS NULL THEN 'NEVER'
    WHEN r.status IN ('QUEUED', 'RUNNING') THEN 'RUNNING'
    WHEN r.status = 'FAILED' AND r.error_class LIKE '%:RATE_LIMITED' THEN 'RATE_LIMITED'
    WHEN r.status = 'FAILED' THEN 'FAILED'
    WHEN r.issues_count > 0 THEN 'ISSUES'
    ELSE 'SYNCED' END`;

const BASE = `
  SELECT c.id::text AS id, c.config->>'repository' AS repository, c.status::text AS status,
         r.id::text AS run_id, r.status::text AS run_status, r.records_seen, r.issues_count, r.error_class, r.completed_at, r.issues,
         ${STATE_SQL} AS state
    FROM connections c
    LEFT JOIN LATERAL (
      SELECT * FROM sync_runs s WHERE s.connection_id = c.id ORDER BY s.created_at DESC, s.id DESC LIMIT 1
    ) r ON true
   WHERE c.deal_id = $1::uuid AND c.parent_connection_id = $2::uuid`;

function issuesOf(value: unknown): RepositoryRunIssue[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const issue = entry as { code?: unknown; detail?: unknown };
    return typeof issue.code === 'string' && typeof issue.detail === 'string' ? [{ code: issue.code, detail: issue.detail }] : [];
  });
}

function toEntry(row: Row): RepositoryEntry {
  return {
    connectionId: row.id,
    repository: row.repository,
    state: row.state,
    lastRun: row.run_id
      ? {
          id: row.run_id,
          status: row.run_status ?? 'QUEUED',
          recordsSeen: row.records_seen ?? 0,
          issuesCount: row.issues_count ?? 0,
          errorClass: row.error_class,
          completedAt: row.completed_at?.toISOString() ?? null,
        }
      : null,
    issues: issuesOf(row.issues),
  };
}

export const repositorySets = {
  /** Every repository of an account connection, for comparing with a fresh selection. */
  async members(tx: TransactionClient, dealId: string, parentId: string) {
    // bounded: one account connection covers at most MAX_SELECTED_REPOSITORIES repositories (1,000)
    return tx.connection.findMany({ where: { dealId, parentConnectionId: parentId }, orderBy: { createdAt: 'asc' } });
  },

  /** A page of repositories by name, each with its latest run; optionally one state only. */
  async page(
    tx: TransactionClient,
    dealId: string,
    parentId: string,
    request: { cursor?: string | undefined; limit: number; state?: RepositoryState | undefined },
  ): Promise<PageResult<RepositoryEntry>> {
    const after = decodeCursor(request.cursor);
    const rows = await tx.$queryRawUnsafe<Row[]>(
      `WITH entries AS (${BASE})
       SELECT * FROM entries
        WHERE ($3::text IS NULL OR state = $3)
          AND ($4::text IS NULL OR (lower(repository), id) > ($4::text, $5::text))
        ORDER BY lower(repository), id LIMIT $6`,
      dealId, parentId, request.state ?? null, after ? String(after.key) : null, after?.id ?? null, request.limit + 1,
    );
    const [counted] = await tx.$queryRawUnsafe<{ n: bigint }[]>(
      `WITH entries AS (${BASE}) SELECT count(*) AS n FROM entries WHERE ($3::text IS NULL OR state = $3)`,
      dealId, parentId, request.state ?? null,
    );
    const page = rows.slice(0, request.limit);
    const last = page.at(-1);
    return {
      items: page.map(toEntry),
      nextCursor: rows.length > request.limit && last ? encodeCursor(last.repository.toLowerCase(), last.id) : null,
      total: Number(counted?.n ?? 0),
      limit: request.limit,
    };
  },

  /** How many repositories are in each state. */
  async summary(tx: TransactionClient, dealId: string, parentId: string): Promise<Record<RepositoryState, number>> {
    const rows = await tx.$queryRawUnsafe<{ state: RepositoryState; n: bigint }[]>(`WITH entries AS (${BASE}) SELECT state, count(*) AS n FROM entries GROUP BY state`, dealId, parentId);
    const counts = Object.fromEntries(REPOSITORY_STATES.map((state) => [state, 0])) as Record<RepositoryState, number>;
    for (const row of rows) counts[row.state] = Number(row.n);
    return counts;
  },

  /** Repositories (active children) whose latest run did not finish cleanly: what a resume syncs again. */
  async unfinished(tx: TransactionClient, dealId: string, parentId: string): Promise<string[]> {
    // bounded: at most the account connection's repositories (MAX_SELECTED_REPOSITORIES)
    const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`WITH entries AS (${BASE}) SELECT id FROM entries WHERE state IN ('FAILED', 'RATE_LIMITED', 'NEVER') LIMIT 1000`, dealId, parentId);
    return rows.map((row) => row.id);
  },
};

/** Repositories whose code activity a pact has, for the Engineering filter (T-056). */
export async function activityRepositories(tx: TransactionClient, dealId: string): Promise<string[]> {
  // bounded: distinct repositories of one pact, capped below
  const rows = await tx.$queryRawUnsafe<{ repository: string }[]>(
    `SELECT DISTINCT canonical->>'repository' AS repository FROM evidence_items
      WHERE deal_id = $1::uuid AND evidence_type = $2 AND canonical->>'repository' IS NOT NULL AND ${ACTIVE_EVIDENCE_SQL}
      ORDER BY 1 LIMIT 2000`,
    dealId, CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE,
  );
  return rows.map((row) => row.repository);
}

/** What one repository sync needs from its environment: Pactlab's App, the secret store and the HTTP client. */
export interface RepositorySyncDependencies {
  readonly app: AppAuth | null;
  readonly secrets: SecretStore;
  readonly fetch: FetchLike;
}

export type RepositorySyncResult =
  | { readonly status: 'SUCCEEDED' | 'REPLAYED'; readonly syncRunId: string }
  | { readonly status: 'FAILED'; readonly syncRunId: string; readonly errorClass: string }
  | { readonly status: 'RATE_LIMITED'; readonly syncRunId: string; readonly retryAfterMs: number };

/** Longest one repository's write transaction may run (T-055's figure). */
const REPOSITORY_SYNC_TIMEOUT_MS = 30 * 60_000;

/** Who drafts code-signal findings after a sync: the scanner, never a person. */
const CODE_SIGNAL_ACTOR: FindingActor = { kind: 'SYSTEM', component: 'sync:code-signals' };

/**
 * Sync one repository of an account connection: the same replay-safe engine
 * every source uses, then its ghost-commit and key-person drafts. Run by the
 * worker (one job per repository) or inline where no queue is configured.
 * A rate limit returns how long to wait instead of throwing, so the caller
 * defers the job rather than retrying it at once. Never throws for a provider
 * failure: the run records it, and Sources shows it per repository.
 */
export async function runRepositorySync(prisma: PrismaClient, deps: RepositorySyncDependencies, job: SyncRunJob & { readonly requestId: string }): Promise<RepositorySyncResult> {
  const tenant = await resolveJobContext(prisma, job);
  const connection = await withTenant(prisma, tenant, async (tx) => {
    const run = await tx.syncRun.findFirst({ where: { id: job.syncRunId, dealId: job.dealId }, select: { connection: true } });
    return run?.connection ?? null;
  });
  if (!connection) throw new Error('Sync run not found');
  const scope = { organizationId: connection.organizationId, dealId: connection.dealId, connectionId: connection.id, credentialRef: connection.credentialRef };
  const adapter = connection.provider === 'github' ? createGitHubAdapter(connection.mode, connection.config, { resolveAuth: githubAuthResolver(deps), fetch: deps.fetch }) : null;
  const source: EvidenceSource = adapter
    ? createGitHubEvidenceSource(adapter, scope)
    : {
        provider: connection.provider,
        version: 'unreadable',
        pull: () => Promise.reject(new GitHubAdapterError('UNKNOWN_REPOSITORY', 'This connection is not a readable repository')),
      };
  try {
    const outcome = await executeSyncRun(prisma, job, source, { timeoutMs: REPOSITORY_SYNC_TIMEOUT_MS, notifySuccess: false });
    if (outcome.replayed) return { status: 'REPLAYED', syncRunId: outcome.syncRunId };
  } catch (error) {
    if (error instanceof GitHubAdapterError && error.code === 'RATE_LIMITED') return { status: 'RATE_LIMITED', syncRunId: job.syncRunId, retryAfterMs: error.retryAfterMs ?? 60_000 };
    return { status: 'FAILED', syncRunId: job.syncRunId, errorClass: errorClassOf(error) };
  }
  if (adapter) {
    try {
      const head = await adapter.head(scope);
      await recordCodeSignalFindings(prisma, tenant, {
        dealId: job.dealId,
        connectionId: connection.id,
        head,
        commits: await readAllCommits(adapter, scope),
        identityMap: await adapter.identityMap(scope),
        actor: CODE_SIGNAL_ACTOR,
        requestId: job.requestId,
      });
    } catch {
      // The run succeeded; a repository whose commits cannot be read again simply gets no drafts this time.
    }
  }
  return { status: 'SUCCEEDED', syncRunId: job.syncRunId };
}
