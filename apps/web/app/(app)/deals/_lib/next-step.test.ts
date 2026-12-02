import { describe, expect, it } from 'vitest';
import { i18nFor } from '../../../../lib/i18n';
import { nextStep, visibilityLine, type PactState } from './next-step';

const base: PactState = {
  dealId: 'd',
  role: 'DEAL_LEAD',
  sellerLed: false,
  stage: 'DILIGENCE',
  team: 2,
  sellerInvited: true,
  documents: 4,
  connectedSources: 1,
  draftFindings: 0,
  askingPrice: true,
  scenarios: 1,
  staleScenarios: 0,
  openRequestItems: 0,
  buyerName: 'Charlie Advisory',
};

describe('the pact’s next step (T-213c)', () => {
  it('asks for the seller before anything has arrived', () => {
    const empty = { ...base, documents: 0, connectedSources: 0 };
    expect(nextStep({ ...empty, sellerInvited: false })).toMatchObject({ key: 'inviteSeller', href: '/deals/d/team' });
    expect(nextStep(empty)).toMatchObject({ key: 'askSeller', href: '/deals/d/documents#checklist', action: 'Send a request' });
  });

  it('puts waiting drafts first, then price, scenario and out-of-date scenarios, in that order', () => {
    expect(nextStep({ ...base, draftFindings: 3, askingPrice: false })).toMatchObject({ key: 'review', title: 'Review 3 draft findings', href: '/deals/d/findings?status=DRAFT' });
    expect(nextStep({ ...base, askingPrice: false, scenarios: 0 })?.key).toBe('asking');
    expect(nextStep({ ...base, scenarios: 0 })?.key).toBe('scenario');
    expect(nextStep({ ...base, staleScenarios: 1 })?.title).toBe('Re-run 1 out-of-date scenario');
  });

  it('follows the stage once the work is current', () => {
    expect(nextStep({ ...base, stage: 'SCREENING' })?.key).toBe('screening');
    expect(nextStep(base)?.key).toBe('terms');
    expect(nextStep({ ...base, stage: 'NEGOTIATION' })?.key).toBe('agree');
    expect(nextStep({ ...base, stage: 'SIGNED' })?.href).toBe('/deals/d/closing');
    expect(nextStep({ ...base, stage: 'CLOSED' })?.href).toBe('/deals/d/post-close');
  });

  it('gives a reviewer only a decision, and a viewer nothing to do', () => {
    expect(nextStep({ ...base, role: 'REVIEWER', draftFindings: 2 })?.key).toBe('review');
    expect(nextStep({ ...base, role: 'REVIEWER' })).toBeNull();
    expect(nextStep({ ...base, role: 'VIEWER', draftFindings: 2 })).toBeNull();
    expect(nextStep({ ...base, role: 'BIDDER' })).toBeNull();
  });

  it('sends a seller guest to what the buyer asked for', () => {
    const seller = { ...base, role: 'TARGET_CONTRIBUTOR' as const };
    expect(nextStep({ ...seller, openRequestItems: 2 })).toMatchObject({ key: 'answerRequests', title: 'Send the 2 items the buyer asked for', href: '/deals/d/documents#requests' });
    expect(nextStep({ ...seller, documents: 0 })?.key).toBe('shareFirst');
    expect(nextStep({ ...seller, stage: 'NEGOTIATION' })?.key).toBe('answerTerms');
  });

  it('runs a seller-led sale from its bidders', () => {
    const sale = { ...base, sellerLed: true, askingPrice: false };
    expect(nextStep(sale)?.key).toBe('bidders');
    expect(nextStep({ ...sale, stage: 'NEGOTIATION' })?.key).toBe('offers');
    expect(nextStep({ ...sale, documents: 0, connectedSources: 0 })?.key).toBe('uploadForBidders');
  });

  it('says who can see the pact, from each side', () => {
    expect(visibilityLine(base)).toBe('Visible to your team (2 people). The seller sees only shared documents, requests and terms.');
    expect(visibilityLine({ ...base, team: 1, sellerInvited: false })).toBe('Visible to your team (1 person). No seller has been invited yet.');
    expect(visibilityLine({ ...base, sellerLed: true })).toContain('Each bidder sees only what you share');
    expect(visibilityLine({ ...base, role: 'TARGET_CONTRIBUTOR' })).toContain('guest on Charlie Advisory’s pact');
    expect(visibilityLine({ ...base, role: 'TARGET_CONTRIBUTOR' }, i18nFor('de'))).toContain('Gast im Pact von Charlie Advisory');
  });
});
