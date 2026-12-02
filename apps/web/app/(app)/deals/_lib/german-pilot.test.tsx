import type { ClaimView } from '@pactlab/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EN, i18nFor } from '../../../../lib/i18n';
import { directionText, formatPricedRisk } from '../../findings/_lib/view';
import { pagerLinks } from '../../../_components/pager';
import { nextStep, type PactState } from './next-step';
import { SellerClaims } from './seller-claims';
import { ApiState } from './states';

/** The pilot surface's shared pieces render in German when the reader chose German (T-172), and in English otherwise. */
const de = i18nFor('de');
const state: PactState = { dealId: 'd', role: 'DEAL_LEAD', sellerLed: false, stage: 'DILIGENCE', team: 2, sellerInvited: true, documents: 1, connectedSources: 0, draftFindings: 3, askingPrice: true, scenarios: 2, staleScenarios: 1, openRequestItems: 0, buyerName: null };

describe('the German pilot', () => {
  it('writes the next step in German, with German plurals', () => {
    expect(nextStep(state, de)?.title).toBe('3 Befundentwürfe prüfen');
    expect(nextStep({ ...state, draftFindings: 0 }, de)?.title).toBe('1 veraltetes Szenario neu berechnen');
  });

  it('keeps English unchanged for English readers', () => {
    expect(nextStep(state)?.title).toBe('Review 3 draft findings');
    expect(renderToStaticMarkup(<ApiState result={{ kind: 'forbidden' }} />)).toContain('No access');
  });

  it('writes states, claims, directions, pager and priced risk in German, money in the pact’s currency', () => {
    expect(renderToStaticMarkup(<ApiState result={{ kind: 'error', requestId: 'r-1' }} t={de} />)).toContain('Referenz r-1.');
    const claim = { id: 'c', statement: 'ARR is 12m', source: null, status: 'CONTRADICTED', origin: 'MANUAL', rationale: null, findings: [] } as unknown as ClaimView;
    expect(renderToStaticMarkup(<SellerClaims claims={[claim]} t={de} />)).toContain('Durch die Nachweise widerlegt');
    expect(directionText(-1, de)).toBe('Belastung');
    expect(directionText(-1, EN)).toBe('drag');
    expect(formatPricedRisk({ type: 'ESCROW', currency: 'JPY', low: '1000000', high: '2500000', basis: 'x' }, de)).toBe('1.000.000 – 2.500.000 JPY');
    expect(pagerLinks({ nextCursor: null, total: 1342, limit: 50, itemCount: 50 }, { cursor: undefined, trail: [] }, {}, '', de).windowLabel).toBe('1–50 von 1.342');
  });
});
