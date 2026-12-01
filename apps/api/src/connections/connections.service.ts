import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ANONYMOUS_CREDENTIAL_REF, DEFAULT_LOOKBACK_MONTHS, GITHUB_FIXTURE_ORGANIZATIONS, GITHUB_ORG_PROVIDER, type LookbackMonths, GITHUB_APP_CREDENTIAL_REF, GITHUB_MCP_FIXTURE_REPOSITORIES, jiraSiteProblem, MCP_EVIDENCE_PROFILES, mcpServerFor, type ValidationResult } from '@pactlab/connectors';
import {
  appendAuditEvent,
  connections,
  executeSyncRun,
  recordCodeSignalFindings,
  IdempotencyConflictError,
  repositorySets,
  type RepositoryState,
  syncRuns,
  withTenant,
  type ConnectionRecord,
  type PrismaClient,
  type SyncRunRecord,
  type TransactionClient,
  operatorOps,
  prismaExecutor,
  ACTIVE_EVIDENCE,
} from '@pactlab/db';
import {
  isBuyerSideRole,
  newId,
  permissionsForDealRole,
  type DealRole,
  type StoredEvidenceVisibility,
  type TenantContext,
} from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { PRISMA } from '../tokens';
import { resolveAdapter } from './adapter-registry';
import { ProviderSyncAdapter } from './adapters/provider-sync.adapter';

/** Who drafts code-signal findings after a sync: the scanner, never a person. */
const CODE_SIGNAL_ACTOR = { kind: 'SYSTEM', component: 'sync:code-signals' } as const;
import { GITHUB_FIXTURES, JIRA_FIXTURES } from '@pactlab/connectors';
import { PROVIDER_DEPENDENCIES, type ProviderDependencies } from './provider-dependencies';
import type { EvidenceSample } from './adapters/evidence-sample';
import type { ConnectGitHubCommand, ConnectJiraCommand, ConnectMcpCommand, CreateConnectionCommand, SetLookbackCommand, SetModeCommand } from './connections.schemas';
import { assertNotFixtureOnly } from './fixture-only';

export interface ConnectionView {
  id: string;
  dealId: string;
  provider: string;
  displayName: string;
  mode: 'FIXTURE' | 'LIVE';
  hasCredential: boolean;
  status: string;
  /** Months of history a GitHub or Jira source reads (24 unless chosen), or `ALL`; null for other providers (T-169). */
  lookbackMonths: LookbackMonths | null;
  /** SELLER_RESTRICTED for a verified-source connection (T-200): its records reach the buyer only through disclosure. */
  evidenceVisibility: StoredEvidenceVisibility;
  createdAt: string;
  updatedAt: string;
  /** Set on a repository of a GitHub account connection (T-056). */
  parentConnectionId: string | null;
}

/** A connection with what it last produced, for the deal's Sources view. */
export interface ConnectionSummaryView extends ConnectionView {
  lastSyncRun: {
    id: string;
    status: string;
    connectorVersion: string;
    recordsSeen: number;
    recordsCreated: number;
    issuesCount: number;
    errorClass: string | null;
    completedAt: string | null;
  } | null;
  /** Evidence items from this connection visible to the caller (RLS); for a GitHub account, from all its repositories. */
  evidenceCount: number;
  /** A GitHub account connection (T-056): its repositories by state. Null for every other connection. */
  repositorySummary: Record<RepositoryState, number> | null;
}

export interface SyncRunView {
  id: string;
  dealId: string;
  connectionId: string;
  connectorVersion: string;
  status: SyncRunRecord['status'];
  recordsSeen: number;
  recordsCreated: number;
  recordsUnchanged: number;
  issuesCount: number;
  errorClass: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

const ENGINEERING_PROVIDERS = ['github', 'github_org', 'jira'];

function lookbackOfRow(row: ConnectionRecord): LookbackMonths | null {
  if (!ENGINEERING_PROVIDERS.includes(row.provider)) return null;
  const set = (row.config as { lookbackMonths?: LookbackMonths } | null)?.lookbackMonths;
  return set ?? DEFAULT_LOOKBACK_MONTHS;
}

function toConnectionView(row: ConnectionRecord): ConnectionView {
  // The credential reference itself is never returned.
  return {
    id: row.id,
    dealId: row.dealId,
    provider: row.provider,
    displayName: row.displayName,
    mode: row.mode,
    hasCredential: row.credentialRef !== null,
    status: row.status,
    lookbackMonths: lookbackOfRow(row),
    evidenceVisibility: row.evidenceVisibility,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    parentConnectionId: row.parentConnectionId,
  };
}

function toRunView(row: SyncRunRecord): SyncRunView {
  return {
    id: row.id,
    dealId: row.dealId,
    connectionId: row.connectionId,
    connectorVersion: row.connectorVersion,
    status: row.status,
    recordsSeen: row.recordsSeen,
    recordsCreated: row.recordsCreated,
    recordsUnchanged: row.recordsUnchanged,
    issuesCount: row.issuesCount,
    errorClass: row.errorClass,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

/** Buyers with DEAL_WRITE manage connections; target contributors may supply their own. */
const canSupplyConnections = (role: DealRole) =>
  permissionsForDealRole(role).has('DEAL_WRITE') || role === 'TARGET_CONTRIBUTOR';

/** Longest a provider sync's single write transaction may run. */
const PROVIDER_SYNC_TIMEOUT_MS = 30 * 60_000;

@Injectable()
export class ConnectionsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(PROVIDER_DEPENDENCIES) private readonly providers: ProviderDependencies,
  ) {}

  /** Operators can switch live provider connections off per organization (T-072 flags). */
  private async requireLiveConnectors(tenant: TenantContext): Promise<void> {
    // A demo organization is fixture-only, whatever its flags (T-202).
    await assertNotFixtureOnly(this.prisma, tenant);
    const flags = await operatorOps.organizationFlags(prismaExecutor(this.prisma), tenant.organizationId, tenant.userId);
    if (!flags.liveConnectors) throw new ForbiddenException({ code: 'LIVE_CONNECTORS_OFF', message: 'Live connections are switched off for this organization' });
  }

  private audit(
    tx: TransactionClient,
    tenant: TenantContext,
    dealId: string,
    action: string,
    targetId: string,
    requestId: string,
    outcome: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED',
  ) {
    return appendAuditEvent(tx, {
      organizationId: tenant.organizationId,
      dealId,
      actorUserId: tenant.userId,
      action,
      targetType: 'connection',
      targetId,
      outcome,
      requestId,
    });
  }

  private async load(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
  ): Promise<ConnectionRecord> {
    const connection = await withTenant(this.prisma, tenant, (tx) =>
      connections.get(tx, dealId, connectionId),
    );
    if (!connection) throw new NotFoundException();
    return connection;
  }

  /** Contributors only operate on connections whose evidence is shared with them. */
  private assertConnectionAccess(role: DealRole, connection: ConnectionRecord): void {
    if (!isBuyerSideRole(role) && connection.evidenceVisibility !== 'SHARED')
      throw new ForbiddenException();
  }

  async list(tenant: TenantContext, dealId: string, requestId: string): Promise<ConnectionSummaryView[]> {
    await this.access.require(tenant, dealId, 'DEAL_READ', {
      action: 'connection.list',
      requestId,
    });
    return withTenant(this.prisma, tenant, async (tx) => {
      // A GitHub account's repositories are listed on its own page (T-056), never one by one here.
      const rows = (await connections.list(tx, dealId)).filter((row) => row.parentConnectionId === null);
      // Sequential: one transaction, one connection.
      const views: ConnectionSummaryView[] = [];
      for (const row of rows) {
        const account = row.provider === GITHUB_ORG_PROVIDER;
        const run = account
          ? null
          : await tx.syncRun.findFirst({
              where: { dealId, connectionId: row.id },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            });
        const evidenceCount = await tx.evidenceItem.count({ where: { dealId, ...(account ? { connection: { parentConnectionId: row.id } } : { connectionId: row.id }), ...ACTIVE_EVIDENCE } });
        views.push({
          ...toConnectionView(row),
          lastSyncRun: run
            ? {
                id: run.id,
                status: run.status,
                connectorVersion: run.connectorVersion,
                recordsSeen: run.recordsSeen,
                recordsCreated: run.recordsCreated,
                issuesCount: run.issuesCount,
                errorClass: run.errorClass,
                completedAt: run.completedAt?.toISOString() ?? null,
              }
            : null,
          evidenceCount,
          repositorySummary: account ? await repositorySets.summary(tx, dealId, row.id) : null,
        });
      }
      return views;
    });
  }

  async create(
    tenant: TenantContext,
    dealId: string,
    command: CreateConnectionCommand,
    requestId: string,
  ): Promise<ConnectionView> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'connection.created',
      requestId,
    });
    if ((command.mode === 'LIVE') !== (command.credentialRef !== undefined))
      throw new ConflictException();
    if (command.mode === 'LIVE') await this.requireLiveConnectors(tenant);
    // The allowlist bounds where a live connection may reach; a fixture replays recorded data and reaches nothing (T-127).
    if (command.provider === 'jira' && command.mode === 'LIVE') this.requireAllowedJiraSite(command.config.site);
    if (command.provider === 'mcp') this.requireMcpTarget(command.config.server, command.config.target, command.mode === 'LIVE');
    // Synthetic repositories and Jira sites are for local and test environments only.
    if (command.mode === 'FIXTURE' && command.provider !== 'csv' && !this.providers.allowFixtureConnections)
      throw new ForbiddenException('Synthetic test connections are not available in this environment');
    const row = await withTenant(this.prisma, tenant, async (tx) => {
      const created = await connections.create(tx, {
        organizationId: tenant.organizationId,
        dealId,
        provider: command.provider,
        displayName: command.displayName,
        mode: command.mode,
        credentialRef: command.credentialRef ?? null,
        config: command.config,
        // Target-supplied sources are visible to the target; buyer sources stay buyer-only.
        evidenceVisibility: isBuyerSideRole(role) ? 'BUYER_ONLY' : 'SHARED',
        createdBy: tenant.userId,
      });
      await this.audit(tx, tenant, dealId, 'connection.created', created.id, requestId);
      return created;
    });
    return toConnectionView(row);
  }

  /** Synthetic repositories, Jira sites and MCP targets a deal may connect to here (local and test environments only). */
  syntheticSources(): {
    allowed: boolean;
    repositories: string[];
    /** Synthetic GitHub accounts with many repositories (T-056). */
    organizations: { owner: string; repositories: number }[];
    jiraSites: { site: string; projectKeys: string[] }[];
    mcpServers: { server: string; repositories: string[] }[];
  } {
    if (!this.providers.allowFixtureConnections) return { allowed: false, repositories: [], organizations: [], jiraSites: [], mcpServers: [] };
    return {
      allowed: true,
      repositories: Object.keys(GITHUB_FIXTURES).sort(),
      organizations: Object.entries(GITHUB_FIXTURE_ORGANIZATIONS).map(([owner, org]) => ({ owner, repositories: org.repositories.length })),
      jiraSites: Object.values(JIRA_FIXTURES).map((site) => ({ site: site.site, projectKeys: [...site.readableProjects] })),
      mcpServers: [{ server: 'github', repositories: [...GITHUB_MCP_FIXTURE_REPOSITORIES] }],
    };
  }

  /**
   * The MCP servers this deployment's operator approved (T-084c): id, what it reads and its
   * host. A connection picks one of these by id; there is nowhere to type a URL.
   */
  mcpServers(): { items: { id: string; label: string; host: string; requiredGrant: string }[] } {
    return {
      items: this.providers.mcpServerPolicy.servers.flatMap((server) => {
        const profile = MCP_EVIDENCE_PROFILES[server.profile];
        return profile ? [{ id: server.id, label: profile.label, host: server.host, requiredGrant: profile.requiredGrant }] : [];
      }),
    };
  }

  /** A known profile with a valid target; live, also on the operator's list. */
  private requireMcpTarget(server: string, target: Readonly<Record<string, string>>, live: boolean): void {
    const profile = MCP_EVIDENCE_PROFILES[server];
    if (!profile || !profile.targetSchema.safeParse(target).success) throw new UnprocessableEntityException({ code: 'MCP_TARGET_INVALID' });
    if (live && !mcpServerFor(server, this.providers.mcpServerPolicy)) throw new UnprocessableEntityException({ code: 'MCP_SERVER_NOT_ALLOWED' });
  }

  /**
   * Create a LIVE MCP evidence connection and check it at once (T-084c). Token connections
   * store the credential under a reference scoped to this deal; public ones read anonymously.
   */
  async connectMcp(
    tenant: TenantContext,
    dealId: string,
    command: ConnectMcpCommand,
    requestId: string,
  ): Promise<{ connection: ConnectionView; validation: ValidationResult }> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'connection.created',
      requestId,
    });
    this.requireMcpTarget(command.server, command.target, true);
    await this.requireLiveConnectors(tenant);
    const profile = MCP_EVIDENCE_PROFILES[command.server];
    const connectionId = newId();
    let credentialRef = ANONYMOUS_CREDENTIAL_REF;
    if (command.method === 'TOKEN') {
      credentialRef = `secretref:${tenant.organizationId}/${dealId}/mcp/${connectionId}`;
      try {
        await this.providers.secrets.put(credentialRef, command.token);
      } catch {
        throw new ServiceUnavailableException();
      }
    }
    const row = await withTenant(this.prisma, tenant, async (tx) => {
      const created = await tx.connection.create({
        data: {
          id: connectionId,
          organizationId: tenant.organizationId,
          dealId,
          provider: 'mcp',
          displayName: `${profile?.describeTarget(command.target) ?? command.server} (${profile?.label ?? 'MCP server'}${command.method === 'TOKEN' ? '' : ', public'})`.slice(0, 200),
          mode: 'LIVE',
          credentialRef,
          config: { server: command.server, target: command.target },
          evidenceVisibility: isBuyerSideRole(role) ? 'BUYER_ONLY' : 'SHARED',
          createdBy: tenant.userId,
        },
      });
      await this.audit(tx, tenant, dealId, 'connection.created', created.id, requestId);
      if (command.method === 'TOKEN') await this.audit(tx, tenant, dealId, 'connection.credential_stored', created.id, requestId);
      return created;
    });
    const adapter = resolveAdapter(row, this.providers);
    if (!adapter) throw new ConflictException();
    const validation = await adapter.validateConnection(this.scope(row));
    await withTenant(this.prisma, tenant, (tx) =>
      this.audit(tx, tenant, dealId, 'connection.validated', row.id, requestId, validation.ok ? 'SUCCEEDED' : 'FAILED'),
    );
    return { connection: toConnectionView(row), validation };
  }

  /** Where sellers install Pactlab's GitHub App, or null when this deployment has none. */
  githubApp(): { configured: boolean; installUrl: string | null } {
    const app = this.providers.githubApp;
    return { configured: app !== null, installUrl: app ? `https://github.com/apps/${app.slug}/installations/new` : null };
  }

  /**
   * Create a LIVE GitHub connection and check it at once. App connections
   * carry Pactlab's shared App reference; token connections store the
   * seller's token under a reference scoped to this deal.
   */
  async connectGitHub(
    tenant: TenantContext,
    dealId: string,
    command: ConnectGitHubCommand,
    requestId: string,
  ): Promise<{ connection: ConnectionView; validation: ValidationResult }> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'connection.created',
      requestId,
    });
    if (command.method === 'APP' && !this.providers.githubApp) throw new ConflictException();
    const connectionId = newId();
    await this.requireLiveConnectors(tenant);
    let credentialRef = command.method === 'PUBLIC' ? ANONYMOUS_CREDENTIAL_REF : GITHUB_APP_CREDENTIAL_REF;
    if (command.method === 'TOKEN') {
      credentialRef = `secretref:${tenant.organizationId}/${dealId}/github/${connectionId}`;
      try {
        await this.providers.secrets.put(credentialRef, command.token);
      } catch {
        throw new ServiceUnavailableException();
      }
    }
    const row = await withTenant(this.prisma, tenant, async (tx) => {
      const created = await tx.connection.create({
        data: {
          id: connectionId,
          organizationId: tenant.organizationId,
          dealId,
          provider: 'github',
          displayName: `${command.repository} (GitHub${command.method === 'APP' ? ' App' : command.method === 'TOKEN' ? ' token' : ', public'})`,
          mode: 'LIVE',
          credentialRef,
          config: { repository: command.repository, ...(command.lookbackMonths === undefined ? {} : { lookbackMonths: command.lookbackMonths }) },
          evidenceVisibility: isBuyerSideRole(role) ? 'BUYER_ONLY' : 'SHARED',
          createdBy: tenant.userId,
        },
      });
      await this.audit(tx, tenant, dealId, 'connection.created', created.id, requestId);
      if (command.method === 'TOKEN')
        await this.audit(tx, tenant, dealId, 'connection.credential_stored', created.id, requestId);
      return created;
    });
    const adapter = resolveAdapter(row, this.providers);
    if (!adapter) throw new ConflictException();
    const validation = await adapter.validateConnection(this.scope(row));
    await withTenant(this.prisma, tenant, (tx) =>
      this.audit(tx, tenant, dealId, 'connection.validated', row.id, requestId, validation.ok ? 'SUCCEEDED' : 'FAILED'),
    );
    return { connection: toConnectionView(row), validation };
  }

  /** Self-hosted Jira only on the operator's allowlist; Atlassian Cloud always. */
  private requireAllowedJiraSite(site: string): void {
    const problem = jiraSiteProblem(site, this.providers.jiraSitePolicy);
    // 422 with a stable code; the UI words it, the checks of a live connection carry the full reason.
    if (problem) throw new UnprocessableEntityException({ code: 'JIRA_SITE_NOT_ALLOWED' });
  }

  /**
   * Create a LIVE Jira connection and check it at once (T-082). Token
   * connections store the credential under a reference scoped to this deal;
   * public connections read anonymously.
   */
  async connectJira(
    tenant: TenantContext,
    dealId: string,
    command: ConnectJiraCommand,
    requestId: string,
  ): Promise<{ connection: ConnectionView; validation: ValidationResult }> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'connection.created',
      requestId,
    });
    this.requireAllowedJiraSite(command.site);
    await this.requireLiveConnectors(tenant);
    const connectionId = newId();
    let credentialRef = ANONYMOUS_CREDENTIAL_REF;
    if (command.method === 'TOKEN') {
      credentialRef = `secretref:${tenant.organizationId}/${dealId}/jira/${connectionId}`;
      try {
        await this.providers.secrets.put(credentialRef, command.token);
      } catch {
        throw new ServiceUnavailableException();
      }
    }
    const config = { site: command.site, ...(command.basePath ? { basePath: command.basePath } : {}), projectKeys: command.projectKeys, ...(command.lookbackMonths === undefined ? {} : { lookbackMonths: command.lookbackMonths }) };
    const row = await withTenant(this.prisma, tenant, async (tx) => {
      const created = await tx.connection.create({
        data: {
          id: connectionId,
          organizationId: tenant.organizationId,
          dealId,
          provider: 'jira',
          displayName: `${command.site} ${command.projectKeys.join(', ')} (Jira${command.method === 'TOKEN' ? '' : ', public'})`,
          mode: 'LIVE',
          credentialRef,
          config,
          evidenceVisibility: isBuyerSideRole(role) ? 'BUYER_ONLY' : 'SHARED',
          createdBy: tenant.userId,
        },
      });
      await this.audit(tx, tenant, dealId, 'connection.created', created.id, requestId);
      if (command.method === 'TOKEN') await this.audit(tx, tenant, dealId, 'connection.credential_stored', created.id, requestId);
      return created;
    });
    const adapter = resolveAdapter(row, this.providers);
    if (!adapter) throw new ConflictException();
    const validation = await adapter.validateConnection(this.scope(row));
    await withTenant(this.prisma, tenant, (tx) =>
      this.audit(tx, tenant, dealId, 'connection.validated', row.id, requestId, validation.ok ? 'SUCCEEDED' : 'FAILED'),
    );
    return { connection: toConnectionView(row), validation };
  }

  /** Persisted, audited mode switch. Only mode and credential reference change — never code or schema. */
  async setMode(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    command: SetModeCommand,
    requestId: string,
  ): Promise<ConnectionView> {
    await this.access.require(tenant, dealId, 'DEAL_WRITE', {
      action: 'connection.mode_changed',
      requestId,
    });
    if ((command.mode === 'LIVE') !== (command.credentialRef !== undefined))
      throw new ConflictException();
    if (command.mode === 'LIVE') await this.requireLiveConnectors(tenant);
    const existing = await this.load(tenant, dealId, connectionId);
    const site = (existing.config as { site?: unknown } | null)?.site;
    if (command.mode === 'LIVE' && existing.provider === 'jira' && typeof site === 'string') this.requireAllowedJiraSite(site);
    const mcp = existing.config as { server?: unknown; target?: unknown } | null;
    if (command.mode === 'LIVE' && existing.provider === 'mcp')
      this.requireMcpTarget(typeof mcp?.server === 'string' ? mcp.server : '', (mcp?.target ?? {}) as Record<string, string>, true);
    const row = await withTenant(this.prisma, tenant, async (tx) => {
      const updated = await connections.setMode(tx, connectionId, {
        mode: command.mode,
        credentialRef: command.credentialRef ?? null,
      });
      await this.audit(tx, tenant, dealId, 'connection.mode_changed', connectionId, requestId);
      return updated;
    });
    return toConnectionView(row);
  }

  /** Change the history window of a GitHub or Jira source; the next sync reads it (T-169). */
  async setLookback(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    command: SetLookbackCommand,
    requestId: string,
  ): Promise<ConnectionView> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'connection.lookback_changed',
      requestId,
    });
    const existing = await this.load(tenant, dealId, connectionId);
    this.assertConnectionAccess(role, existing);
    if (!ENGINEERING_PROVIDERS.includes(existing.provider)) throw new ConflictException();
    const config = { ...((existing.config as Record<string, unknown> | null) ?? {}), lookbackMonths: command.lookbackMonths };
    const row = await withTenant(this.prisma, tenant, async (tx) => {
      const updated = await tx.connection.update({ where: { id: connectionId }, data: { config } });
      await this.audit(tx, tenant, dealId, 'connection.lookback_changed', connectionId, requestId);
      // A GitHub account's repositories read the account's window (T-056).
      if (existing.provider === GITHUB_ORG_PROVIDER)
        for (const member of await repositorySets.members(tx, dealId, connectionId))
          await tx.connection.update({ where: { id: member.id }, data: { config: { ...((member.config as Record<string, unknown> | null) ?? {}), lookbackMonths: command.lookbackMonths } } });
      return updated;
    });
    return toConnectionView(row);
  }

  async validate(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    requestId: string,
  ): Promise<ValidationResult & { provider: string; adapterVersion: string; mode: string }> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'connection.validated',
      requestId,
    });
    const connection = await this.load(tenant, dealId, connectionId);
    this.assertConnectionAccess(role, connection);
    const adapter = resolveAdapter(connection, this.providers);
    if (!adapter) throw new ConflictException();
    const result = await adapter.validateConnection(this.scope(connection));
    await withTenant(this.prisma, tenant, (tx) =>
      this.audit(
        tx,
        tenant,
        dealId,
        'connection.validated',
        connectionId,
        requestId,
        result.ok ? 'SUCCEEDED' : 'FAILED',
      ),
    );
    return {
      ...result,
      provider: adapter.provider,
      adapterVersion: adapter.version,
      mode: adapter.mode,
    };
  }

  /** Bounded, read-only sample. Nothing is persisted except the audit event. */
  async dryRun(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    limit: number,
    requestId: string,
  ): Promise<{ sample: readonly EvidenceSample[]; truncated: boolean }> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'connection.dry_run',
      requestId,
    });
    const connection = await this.load(tenant, dealId, connectionId);
    this.assertConnectionAccess(role, connection);
    const adapter = resolveAdapter(connection, this.providers);
    if (!adapter) throw new ConflictException();
    const result = await adapter.dryRun(this.scope(connection), { limit });
    await withTenant(this.prisma, tenant, (tx) =>
      this.audit(tx, tenant, dealId, 'connection.dry_run', connectionId, requestId),
    );
    return result;
  }

  /**
   * Request a sync run idempotently, then execute it with the replay-safe
   * engine (the same handler a queue worker runs). A replayed key returns the
   * existing run without re-executing.
   */
  async requestSync(
    tenant: TenantContext,
    dealId: string,
    connectionId: string,
    idempotencyKey: string,
    requestId: string,
  ): Promise<SyncRunView> {
    const role = await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'sync_run.requested',
      requestId,
    });
    const connection = await this.load(tenant, dealId, connectionId);
    this.assertConnectionAccess(role, connection);
    // A live connection in a demo organization never syncs (T-202); none can be made, this is belt and braces.
    if (connection.mode === 'LIVE') await assertNotFixtureOnly(this.prisma, tenant);
    const adapter = resolveAdapter(connection, this.providers);
    if (!adapter || connection.status !== 'ACTIVE') throw new ConflictException();

    let requested;
    try {
      requested = await withTenant(this.prisma, tenant, async (tx) => {
        const result = await syncRuns.request(tx, {
          organizationId: tenant.organizationId,
          dealId,
          connectionId,
          connectorVersion: adapter.version,
          idempotencyKey,
          requestedBy: tenant.userId,
          correlationId: requestId,
        });
        if (!result.replayed) {
          await appendAuditEvent(tx, {
            organizationId: tenant.organizationId,
            dealId,
            actorUserId: tenant.userId,
            action: 'sync_run.requested',
            targetType: 'sync_run',
            targetId: result.run.id,
            outcome: 'SUCCEEDED',
            requestId,
          });
        }
        return result;
      });
    } catch (error) {
      if (error instanceof IdempotencyConflictError) throw new ConflictException();
      throw error;
    }

    if (!requested.replayed) {
      try {
        await executeSyncRun(
          this.prisma,
          {
            organizationId: tenant.organizationId,
            dealId,
            requestedBy: tenant.userId,
            syncRunId: requested.run.id,
          },
          await adapter.evidenceSource(this.scope(connection)),
          // A large team's history is tens of thousands of records in one transaction (T-055);
          // Prisma's 5-second default would fail every such sync.
          { timeoutMs: PROVIDER_SYNC_TIMEOUT_MS },
        );
      } catch {
        // The engine records FAILED with an error class; the run resource reports it.
      }
      await this.recordCodeSignals(tenant, dealId, connection, adapter, requested.run.id, requestId);
    }
    return this.getRun(tenant, dealId, requested.run.id, requestId);
  }

  /**
   * After a successful source-control sync, draft the ghost-commit and
   * key-person findings for it (T-094 B8) — the same checks the seeded
   * TroubledCo deal shows. Idempotent; drafts only, a person decides. A
   * repository the installation cannot fully read is skipped (its sync
   * already reports why).
   */
  private async recordCodeSignals(
    tenant: TenantContext,
    dealId: string,
    connection: ConnectionRecord,
    adapter: ReturnType<typeof resolveAdapter>,
    runId: string,
    requestId: string,
  ): Promise<void> {
    if (!(adapter instanceof ProviderSyncAdapter) || !adapter.codeSignals) return;
    const run = await withTenant(this.prisma, tenant, (tx) => syncRuns.get(tx, dealId, runId));
    if (run?.status !== 'SUCCEEDED') return;
    try {
      const input = await adapter.codeSignals(this.scope(connection));
      await recordCodeSignalFindings(this.prisma, tenant, { dealId, connectionId: connection.id, ...input, actor: CODE_SIGNAL_ACTOR, requestId });
    } catch {
      // Commits or the identity map could not be read (e.g. a partial-permission installation); the sync run already reports it.
    }
  }

  async getRun(
    tenant: TenantContext,
    dealId: string,
    runId: string,
    requestId: string,
  ): Promise<SyncRunView> {
    await this.access.require(tenant, dealId, canSupplyConnections, {
      action: 'sync_run.read',
      requestId,
    });
    const run = await withTenant(this.prisma, tenant, (tx) => syncRuns.get(tx, dealId, runId));
    if (!run) throw new NotFoundException();
    return toRunView(run);
  }

  private scope(connection: ConnectionRecord) {
    return {
      organizationId: connection.organizationId,
      dealId: connection.dealId,
      connectionId: connection.id,
      credentialRef: connection.credentialRef,
    };
  }
}
