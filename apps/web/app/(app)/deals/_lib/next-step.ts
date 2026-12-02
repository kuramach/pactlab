import { isCounterpartyRole, type DealRole } from '@pactlab/domain';
import { EN, type I18n } from '../../../../lib/i18n';
import { can } from './viewer';

/** What the pact's state says, read once (T-213c). Every count is what the reader's role lets the API return. */
export interface PactState {
  readonly dealId: string;
  readonly role: DealRole | null;
  readonly sellerLed: boolean;
  readonly stage: string;
  /** Active people on the pact's own side. */
  readonly team: number;
  /** A seller contributor is on a buyer-led pact. */
  readonly sellerInvited: boolean;
  readonly documents: number;
  readonly connectedSources: number;
  /** Draft findings waiting for a person. */
  readonly draftFindings: number;
  readonly askingPrice: boolean;
  readonly scenarios: number;
  readonly staleScenarios: number;
  /** Items the buyer asked the seller for, not yet received. */
  readonly openRequestItems: number;
  /** The buyer's name, for a seller guest's line. */
  readonly buyerName: string | null;
}

export interface PactNextStep {
  readonly key: string;
  readonly title: string;
  readonly detail?: string;
  readonly href: string;
  readonly action: string;
}

/** Whose pact this is to the reader: their own side's, a seller guest's, or neither (bidders and investors have their own pages). */
export function pactSide(role: DealRole | null): 'OWN' | 'SELLER_GUEST' | 'OTHER' {
  if (role === null) return 'OTHER';
  if (role === 'TARGET_CONTRIBUTOR') return 'SELLER_GUEST';
  return isCounterpartyRole(role) ? 'OTHER' : 'OWN';
}

/**
 * The one next step for the reader (T-213c, item 5 of the December review): the first rule that holds, in order. It
 * reads state and changes nothing; every button goes to the page where a person acts. Null when the reader has no
 * step of their own (a viewer, an adviser).
 */
export function nextStep(state: PactState, t: I18n = EN): PactNextStep | null {
  const words = t.m.pact.nextStep;
  const base = `/deals/${state.dealId}`;
  const step = (key: keyof typeof words.steps, href: string, count?: number): PactNextStep => {
    const entry = words.steps[key] as { title: string | { one: string; other: string }; detail?: string; action: string };
    const title = typeof entry.title === 'string' ? entry.title : t.plural(count ?? 0, entry.title);
    return { key, title, ...(entry.detail ? { detail: entry.detail } : {}), href: `${base}${href}`, action: entry.action };
  };
  const side = pactSide(state.role);

  if (side === 'SELLER_GUEST') {
    if (state.openRequestItems > 0) return step('answerRequests', '/documents#requests', state.openRequestItems);
    if (state.stage === 'NEGOTIATION') return step('answerTerms', '/terms');
    if (state.stage === 'SIGNED') return step('sellerClosing', '/closing');
    if (state.documents === 0) return step('shareFirst', '/documents');
    return step('sellerShare', '/documents');
  }
  if (side !== 'OWN') return null;

  const writer = can.draft(state.role);
  const reviewer = can.review(state.role);
  if (!writer && !reviewer) return null;

  const empty = state.documents === 0 && state.connectedSources === 0;
  if (state.sellerLed) {
    if (empty && writer) return step('uploadForBidders', '/documents');
    if (state.draftFindings > 0) return step('review', '/findings?status=DRAFT', state.draftFindings);
    if (!writer) return null;
    if (state.stage === 'SCREENING' || state.stage === 'DILIGENCE') return step('bidders', '/bidders');
    if (state.stage === 'NEGOTIATION') return step('offers', '/bidders');
    if (state.stage === 'SIGNED') return step('closing', '/closing');
    return step('postClose', '/post-close');
  }

  if (empty && writer) {
    if (!state.sellerInvited) return step('inviteSeller', '/team');
    return step('askSeller', '/documents#checklist');
  }
  if (state.draftFindings > 0) return step('review', '/findings?status=DRAFT', state.draftFindings);
  if (!writer) return null;
  if (!state.askingPrice) return step('asking', '/valuation');
  if (state.scenarios === 0) return step('scenario', '/valuation');
  if (state.staleScenarios > 0) return step('stale', '/valuation', state.staleScenarios);
  switch (state.stage) {
    case 'SCREENING':
      return step('screening', '/screening');
    case 'DILIGENCE':
      return step('terms', '/terms');
    case 'NEGOTIATION':
      return step('agree', '/terms');
    case 'SIGNED':
      return step('closing', '/closing');
    default:
      return step('postClose', '/post-close');
  }
}

/** Who can see this pact, in one line for the header (T-213c). */
export function visibilityLine(state: PactState, t: I18n = EN): string {
  const words = t.m.pact.visibility;
  if (pactSide(state.role) === 'SELLER_GUEST') return state.buyerName ? t.fill(words.guest, { buyer: state.buyerName }) : words.guestNoBuyer;
  const team = t.plural(state.team, words.team);
  if (state.sellerLed) return `${team} ${words.bidders}`;
  return `${team} ${state.sellerInvited ? words.sellerSees : words.noSeller}`;
}
