import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ANONYMOUS_CREDENTIAL_REF,
  GITHUB_APP_CREDENTIAL_REF,
  GITHUB_FIXTURE_VERSION,
  GITHUB_LIVE_VERSION,
  GITHUB_ORG_PROVIDER,
  GITHUB_PROVIDER,
  GitHubAdapterError,
  githubOrganizationConfigSchema,
  readRepositorySelection,
  selectionChange,
  type GitHubOrganizationConfig,
  type RepositorySelection,
} from '@pactlab/connectors';
import {
  appendAuditEvent,
  connections,
  IdempotencyConflictError,
  operatorOps,
  prismaExecutor,
  repositorySets,
  syncRuns,
  withTenant,
  type ConnectionRecord,
  type PageResult,
  type PrismaClient,
  type RepositoryEntry,
  type RepositoryState,
  type TransactionClient,
} from '@pactlab/db';
import { isBuyerSideRole, newId, permissionsForDealRole, type DealRole, type TenantContext } from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { PRISMA } from '../tokens';
import type { ConnectGitHubAccountCommand, CreateConnectionCommand, RepositoryListQuery } from './connections.schemas';
import { PROVIDER_DEPENDENCIES, type ProviderDependencies } from './provider-dependencies';
import { REPOSITORY_SYNC_QUEUE, type RepositorySyncQueue } from './repository-sync-queue';
import { assertNotFixtureOnly } from './fixture-only';

/** Buyers with DEAL_WRITE manage connections; target contributors may supply their own. */
const canSupplyConnections = (role: DealRole) => permissionsForDealRole(role).has('DEAL_WRITE') || role === 'TARGET_CONTRIBUTOR';

/** What the deal lead sees about an account connection: who chose the repositories, and how. */
export interface RepositorySetView {
  connectionId: string;
  owner: string;
  displayName: string;
  mode: 'FIXTURE' | 'LIVE';
  method: 'APP' | 'TOKEN' | 'PUBLIC' | 'FIXTURE';
  summary: Record<RepositoryState, number>;
  repositories: PageResult<RepositoryEntry>;
}

export interface SelectionRefreshView {
  selection: RepositorySelection['selection'];
  added: string[];
  restored: string[];
  removed: string[];
  truncated: boolean;
  total: number;
}

function methodOf(row: ConnectionRecord): RepositorySetView['method'] {
  if (row.mode === 'FIXTURE') return 'FIXTURE';
  if (row.credentialRef === GITHUB_APP_CREDENTIAL_REF) return 'APP';
  if (row.credentialRef === ANONYMOUS_CREDENTIAL_REF) return 'PUBLIC';
  return 'TOKEN';
}

/**
 * GitHub account connections (T-056, ADR 0076): one connection over the
 * repositories the seller approved. Each repository is a child `github`
 * connection with its own idempotent sync runs, so a failing repository never
 * stops the others and every figure still names its repository and commit.
 * Adding or removing a repository is an audited change.
 */
@Injectable()
export class RepositorySetsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(PROVIDER_DEPENDENCIES) private readonly providers: ProviderDependencies,
    @Inject(REPOSITORY_SYNC_QUEUE) private readonly queue: RepositorySyncQueue,
  ) {}

  private audit(tx: TransactionClient, tenant: TenantContext, dealId: string, action: string, targetId: string, requestId: string, outcome: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED') {
    return appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action, targetType: 'connection', targetId, outcome, requestId });
  }

  private async requireLiveConnectors(tenant: TenantContext): Promise<void> {
    // A demo organization is fixture-only, whatever its flags (T-202).
    await assertNotFixtureOnly(this.prisma, tenant);
    const flags = await operatorOps.organizationFlags(prismaExecutor(this.prisma), tenant.organizationId, tenant.userId);
    if (!flags.liveConnectors) throw new ForbiddenException({ code: 'LIVE_CONNECTORS_OFF', message: 'Live connections are switched off for this organization' });
  }

  /** The account connection, readable by the caller; 404 for anything else. */
  private async loadAccount(tenant: TenantContext, dealId: string, connectionId: string, role: DealRole): Promise<ConnectionRecord & { parsed: GitHubOrganizationConfig }> {
    const row = await withTenant(this.prisma, tenant, (tx) => connections.get(tx, dealId, connectionId));
    if (!row || row.provider !== GITHUB_ORG_PROVIDER) throw new NotFoundException();
    // Contributors only see sources shared with them.
    if (!isBuyerSideRole(role) && row.evidenceVisibility !== 'SHARED') throw new ForbiddenException();
    const parsed = githubOrganizationConfigSchema.safeParse(row.config);
    if (!parsed.success) throw new ConflictException();
    return { ...row, parsed: parsed.data };
  }

  /** Synthetic accounts (local and test environments), or a live one created with a credential reference. */
  async create(tenant: TenantContext, dealId: string, command: Extract<CreateConnectionCommand, { provider: 'github_org' }>, requestId: string) {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, { action: 'connection.created', requestId });
    if ((command.mode === 'LIVE') !== (command.credentialRef !== undefined)) throw new ConflictException();
    if (command.mode === 'LIVE') await this.requireLiveConnectors(tenant);
    if (command.mode === 'FIXTURE' && !this.providers.allowFixtureConnections) throw new ForbiddenException('Synthetic test connections are not available in this environment');
    return this.createAccount(tenant, dealId, role, {
      displayName: command.displayName,
      mode: command.mode,
      credentialRef: command.credentialRef ?? null,
      config: command.config,
    }, requestId);
  }

  /** Connect a live GitHub account with the App, a seller's token, or as public; then read its selection. */
  async connect(tenant: TenantContext, dealId: string, command: ConnectGitHubAccountCommand, requestId: string) {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, { action: 'connection.created', requestId });
    if (command.method === 'APP' && !this.providers.githubApp) throw new ConflictException();
    await this.requireLiveConnectors(tenant);
    const parsed = githubOrganizationConfigSchema.safeParse({
      owner: command.owner,
      ...(command.method === 'APP' ? {} : { repositories: command.repositories }),
      ...(command.lookbackMonths === undefined ? {} : { lookbackMonths: command.lookbackMonths }),
    });
    // Repositories of another account, or listed twice: refused before anything is stored.
    if (!parsed.success) throw new UnprocessableEntityException({ code: 'REPOSITORIES_NOT_OF_ACCOUNT' });
    const id = newId();
    let credentialRef = command.method === 'APP' ? GITHUB_APP_CREDENTIAL_REF : ANONYMOUS_CREDENTIAL_REF;
    if (command.method === 'TOKEN') {
      credentialRef = `secretref:${tenant.organizationId}/${dealId}/github/${id}`;
      try {
        await this.providers.secrets.put(credentialRef, command.token);
      } catch {
        throw new ServiceUnavailableException();
      }
    }
    const label = command.method === 'APP' ? 'GitHub App' : command.method === 'TOKEN' ? 'GitHub token' : 'GitHub, public';
    return this.createAccount(tenant, dealId, role, { id, displayName: `${command.owner} (${label})`, mode: 'LIVE', credentialRef, config: parsed.data, storedToken: command.method === 'TOKEN' }, requestId);
  }

  private async createAccount(
    tenant: TenantContext,
    dealId: string,
    role: DealRole,
    input: { id?: string; displayName: string; mode: 'FIXTURE' | 'LIVE'; credentialRef: string | null; config: GitHubOrganizationConfig; storedToken?: boolean },
    requestId: string,
  ) {
    const row = await withTenant(this.prisma, tenant, async (tx) => {
      const created = await tx.connection.create({
        data: {
          ...(input.id ? { id: input.id } : {}),
          organizationId: tenant.organizationId,
          dealId,
          provider: GITHUB_ORG_PROVIDER,
          displayName: input.displayName,
          mode: input.mode,
          credentialRef: input.credentialRef,
          config: input.config,
          // Target-supplied sources are visible to the target; buyer sources stay buyer-only.
          evidenceVisibility: isBuyerSideRole(role) ? 'BUYER_ONLY' : 'SHARED',
          createdBy: tenant.userId,
        },
      });
      await this.audit(tx, tenant, dealId, 'connection.created', created.id, requestId);
      if (input.storedToken) await this.audit(tx, tenant, dealId, 'connection.credential_stored', created.id, requestId);
      return created;
    });
    const refresh = await this.applySelection(tenant, dealId, { ...row, parsed: input.config }, requestId);
    return { connectionId: row.id, displayName: row.displayName, mode: row.mode, selection: refresh };
  }

  /**
   * Read the selection again and apply what changed: new repositories become
   * connections, ones no longer selected are removed (their evidence stays,
   * no longer counted), ones selected again come back. Each change is audited.
   */
  async refresh(tenant: TenantContext, dealId: string, connectionId: string, requestId: string): Promise<SelectionRefreshView> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, { action: 'connection.repositories_refreshed', requestId });
    const account = await this.loadAccount(tenant, dealId, connectionId, role);
    if (account.mode === 'LIVE') await this.requireLiveConnectors(tenant);
    return this.applySelection(tenant, dealId, account, requestId);
  }

  private async applySelection(tenant: TenantContext, dealId: string, account: ConnectionRecord & { parsed: GitHubOrganizationConfig }, requestId: string): Promise<SelectionRefreshView> {
    let selection: RepositorySelection;
    try {
      selection = await readRepositorySelection({ mode: account.mode, credentialRef: account.credentialRef, config: account.parsed }, { app: this.providers.githubApp?.auth ?? null });
    } catch (error) {
      await withTenant(this.prisma, tenant, (tx) => this.audit(tx, tenant, dealId, 'connection.repositories_refreshed', account.id, requestId, 'FAILED'));
      const code = error instanceof GitHubAdapterError ? error.code : 'UNAVAILABLE';
      // A stable code; the page words it. The account connection stays, and can be read again.
      throw new UnprocessableEntityException({ code: `GITHUB_${code}` });
    }
    // Only this account's own repositories are ever covered, whatever a listing says.
    const owner = account.parsed.owner.toLowerCase();
    const own = { ...selection, repositories: selection.repositories.filter((entry) => entry.repository.toLowerCase().startsWith(`${owner}/`)) };
    return withTenant(this.prisma, tenant, async (tx) => {
      const members = await repositorySets.members(tx, dealId, account.id);
      const current = members.map((member) => ({ id: member.id, repository: (member.config as { repository?: string } | null)?.repository ?? '', active: member.status === 'ACTIVE' }));
      const change = selectionChange(current, own);
      const lookback = account.parsed.lookbackMonths;
      for (const repository of change.added) {
        const child = await tx.connection.create({
          data: {
            organizationId: tenant.organizationId,
            dealId,
            provider: GITHUB_PROVIDER,
            displayName: repository,
            mode: account.mode,
            credentialRef: account.credentialRef,
            config: { repository, ...(lookback === undefined ? {} : { lookbackMonths: lookback }) },
            evidenceVisibility: account.evidenceVisibility,
            createdBy: tenant.userId,
            parentConnectionId: account.id,
          },
        });
        await this.audit(tx, tenant, dealId, 'connection.repository_added', child.id, requestId);
      }
      const byName = new Map(current.map((entry) => [entry.repository.toLowerCase(), entry.id]));
      for (const repository of change.restored) {
        const id = byName.get(repository.toLowerCase());
        if (!id) continue;
        await tx.connection.update({ where: { id }, data: { status: 'ACTIVE' } });
        await this.audit(tx, tenant, dealId, 'connection.repository_restored', id, requestId);
      }
      for (const repository of change.removed) {
        const id = byName.get(repository.toLowerCase());
        if (!id) continue;
        await tx.connection.update({ where: { id }, data: { status: 'DISABLED' } });
        await this.audit(tx, tenant, dealId, 'connection.repository_removed', id, requestId);
      }
      await this.audit(tx, tenant, dealId, 'connection.repositories_refreshed', account.id, requestId);
      return { selection: own.selection, added: [...change.added], restored: [...change.restored], removed: [...change.removed], truncated: own.truncated, total: own.repositories.length };
    });
  }

  /** The repositories, a page at a time, with how many are in each state. */
  async view(tenant: TenantContext, dealId: string, connectionId: string, query: RepositoryListQuery, requestId: string): Promise<RepositorySetView> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, { action: 'connection.repositories_viewed', requestId });
    const account = await this.loadAccount(tenant, dealId, connectionId, role);
    return withTenant(this.prisma, tenant, async (tx) => ({
      connectionId: account.id,
      owner: account.parsed.owner,
      displayName: account.displayName,
      mode: account.mode,
      method: methodOf(account),
      summary: await repositorySets.summary(tx, dealId, account.id),
      repositories: await repositorySets.page(tx, dealId, account.id, { cursor: query.cursor, limit: query.limit, state: query.state }),
    }));
  }

  /**
   * One idempotent sync run per repository (all, or only the unfinished:
   * failed, rate limited or never run), handed to the queue. Replaying the
   * same key requests nothing new. Returns at once; Sources shows progress.
   */
  async sync(tenant: TenantContext, dealId: string, connectionId: string, scope: 'ALL' | 'UNFINISHED', idempotencyKey: string, requestId: string) {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, { action: 'sync_run.requested', requestId });
    const account = await this.loadAccount(tenant, dealId, connectionId, role);
    if (account.status !== 'ACTIVE') throw new ConflictException();
    if (account.mode === 'LIVE') await this.requireLiveConnectors(tenant);
    let requested: { syncRunId: string; replayed: boolean }[];
    try {
      requested = await withTenant(this.prisma, tenant, async (tx) => {
        const ids = scope === 'UNFINISHED' ? new Set(await repositorySets.unfinished(tx, dealId, account.id)) : null;
        const members = (await repositorySets.members(tx, dealId, account.id)).filter((member) => member.status === 'ACTIVE' && (!ids || ids.has(member.id)));
        const results: { syncRunId: string; replayed: boolean }[] = [];
        for (const member of members) {
          const result = await syncRuns.request(tx, {
            organizationId: tenant.organizationId,
            dealId,
            connectionId: member.id,
            connectorVersion: member.mode === 'FIXTURE' ? GITHUB_FIXTURE_VERSION : GITHUB_LIVE_VERSION,
            idempotencyKey: `${idempotencyKey}:${member.id}`,
            requestedBy: tenant.userId,
            correlationId: requestId,
          });
          if (!result.replayed) await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'sync_run.requested', targetType: 'sync_run', targetId: result.run.id, outcome: 'SUCCEEDED', requestId });
          results.push({ syncRunId: result.run.id, replayed: result.replayed });
        }
        return results;
      });
    } catch (error) {
      if (error instanceof IdempotencyConflictError) throw new ConflictException();
      throw error;
    }
    const fresh = requested.filter((entry) => !entry.replayed);
    await this.queue.enqueue(fresh.map((entry) => ({ organizationId: tenant.organizationId, dealId, requestedBy: tenant.userId, syncRunId: entry.syncRunId, correlationId: requestId })));
    return { requested: fresh.length, replayed: requested.length - fresh.length };
  }
}
