import { Module } from '@nestjs/common';
import { DealAccess } from '../deals/deal-access';
import { ConnectionsController, ConnectionsOverviewController, GitHubAppController, McpEvidenceServersController, SyntheticSourcesController } from './connections.controller';
import { ConnectionsOverviewService } from './connections-overview.service';
import { ConnectionsService } from './connections.service';
import { RepositorySetsService } from './repository-sets.service';

@Module({
  controllers: [ConnectionsOverviewController, ConnectionsController, GitHubAppController, McpEvidenceServersController, SyntheticSourcesController],
  providers: [ConnectionsOverviewService, ConnectionsService, RepositorySetsService, DealAccess],
  exports: [ConnectionsService],
})
export class ConnectionsModule {}
