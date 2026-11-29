import { Module } from '@nestjs/common';
import { DealAccess } from '../deals/deal-access';
import { AgentEvidenceService } from './agent-evidence.service';

/** Candidate evidence from external agents (T-084 `submit_evidence`); reached only through the MCP server. */
@Module({
  providers: [AgentEvidenceService, DealAccess],
  exports: [AgentEvidenceService],
})
export class AgentEvidenceModule {}
