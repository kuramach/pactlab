import type { DealRole } from '@pactlab/domain';
import type { I18n } from '../../../lib/i18n';
import { dealsApi, type DealListItem } from '../deals/_lib/api';
import { partyLabel } from '../deals/_lib/labels';
import { nextStep, type PactNextStep } from '../deals/_lib/next-step';
import { loadPactState } from '../deals/_lib/pact-state';

/** One pact's next step, for the home's "Needs you today" (T-213c). */
export interface NeedsYouItem {
  readonly dealId: string;
  readonly pact: string;
  readonly step: PactNextStep;
}

/** At most this many pacts are read for the home: the newest active ones. */
export const NEEDS_YOU_PACTS = 5;

/**
 * What needs the reader today (T-213c, item 9 of the December review): each of their newest active pacts' one next
 * step, by the same rules as the pact header. Read only; nothing is marked or moved.
 */
export async function needsYou(items: readonly DealListItem[], t: I18n): Promise<NeedsYouItem[]> {
  const active = items.filter((deal) => deal.status !== 'ARCHIVED' && deal.stage !== 'CLOSED' && !deal.readOnly).slice(0, NEEDS_YOU_PACTS);
  const found = await Promise.all(
    active.map(async (deal) => {
      const members = await dealsApi.members(deal.id);
      const buyer = deal.parties?.find((party) => party.role === 'BUYER');
      const state = await loadPactState({
        dealId: deal.id,
        role: (deal.myRole as DealRole | null | undefined) ?? null,
        sellerLed: deal.initiatedBy === 'SELLER',
        stage: deal.stage,
        members: members.kind === 'ok' ? members.data.items : [],
        buyerName: buyer ? partyLabel(buyer) : null,
      });
      const step = nextStep(state, t);
      return step ? { dealId: deal.id, pact: deal.name, step } : null;
    }),
  );
  return found.filter((item): item is NeedsYouItem => item !== null);
}
