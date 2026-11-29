import { CONNECTION_MODES } from '@pactlab/domain';
import { z } from 'zod';
import { githubConnectionConfigSchema, githubOrganizationConfigSchema, githubOwnerSchema, jiraConnectionConfigSchema, lookbackMonthsSchema, MAX_LISTED_REPOSITORIES, mcpConnectionConfigSchema } from '@pactlab/connectors';
import { pageQuerySchema } from '@pactlab/contracts';
import { REPOSITORY_STATES } from '@pactlab/db';
import type { SUPPORTED_PROVIDERS } from './adapter-registry';

/** Every supported provider has a create schema below. */
export type SupportedProvider = (typeof SUPPORTED_PROVIDERS)[number];

/** A reference into the managed secret store — never a secret value. */
const credentialRefSchema = z
  .string()
  .regex(/^secretref:[A-Za-z0-9/_+=.@-]{1,240}$/, 'Must be a secret reference');

const common = {
  displayName: z.string().trim().min(1).max(200),
  mode: z.enum(CONNECTION_MODES),
  credentialRef: credentialRefSchema.optional(),
};

/** Provider-specific, non-secret settings; identical in FIXTURE and LIVE mode. */
export const createConnectionSchema = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal('csv'),
    ...common,
    config: z.strictObject({ datasets: z.array(z.string().max(200)).min(1).max(20) }),
  }),
  z.strictObject({ provider: z.literal('github'), ...common, config: githubConnectionConfigSchema }),
  /** A GitHub account over many repositories (T-056); its repositories become child connections. */
  z.strictObject({ provider: z.literal('github_org'), ...common, config: githubOrganizationConfigSchema }),
  z.strictObject({ provider: z.literal('jira'), ...common, config: jiraConnectionConfigSchema }),
  z.strictObject({ provider: z.literal('mcp'), ...common, config: mcpConnectionConfigSchema }),
]);
export type CreateConnectionCommand = z.infer<typeof createConnectionSchema>;

export const setModeSchema = z.strictObject({
  mode: z.enum(CONNECTION_MODES),
  credentialRef: credentialRefSchema.optional(),
});
export type SetModeCommand = z.infer<typeof setModeSchema>;

/** Edit how much history an engineering source reads (T-169): months, or `ALL` as a deliberate choice. */
export const setLookbackSchema = z.strictObject({ lookbackMonths: lookbackMonthsSchema });
export type SetLookbackCommand = z.infer<typeof setLookbackSchema>;

export const dryRunSchema = z.strictObject({
  limit: z.number().int().min(1).max(1000).default(10),
});

export const connectionParamsSchema = z.strictObject({ dealId: z.uuid(), connectionId: z.uuid() });
export const syncRunParamsSchema = z.strictObject({ dealId: z.uuid(), runId: z.uuid() });
export const requestSyncRunSchema = z.strictObject({ connectionId: z.uuid() });
export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9:_.-]{8,200}$/);

/**
 * Connect a repository live: through Pactlab's GitHub App (installed by the
 * seller) or a seller's fine-grained token. The token is stored once in the
 * secret store and never returned, logged or audited.
 */
export const connectGitHubSchema = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('APP'), repository: githubConnectionConfigSchema.shape.repository, lookbackMonths: lookbackMonthsSchema.optional() }),
  /** A public repository read without a credential, at GitHub's anonymous rate limit (T-082). */
  z.strictObject({ method: z.literal('PUBLIC'), repository: githubConnectionConfigSchema.shape.repository, lookbackMonths: lookbackMonthsSchema.optional() }),
  z.strictObject({
    method: z.literal('TOKEN'),
    repository: githubConnectionConfigSchema.shape.repository,
    lookbackMonths: lookbackMonthsSchema.optional(),
    token: z.string().trim().regex(/^[A-Za-z0-9_]{20,255}$/, 'A GitHub token'),
  }),
]);
export type ConnectGitHubCommand = z.infer<typeof connectGitHubSchema>;

/**
 * Connect Jira live (T-082): Atlassian Cloud with the account email and an
 * API token (`email:token`), a self-hosted server with a personal access
 * token, or a public project with no credential. Self-hosted hosts must be
 * on the operator's allowlist. The token is stored once and never returned.
 */
const jiraTarget = {
  site: jiraConnectionConfigSchema.shape.site,
  basePath: jiraConnectionConfigSchema.shape.basePath,
  projectKeys: jiraConnectionConfigSchema.shape.projectKeys,
  lookbackMonths: lookbackMonthsSchema.optional(),
};
export const connectJiraSchema = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('PUBLIC'), ...jiraTarget }),
  z.strictObject({ method: z.literal('TOKEN'), ...jiraTarget, token: z.string().trim().regex(/^\S{8,500}$/, 'A Jira API token or personal access token') }),
]);
export type ConnectJiraCommand = z.infer<typeof connectJiraSchema>;

/**
 * Connect an external MCP server as a read-only evidence source (T-084c): a server the
 * operator approved, named by id (never a URL), and what to read there. With a token, it is
 * stored once and never returned; without one, the server is read anonymously.
 */
const mcpTarget = { server: mcpConnectionConfigSchema.shape.server, target: mcpConnectionConfigSchema.shape.target };
export const connectMcpSchema = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('PUBLIC'), ...mcpTarget }),
  z.strictObject({ method: z.literal('TOKEN'), ...mcpTarget, token: z.string().trim().regex(/^\S{8,500}$/, 'An access token for the MCP server') }),
]);
export type ConnectMcpCommand = z.infer<typeof connectMcpSchema>;

/**
 * Connect a GitHub account over many repositories (T-056, ADR 0076): with
 * Pactlab's App, the repositories the seller selected on the installation;
 * with a seller's fine-grained token or as public, the repositories listed.
 */
const repositoryList = z.array(githubConnectionConfigSchema.shape.repository).min(1).max(MAX_LISTED_REPOSITORIES);
export const connectGitHubAccountSchema = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('APP'), owner: githubOwnerSchema, lookbackMonths: lookbackMonthsSchema.optional() }),
  z.strictObject({ method: z.literal('PUBLIC'), owner: githubOwnerSchema, repositories: repositoryList, lookbackMonths: lookbackMonthsSchema.optional() }),
  z.strictObject({
    method: z.literal('TOKEN'),
    owner: githubOwnerSchema,
    repositories: repositoryList,
    lookbackMonths: lookbackMonthsSchema.optional(),
    token: z.string().trim().regex(/^[A-Za-z0-9_]{20,255}$/, 'A GitHub token'),
  }),
]);
export type ConnectGitHubAccountCommand = z.infer<typeof connectGitHubAccountSchema>;

/** A page of an account connection's repositories, optionally one state only. */
export const repositoryListQuerySchema = pageQuerySchema.extend({ state: z.enum(REPOSITORY_STATES).optional() }).strict();
export type RepositoryListQuery = z.infer<typeof repositoryListQuerySchema>;

/** Sync every repository, or only those whose latest run failed, was rate limited or never ran (a resume). */
export const repositorySyncSchema = z.strictObject({ scope: z.enum(['ALL', 'UNFINISHED']).default('ALL') });
