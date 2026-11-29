import type { CommitMetadata, ContributorIdentity } from '@pactlab/domain';
import { z } from 'zod';
import type { ConnectionScope, ProviderAdapter } from '../contract';
import { lookbackMonthsSchema, type LookbackMonths } from '../lookback';

export const GITHUB_PROVIDER = 'github';

/** Non-secret connection settings. Identical in FIXTURE and LIVE mode. */
export const githubConnectionConfigSchema = z.strictObject({
  // `owner/name`: GitHub owners are letters, digits and hyphens; a name may hold
  // dots but is never `.` or `..`, so a repository can never become a URL path walk.
  repository: z
    .string()
    .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]{1,100}$/)
    .refine((value) => !['.', '..'].includes(value.split('/')[1] ?? ''), 'Not a repository name'),
  /** Months of history to read; unset is 24 and `ALL` is an explicit choice (T-169). */
  lookbackMonths: lookbackMonthsSchema.optional(),
});
export type GitHubConnectionConfig = z.infer<typeof githubConnectionConfigSchema>;

/**
 * One GitHub connection over many repositories (T-056, ADR 0076): the account
 * (organization or user) and, for token and public reads, the repositories
 * the seller approved. An App connection's selection is the installation's own.
 */
export const GITHUB_ORG_PROVIDER = 'github_org';
/** Repositories one connection may cover; a larger installation is reported as truncated. */
export const MAX_SELECTED_REPOSITORIES = 1_000;
/** Repositories listed by hand (token or public); GitHub's own token request takes at most 500 names. */
export const MAX_LISTED_REPOSITORIES = 500;
export const githubOwnerSchema = z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
export const githubOrganizationConfigSchema = z
  .strictObject({
    owner: githubOwnerSchema,
    repositories: z.array(githubConnectionConfigSchema.shape.repository).min(1).max(MAX_LISTED_REPOSITORIES).optional(),
    lookbackMonths: lookbackMonthsSchema.optional(),
  })
  .refine(
    (config) => (config.repositories ?? []).every((repository) => repository.toLowerCase().startsWith(`${config.owner.toLowerCase()}/`)),
    'Every repository belongs to the connected account',
  )
  .refine((config) => new Set((config.repositories ?? []).map((repository) => repository.toLowerCase())).size === (config.repositories ?? []).length, 'Repositories are listed once');
export type GitHubOrganizationConfig = z.infer<typeof githubOrganizationConfigSchema>;

/** A repository the seller let Pactlab read: from the App installation, or listed with a token. */
export interface SelectedRepository {
  readonly repository: string;
  readonly private: boolean;
  readonly archived: boolean;
}

export interface RepositorySelection {
  readonly owner: string;
  /** ALL / SELECTED: the installation's own setting; LISTED: repositories given with a token or as public. */
  readonly selection: 'ALL' | 'SELECTED' | 'LISTED';
  readonly repositories: readonly SelectedRepository[];
  /** More repositories than `MAX_SELECTED_REPOSITORIES`; only the first are covered. */
  readonly truncated: boolean;
}

/**
 * Repository permissions a read-only GitHub App installation needs:
 * metadata (always granted), contents to list commits, pull requests and
 * checks for review and CI evidence (T-082).
 */
export const GITHUB_REQUIRED_PERMISSIONS = ['metadata:read', 'contents:read', 'pull_requests:read', 'checks:read'] as const;
/** Without these the commit history cannot be read at all; the others only narrow the evidence. */
export const GITHUB_CORE_PERMISSIONS = ['metadata:read', 'contents:read'] as const;

export interface RepositoryHead {
  readonly repository: string;
  readonly defaultBranch: string;
  readonly headSha: string;
}

export interface CommitPage {
  readonly commits: readonly CommitMetadata[];
  readonly nextCursor: string | null;
}

/** A pull request at metadata level: no diff, no body, no comments. */
export interface PullRequestMetadata {
  readonly number: number;
  readonly state: 'OPEN' | 'CLOSED' | 'MERGED';
  readonly draft: boolean;
  /** Sanitized (see `sanitizeMessage`); carries issue keys. */
  readonly title: string | null;
  readonly authorIdentity: string;
  readonly createdAt: string;
  readonly closedAt: string | null;
  readonly mergedAt: string | null;
  readonly headSha: string;
  readonly baseBranch: string;
}

export interface PullRequestPage {
  readonly pullRequests: readonly PullRequestMetadata[];
  readonly nextCursor: string | null;
}

/** Submitted reviews on one pull request, counted by outcome; reviewers by identity only. */
export interface ReviewSummary {
  readonly number: number;
  readonly approvals: number;
  readonly changesRequested: number;
  readonly commented: number;
  readonly reviewerIdentities: readonly string[];
}

/** Check runs on one commit, counted by outcome. */
export interface CheckSummary {
  readonly sha: string;
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly pending: number;
  /** Neutral, skipped or cancelled: ran, but neither passed nor failed. */
  readonly other: number;
}

/**
 * Normalized read-only repository interface. Commit, pull-request, review
 * and check metadata — the adapter never returns file contents, diffs or
 * archives.
 */
export interface GitHubAdapter extends ProviderAdapter<CommitMetadata> {
  readonly version: string;
  /** Months of history this connection reads; unset means the 24-month default. */
  readonly lookbackMonths?: LookbackMonths;
  head(scope: ConnectionScope): Promise<RepositoryHead>;
  listCommits(
    scope: ConnectionScope,
    options: { cursor: string | null; limit: number },
  ): Promise<CommitPage>;
  /** Target-supplied identity map used for ghost-commit attribution. */
  identityMap(scope: ConnectionScope): Promise<readonly ContributorIdentity[]>;
  /** Pull requests, newest first. */
  listPullRequests(scope: ConnectionScope, options: { cursor: string | null; limit: number }): Promise<PullRequestPage>;
  pullRequestReviews(scope: ConnectionScope, number: number): Promise<ReviewSummary>;
  checkRuns(scope: ConnectionScope, sha: string): Promise<CheckSummary>;
}

export class GitHubAdapterError extends Error {
  constructor(
    readonly code:
      | 'NOT_ENABLED'
      | 'UNKNOWN_REPOSITORY'
      | 'PERMISSION_DENIED'
      | 'INVALID_CURSOR'
      | 'NO_CREDENTIAL'
      | 'NOT_INSTALLED'
      | 'RATE_LIMITED'
      | 'UNAVAILABLE',
    message: string,
    /** RATE_LIMITED only: how long GitHub asked us to wait (`retry-after`, or until `x-ratelimit-reset`). */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'GitHubAdapterError';
  }
}
