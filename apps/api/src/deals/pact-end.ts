import { Global, Injectable, Module } from '@nestjs/common';
import type { TenantContext } from '@pactlab/domain';

/** Why a pact stopped: it closed, it was withdrawn (archived, or a no-go at screening), or it was deleted. */
export type PactEndReason = 'CLOSED' | 'WITHDRAWN' | 'DELETED';

type PactEndHook = (tenant: TenantContext, dealId: string, reason: PactEndReason, requestId: string) => Promise<void>;

/**
 * What must stop when a pact ends (T-200d): a verified bank feed is removed at Plaid, so its monthly
 * Transactions billing stops. Modules that hold such a connection register here; closing, withdrawing and
 * deleting a pact run every hook as the person who did it. A hook records its own outcome (the bank feed
 * audits each removal, confirmed or not), so one failing never stops the pact from ending.
 */
@Injectable()
export class PactEndHooks {
  private readonly hooks: PactEndHook[] = [];

  register(hook: PactEndHook): void {
    this.hooks.push(hook);
  }

  async run(tenant: TenantContext, dealId: string, reason: PactEndReason, requestId: string): Promise<void> {
    for (const hook of this.hooks) {
      try {
        await hook(tenant, dealId, reason, requestId);
      } catch {
        // A hook audits its own failure where the pact's team sees it; the pact still ends.
      }
    }
  }
}

@Global()
@Module({ providers: [PactEndHooks], exports: [PactEndHooks] })
export class PactEndModule {}
