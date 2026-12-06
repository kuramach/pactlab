import { describe, expect, it } from 'vitest';
import { D } from '../../metrics/decimal';
import { LOAN_TERMS, loanTerms, wholeMonthsBetween } from '../realestate/loans';
import type { PackRuleEvidence, PackRulePage } from '../rule-types';
import { ASSUMABLE_DEBT_CONFIG, MULTIFAMILY_ASSUMABLE_DEBT, recomputePremium } from './assumable-debt';

/** The assumable-debt lens (T-239): the premium recomputed from the loan documents and a new-debt quote. */
const row = (id: string, fields: Record<string, string>): PackRuleEvidence => ({
  id,
  evidenceType: LOAN_TERMS,
  sourceRecordId: fields['loan_id'] ?? id,
  canonical: { position: 'senior', rate_type: 'fixed', source: 'Loan agreement §7', ...fields },
});
const AGENCY = { loan_id: 'L-1', kind: 'existing', lender: 'Keystone Agency Lending (synthetic)', instrument: 'agency', program: 'Fannie Mae DUS', rate: '3.40', outstanding_balance: '10000000.00', balance_as_of: '2026-09-30', maturity_date: '2036-12-31', assumption: 'permitted', assumption_fee_pct: '1.00', transfer_costs: '25000.00' };
const QUOTE = { loan_id: 'Q-1', kind: 'quote', lender: 'Harbor Bank (synthetic)', instrument: 'bank', rate: '6.90', outstanding_balance: '10000000.00', term_months: '120', source: 'Term sheet, 1 Oct 2026' };
const page = (text: string, n = 1): PackRulePage => ({ documentId: `0190f000-0000-7000-8000-00000000000${n}`, pageNumber: 1, text });
const OM = page('Offering memorandum. The offering price includes an assumption premium of USD 2,000,000 for the existing loan. The assumption fee of 0.50% is paid by the buyer. Target closing: 31 December 2026.');
const keyed = (evidence: PackRuleEvidence[], pages: PackRulePage[]) => Object.fromEntries(MULTIFAMILY_ASSUMABLE_DEBT.detect({ evidence, pages }).map((proposal) => [proposal.key, proposal]));

describe('assumable-debt premium recomputation (T-239)', () => {
  const [loan] = loanTerms([row('e1', AGENCY)]);
  it('is the spread’s value over the remaining term, discounted monthly at the new-debt rate, net of the fee and transfer costs', () => {
    expect(ASSUMABLE_DEBT_CONFIG).toMatchObject({ discountRate: 'NEW_DEBT_RATE', compounding: 'MONTHLY' });
    expect(wholeMonthsBetween('2026-12-31', '2036-12-31')).toBe(120);
    expect(wholeMonthsBetween('2026-12-31', '2036-12-30')).toBe(119);
    const result = recomputePremium(loan!, new D('6.90'), '2026-12-31');
    expect(result.months).toBe(120);
    expect(result.spreadValue.toFixed(2)).toBe('2523204.51');
    expect(result.fee.toFixed(2)).toBe('100000.00');
    expect(result.supportable.toFixed(2)).toBe('2398204.51');
    expect(result.zeroBecause).toBeNull();
  });

  it('carries a HUD 223(f) loan’s long remaining term through the same arithmetic', () => {
    const [hud] = loanTerms([row('e2', { ...AGENCY, instrument: 'hud', program: 'HUD 223(f)', rate: '3.10', maturity_date: '2056-12-31', assumption_fee_pct: '', transfer_costs: '' })]);
    const result = recomputePremium(hud!, new D('6.90'), '2026-12-31');
    expect(result.months).toBe(360);
    expect(result.supportable.toFixed(2)).toBe('4808178.00');
  });

  it('supports nothing when the documents bar the assumption, a lockout outlasts the closing, or the loan is no cheaper', () => {
    const barred = loanTerms([row('e3', { ...AGENCY, assumption: 'barred' })])[0]!;
    const locked = loanTerms([row('e4', { ...AGENCY, assumption_lockout_end: '2027-06-30' })])[0]!;
    const dear = loanTerms([row('e5', { ...AGENCY, rate: '7.10' })])[0]!;
    expect(recomputePremium(barred, new D('6.90'), '2026-12-31')).toMatchObject({ zeroBecause: 'BARRED' });
    expect(recomputePremium(locked, new D('6.90'), '2026-12-31').supportable.isZero()).toBe(true);
    expect(recomputePremium(locked, new D('6.90'), '2027-07-31').zeroBecause).toBeNull();
    expect(recomputePremium(dear, new D('6.90'), '2026-12-31')).toMatchObject({ zeroBecause: 'NO_SPREAD' });
  });
});

describe('the assumable-debt rule (T-239)', () => {
  it('waits for the room: nothing is drafted before documents are read', () => {
    expect(MULTIFAMILY_ASSUMABLE_DEBT.detect({ evidence: [row('e1', AGENCY), row('q1', QUOTE)], pages: [] })).toEqual([]);
  });

  it('confirms a premium the documents support at or above the price (+1, cushion only)', () => {
    const drafts = keyed([row('e1', AGENCY), row('q1', QUOTE)], [OM]);
    const supported = drafts['premium-supported:2026-12-31'];
    expect(supported).toMatchObject({ direction: 1, valueConfirmation: { impliedValue: { low: '2000000.00', high: '2398204.51', currency: 'USD' } } });
    expect(supported?.description).toContain('USD 2,000,000');
    expect(supported?.description).toContain('USD 2,398,205');
    expect(supported?.evidenceIds).toEqual(['e1', 'q1']);
    expect(drafts['premium-unsupported:2026-12-31']).toBeUndefined();
  });

  it('prices a premium above the supportable one (−1, both figures stated), naming the memorandum’s understated fee', () => {
    const om = page(OM.text.replace('USD 2,000,000', 'USD 3,100,000'));
    const drafts = keyed([row('e1', { ...AGENCY, assumption_lockout_end: '2027-06-30' }), row('q1', QUOTE)], [om]);
    const unsupported = drafts['premium-unsupported:2026-12-31'];
    expect(unsupported).toMatchObject({ direction: -1, severity: 'HIGH', pricedRisk: { type: 'PRICE_REDUCTION', currency: 'USD', low: '3100000.00', high: '3100000.00' } });
    expect(unsupported?.description).toContain('assumption premium of USD 3,100,000; recomputed from the loan documents it supports USD 0');
    expect(unsupported?.description).toContain('may not be assumed before 2027-06-30');
    expect(unsupported?.description).toContain('The memorandum states an assumption fee of 0.50%; the loan documents set 1.00%.');
    expect(unsupported?.quotes?.[0]?.quote).toContain('assumption premium of USD 3,100,000');
  });

  it('drafts a consent finding for a barred takeover, or a consent the room does not hold; a granted consent clears it', () => {
    expect(keyed([row('e1', { ...AGENCY, assumption: 'barred' }), row('q1', QUOTE)], [OM])['consent:L-1']).toMatchObject({ direction: -1, severity: 'HIGH' });
    const consentNeeded = [row('e1', { ...AGENCY, assumption: 'lender_consent' }), row('q1', QUOTE)];
    expect(keyed(consentNeeded, [OM])['consent:L-1']).toMatchObject({ direction: -1, title: 'Lender consent to the assumption not in the room (L-1)' });
    const letter = page('Assumption approval letter. The lender’s written consent to the assumption has been granted on 15 November 2026.', 2);
    expect(keyed(consentNeeded, [OM, letter])['consent:L-1']).toBeUndefined();
  });

  it('names the gaps: loan documents absent, or no new-debt quote — never assumed', () => {
    expect(keyed([], [OM])['loan-documents-missing']).toMatchObject({ direction: 0, evidenceIds: [] });
    expect(keyed([row('e1', AGENCY)], [OM])['new-debt-quote-missing']).toMatchObject({ direction: 0, evidenceIds: ['e1'] });
  });

  it('sets an agency or HUD approval timeline against the closing (0, informational), and stays silent without a priced premium', () => {
    const drafts = keyed([row('e1', { ...AGENCY, approval_days: '60' }), row('q1', QUOTE)], [page('Target closing: 31 December 2026.')]);
    expect(Object.keys(drafts)).toEqual(['approval:L-1']);
    expect(drafts['approval:L-1']?.description).toContain('by 2026-11-01');
    expect(drafts['approval:L-1']?.direction).toBe(0);
  });
});
