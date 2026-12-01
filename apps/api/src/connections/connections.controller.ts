import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { dealParamsSchema, pageQuerySchema, type PageQuery } from '@pactlab/contracts';
import { ConnectionsOverviewService } from './connections-overview.service';
import type { TenantContext } from '@pactlab/domain';
import { Tenant } from '../auth/tenant.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequestId } from '../deals/request-id.decorator';
import {
  connectGitHubAccountSchema,
  connectGitHubSchema,
  repositoryListQuerySchema,
  repositorySyncSchema,
  type ConnectGitHubAccountCommand,
  type RepositoryListQuery,
  connectJiraSchema,
  connectMcpSchema,
  connectionParamsSchema,
  createConnectionSchema,
  dryRunSchema,
  idempotencyKeySchema,
  requestSyncRunSchema,
  setLookbackSchema,
  setModeSchema,
  syncRunParamsSchema,
  type ConnectGitHubCommand,
  type ConnectJiraCommand,
  type ConnectMcpCommand,
  type CreateConnectionCommand,
  type SetLookbackCommand,
  type SetModeCommand,
} from './connections.schemas';
import { ConnectionsService } from './connections.service';
import { RepositorySetsService } from './repository-sets.service';
import { NoDemo } from '../auth/auth.guard';

type ConnectionParams = { dealId: string; connectionId: string };

@Controller('v1/deals/:dealId')
export class ConnectionsController {
  constructor(
    @Inject(ConnectionsService) private readonly service: ConnectionsService,
    @Inject(RepositorySetsService) private readonly repositorySets: RepositorySetsService,
  ) {}

  @Get('connections')
  async list(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
  ) {
    return { items: await this.service.list(tenant, params.dealId, requestId) };
  }

  @Post('connections')
  @HttpCode(201)
  async create(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Body(new ZodValidationPipe(createConnectionSchema)) body: CreateConnectionCommand,
  ) {
    // A GitHub account covers many repositories (T-056): created with its selection read at once.
    if (body.provider === 'github_org') return this.repositorySets.create(tenant, params.dealId, body, requestId);
    return this.service.create(tenant, params.dealId, body, requestId);
  }

  /** Connect a GitHub account over many repositories (T-056): the App installation's selection, or repositories listed with a token or as public. */
  @NoDemo()
  @Post('connections/github-account')
  @HttpCode(201)
  async connectGitHubAccount(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Body(new ZodValidationPipe(connectGitHubAccountSchema)) body: ConnectGitHubAccountCommand,
  ) {
    return this.repositorySets.connect(tenant, params.dealId, body, requestId);
  }

  /** A GitHub account's repositories, a page at a time, each with its latest sync and source issues. */
  @Get('connections/:connectionId/repositories')
  async repositories(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(connectionParamsSchema)) params: ConnectionParams,
    @Query(new ZodValidationPipe(repositoryListQuerySchema)) query: RepositoryListQuery,
  ) {
    return this.repositorySets.view(tenant, params.dealId, params.connectionId, query, requestId);
  }

  /** Read the seller's selection again; added and removed repositories are recorded changes. */
  @Post('connections/:connectionId/repositories/refresh')
  @HttpCode(200)
  async refreshRepositories(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(connectionParamsSchema)) params: ConnectionParams,
  ) {
    return this.repositorySets.refresh(tenant, params.dealId, params.connectionId, requestId);
  }

  /** One sync run per repository, queued (202). Requires an Idempotency-Key header; `UNFINISHED` resumes. */
  @Post('connections/:connectionId/repository-syncs')
  @HttpCode(202)
  async syncRepositories(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param(new ZodValidationPipe(connectionParamsSchema)) params: ConnectionParams,
    @Body(new ZodValidationPipe(repositorySyncSchema)) body: { scope: 'ALL' | 'UNFINISHED' },
  ) {
    const key = idempotencyKeySchema.safeParse(idempotencyKey);
    if (!key.success) throw new BadRequestException();
    return this.repositorySets.sync(tenant, params.dealId, params.connectionId, body.scope, key.data, requestId);
  }

  /** Connect a repository live, via Pactlab's GitHub App or a seller token; returns the connection checks. */
  @NoDemo()
  @Post('connections/github')
  @HttpCode(201)
  async connectGitHub(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Body(new ZodValidationPipe(connectGitHubSchema)) body: ConnectGitHubCommand,
  ) {
    return this.service.connectGitHub(tenant, params.dealId, body, requestId);
  }

  /** Connect Jira live: Cloud or an operator-approved self-hosted server, with a token or anonymously; returns the checks. */
  @NoDemo()
  @Post('connections/jira')
  @HttpCode(201)
  async connectJira(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Body(new ZodValidationPipe(connectJiraSchema)) body: ConnectJiraCommand,
  ) {
    return this.service.connectJira(tenant, params.dealId, body, requestId);
  }

  /** Connect an operator-approved MCP server as a read-only evidence source (T-084c); returns the checks. */
  @NoDemo()
  @Post('connections/mcp')
  @HttpCode(201)
  async connectMcp(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Body(new ZodValidationPipe(connectMcpSchema)) body: ConnectMcpCommand,
  ) {
    return this.service.connectMcp(tenant, params.dealId, body, requestId);
  }

  @Put('connections/:connectionId/mode')
  async setMode(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(connectionParamsSchema)) params: ConnectionParams,
    @Body(new ZodValidationPipe(setModeSchema)) body: SetModeCommand,
  ) {
    return this.service.setMode(tenant, params.dealId, params.connectionId, body, requestId);
  }

  @Put('connections/:connectionId/lookback')
  async setLookback(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(connectionParamsSchema)) params: ConnectionParams,
    @Body(new ZodValidationPipe(setLookbackSchema)) body: SetLookbackCommand,
  ) {
    return this.service.setLookback(tenant, params.dealId, params.connectionId, body, requestId);
  }

  @Post('connections/:connectionId/validate')
  @HttpCode(200)
  async validate(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(connectionParamsSchema)) params: ConnectionParams,
  ) {
    return this.service.validate(tenant, params.dealId, params.connectionId, requestId);
  }

  @Post('connections/:connectionId/dry-run')
  @HttpCode(200)
  async dryRun(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(connectionParamsSchema)) params: ConnectionParams,
    @Body(new ZodValidationPipe(dryRunSchema)) body: { limit: number },
  ) {
    return this.service.dryRun(tenant, params.dealId, params.connectionId, body.limit, requestId);
  }

  /** Long-running command: 202 with the run resource. Requires an Idempotency-Key header. */
  @Post('sync-runs')
  @HttpCode(202)
  async requestSync(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param(new ZodValidationPipe(dealParamsSchema)) params: { dealId: string },
    @Body(new ZodValidationPipe(requestSyncRunSchema)) body: { connectionId: string },
  ) {
    const key = idempotencyKeySchema.safeParse(idempotencyKey);
    if (!key.success) throw new BadRequestException();
    return this.service.requestSync(tenant, params.dealId, body.connectionId, key.data, requestId);
  }

  @Get('sync-runs/:runId')
  async getRun(
    @Tenant() tenant: TenantContext,
    @RequestId() requestId: string,
    @Param(new ZodValidationPipe(syncRunParamsSchema)) params: { dealId: string; runId: string },
  ) {
    return this.service.getRun(tenant, params.dealId, params.runId, requestId);
  }
}

/** Deployment-level GitHub App details for the connect screen. */
@Controller('v1/github')
export class GitHubAppController {
  constructor(@Inject(ConnectionsService) private readonly service: ConnectionsService) {}

  @Get('app')
  app() {
    return this.service.githubApp();
  }
}

/** The MCP evidence servers this deployment's operator approved (T-084c), for the connect screen. */
@Controller('v1/mcp-evidence-servers')
export class McpEvidenceServersController {
  constructor(@Inject(ConnectionsService) private readonly service: ConnectionsService) {}

  @Get()
  list() {
    return this.service.mcpServers();
  }
}

/** Synthetic test data available in this environment (none in stage or production). */
@Controller('v1/synthetic-sources')
export class SyntheticSourcesController {
  constructor(@Inject(ConnectionsService) private readonly service: ConnectionsService) {}

  @Get()
  list() {
    return this.service.syntheticSources();
  }
}

/** Every source on every pact the caller analyses (T-202), a page at a time. */
@Controller('v1/connections-overview')
export class ConnectionsOverviewController {
  constructor(@Inject(ConnectionsOverviewService) private readonly service: ConnectionsOverviewService) {}

  @Get()
  overview(@Tenant() tenant: TenantContext, @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery) {
    return this.service.overview(tenant, query);
  }
}
