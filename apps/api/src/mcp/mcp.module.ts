import { Module, type DynamicModule } from '@nestjs/common';
import { AgentEvidenceModule } from '../agent-evidence/agent-evidence.module';
import { DealsModule } from '../deals/deals.module';
import { LivePeriod } from '../deals/live-period';
import { EvidenceModule } from '../evidence/evidence.module';
import { VentureModule } from '../venture/venture.module';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';

/**
 * The MCP server (T-084). It is given the app's own module instances (OAuth, valuation,
 * Foresight, documents, suggestions, submitted evidence), so its tools call exactly the services the REST API calls. Findings and
 * phases are global.
 */
@Module({})
export class McpModule {
  static register(shared: { oauth: DynamicModule; valuation: DynamicModule; foresight: DynamicModule; documents: DynamicModule; agentProposals: DynamicModule }): DynamicModule {
    return {
      module: McpModule,
      imports: [AgentEvidenceModule, DealsModule, EvidenceModule, VentureModule, shared.oauth, shared.valuation, shared.foresight, shared.documents, shared.agentProposals],
      controllers: [McpController],
      providers: [McpService, LivePeriod],
    };
  }
}
