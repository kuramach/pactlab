import type { DealRole } from '@pactlab/domain';
import { isCounterpartyRole } from '@pactlab/domain';
import type { DocumentRequestView } from '../[dealId]/documents/requests-card';
import type { ScenarioView } from '../../valuation/_lib/view';
import { apiGet, dealsApi, type DealMember } from './api';
import { pactSide, type PactState } from './next-step';

/** Where a page's total is, for the counts the next step reads (one row each, T-126). */
const total = (result: Awaited<ReturnType<typeof apiGet<{ total: number }>>>) => (result.kind === 'ok' ? result.data.total : 0);

/**
 * The pact's state for its next step and visibility line (T-213c): counts only, read as the reader. The buyer's
 * analysis is read only for the pact's own side; a seller guest's reads are what is shared with them.
 */
export async function loadPactState(input: {
  dealId: string;
  role: DealRole | null;
  sellerLed: boolean;
  stage: string;
  members: readonly DealMember[];
  buyerName: string | null;
}): Promise<PactState> {
  const { dealId, role } = input;
  const side = pactSide(role);
  const active = input.members.filter((member) => member.status === 'ACTIVE');
  const own = side === 'OWN';
  const [documents, plan, drafts, asking, scenarios, requests] = await Promise.all([
    side === 'OTHER' ? null : apiGet<{ total: number }>(`/v1/deals/${dealId}/documents?limit=1`),
    own ? dealsApi.sourcePlan(dealId) : null,
    own ? apiGet<{ total: number }>(`/v1/deals/${dealId}/findings?status=DRAFT&limit=1`) : null,
    own && !input.sellerLed ? dealsApi.askingPrice(dealId) : null,
    own && !input.sellerLed ? apiGet<{ items: ScenarioView[] }>(`/v1/deals/${dealId}/valuation/scenarios`) : null,
    side === 'SELLER_GUEST' ? apiGet<{ items: DocumentRequestView[] }>(`/v1/deals/${dealId}/document-requests`) : null,
  ]);
  const scenarioItems = scenarios?.kind === 'ok' ? scenarios.data.items : [];
  return {
    dealId,
    role,
    sellerLed: input.sellerLed,
    stage: input.stage,
    team: active.filter((member) => !isCounterpartyRole(member.role as DealRole)).length,
    sellerInvited: active.some((member) => member.role === 'TARGET_CONTRIBUTOR'),
    documents: documents ? total(documents) : 0,
    connectedSources: plan?.kind === 'ok' ? plan.data.sources.filter((source) => source.status === 'CONNECTED').length : 0,
    draftFindings: drafts ? total(drafts) : 0,
    // Unread means "assume it is there": the step never asks for what may already exist.
    askingPrice: asking ? asking.kind !== 'ok' || asking.data.current !== null : true,
    scenarios: scenarios ? (scenarios.kind === 'ok' ? scenarioItems.length : 1) : 1,
    staleScenarios: scenarioItems.filter((view) => view.stale === true).length,
    openRequestItems:
      requests?.kind === 'ok'
        ? requests.data.items.filter((request) => request.status === 'OPEN').reduce((sum, request) => sum + request.items.filter((item) => !item.received).length, 0)
        : 0,
    buyerName: input.buyerName,
  };
}
