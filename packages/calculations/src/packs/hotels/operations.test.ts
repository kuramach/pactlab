import { describe, expect, it } from 'vitest';
import type { PackRuleEvidence, PackRulePage } from '../rule-types';
import { brandFeeYears, checkPerformanceClaims, franchiseTerms, pipFunding, revparIndex } from './operations';
import { HOTELS_BRAND_FEE_TREND, HOTELS_FRANCHISE_TERM, HOTELS_MANAGEMENT_SURVIVAL, HOTELS_PERFORMANCE_CLAIMS, HOTELS_PIP_OBLIGATIONS } from './rules';

const row = (evidenceType: string, id: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });
const page = (documentId: string, text: string, pageNumber = 1): PackRulePage => ({ documentId, pageNumber, text });
const months = (from: number, count: number) => Array.from({ length: count }, (_, index) => `2026-${String(from + index).padStart(2, '0')}`);

const deck = page('deck', 'Management presentation (synthetic). The hotel achieved a RevPAR index of 112 against its competitive set. Occupancy averaged 70.0% over the year. The parties have agreed a target closing date of 31 December 2026.');
const operating = months(1, 12).map((month) => row('hotels.operating_month', `op-${month}`, { month, rooms_available: '1000', rooms_sold: '700', room_revenue: '100000' }));
const benchmark = months(1, 12).map((month) => row('hotels.benchmark_month', `str-${month}`, { month, revpar: '97', comp_set_revpar: '100' }));
const billing = [row('billing.invoice_line', 'bill', { period_start: '2026-12-01', currency: 'USD', amount: '100', customer_name: 'Direct' })];

describe('hotels operations (T-166)', () => {
  it('reads the RevPAR index from the STR report and the claims against it and the operating history', () => {
    expect(revparIndex(benchmark)?.index.toFixed(1)).toBe('97.0');
    const checks = checkPerformanceClaims([...operating, ...benchmark], [deck]);
    expect(checks.map((check) => [check.claim.key, check.status])).toEqual([
      ['REVPAR_INDEX', 'CONTRADICTED'],
      ['OCCUPANCY', 'VERIFIED'],
    ]);
    // No STR report: the index claim is a gap, never a verdict.
    expect(checkPerformanceClaims(operating, [deck])[0]?.status).toBe('UNVERIFIED');
    const proposals = HOTELS_PERFORMANCE_CLAIMS.detect({ evidence: operating, pages: [deck] });
    expect(proposals[0]).toMatchObject({ title: 'Claim not verified: RevPAR index', direction: 0, claim: { status: 'UNVERIFIED' } });
    // A KPI line written with a colon is not a claim sentence, and the paged extracts never verify themselves.
    expect(checkPerformanceClaims(benchmark, [page('x', 'Data-room extracts. A RevPAR index of 90 is shown.')])).toEqual([]);
  });

  it('measures the franchise from the closing; the agreement’s expiry and renewal sentences govern the register', () => {
    const register = [row('hotels.agreement', 'f', { agreement_id: 'BR-1', kind: 'franchise', counterparty: 'Brand Co (synthetic)', expires_on: '2040-12-31', termination_fee: '500000' })];
    const from = { date: '2026-12-31', basis: 'EXPECTED_CLOSING' as const, quote: null };
    const agreement = page('fa', 'Franchise agreement — Brand Co. The franchise agreement BR-1 expires on 30 June 2028 and does not renew automatically.');
    const [term] = franchiseTerms(register, [agreement], from);
    expect(term).toMatchObject({ endsOn: '2028-06-30', endBasis: 'DOCUMENT', renewal: 'NONE', monthsAfter: 18, state: 'ENDS_IN_WINDOW' });
    expect(term?.penalty?.amount.toFixed(0)).toBe('500000');
    // Renewing automatically is no finding; a term beyond five years after closing is none either.
    expect(franchiseTerms(register, [page('fa', 'Franchise agreement — Brand Co. The franchise agreement BR-1 expires on 30 June 2028 and renews automatically for ten years.')], from)[0]?.state).toBe('RENEWS');
    expect(franchiseTerms(register, [page('fa', 'Franchise agreement — Brand Co.')], from)[0]?.state).toBe('ENDS_LATER');
    // Rules wait for the documents: the register alone drafts nothing.
    expect(HOTELS_FRANCHISE_TERM.detect({ evidence: register, pages: [] })).toEqual([]);
    const [found] = HOTELS_FRANCHISE_TERM.detect({ evidence: [...register, ...billing], pages: [agreement, deck] });
    expect(found).toMatchObject({ title: 'The franchise ends 18 months after closing: Brand Co (synthetic)', direction: -1, pricedRisk: null });
  });

  it('holds back the unfunded part of a PIP item due within twelve months of closing', () => {
    const pip = [row('hotels.pip_item', 'p1', { item_id: 'PIP-1', estimated_cost: '1000000', due_on: '2027-06-30' }), row('hotels.pip_item', 'p2', { item_id: 'PIP-2', estimated_cost: '500000', due_on: '2029-06-30' })];
    const budget = [row('hotels.capex_line', 'c1', { fiscal_year: '2027', line: 'Rooms', pip_ref: 'PIP-1', amount: '400000' }), row('hotels.capex_line', 'c2', { fiscal_year: '2030', line: 'Late', pip_ref: 'PIP-2', amount: '500000' })];
    const funding = pipFunding([...pip, ...budget], { date: '2026-12-31', basis: 'EXPECTED_CLOSING', quote: null });
    expect(funding.map((entry) => [entry.item.itemId, entry.state, entry.shortfall.toFixed(0), entry.inWindow])).toEqual([
      ['PIP-1', 'UNDER_BUDGETED', '600000', true],
      // A budget line after the year the item falls due does not fund it.
      ['PIP-2', 'UNBUDGETED', '500000', false],
    ]);
    const [held] = HOTELS_PIP_OBLIGATIONS.detect({ evidence: [...pip, ...budget, ...billing], pages: [deck] });
    expect(held).toMatchObject({ title: 'PIP due within 12 months of closing and under-budgeted: PIP-1', pricedRisk: { type: 'ESCROW', currency: 'USD', low: '600000.00', high: '600000.00' } });
    expect(HOTELS_PIP_OBLIGATIONS.detect({ evidence: [...pip, ...billing], pages: [deck] })).toEqual([]);
  });

  it('quotes management-agreement terms that bind a purchaser', () => {
    const contract = page('ma', 'Hotel management agreement — Owner and Operator Co. 9.1 The base fee is 3% of revenue. 14.1 This agreement survives a sale of the hotel and binds any purchaser.');
    const [found] = HOTELS_MANAGEMENT_SURVIVAL.detect({ evidence: [], pages: [contract] });
    expect(found).toMatchObject({ title: 'Management agreement terms survive a sale: the operator', direction: -1 });
    expect(found?.quotes?.map((quote) => quote.quote)).toEqual(['14.1 This agreement survives a sale of the hotel and binds any purchaser.']);
    expect(HOTELS_MANAGEMENT_SURVIVAL.detect({ evidence: [], pages: [page('ma', 'Hotel management agreement — Owner. 9.1 The base fee is 3% of revenue.')] })).toEqual([]);
  });

  it('reads brand fees against rooms revenue, year by year', () => {
    const pnl = (account: string, kind: string, amounts: readonly string[]) =>
      amounts.map((amount, index) => row('finance.pnl_line', `${account}-${2021 + index}`, { account, month: String(2021 + index), amount, line_kind: kind }));
    const evidence = [...pnl('Rooms revenue', 'REVENUE', ['1000', '1000', '1000']), ...pnl('Franchise and brand fees', 'OPEX', ['70', '80', '90'])];
    expect(brandFeeYears(evidence).map((year) => year.ratio?.toFixed(2))).toEqual(['0.07', '0.08', '0.09']);
    expect(HOTELS_BRAND_FEE_TREND.detect({ evidence, pages: [] })[0]?.title).toBe('Brand fees growing faster than rooms revenue, 2021–2023');
    // Growing with rooms revenue is no finding; one year is no trend.
    expect(HOTELS_BRAND_FEE_TREND.detect({ evidence: [...pnl('Rooms revenue', 'REVENUE', ['1000', '1100']), ...pnl('Franchise and brand fees', 'OPEX', ['70', '77'])], pages: [] })).toEqual([]);
    expect(HOTELS_BRAND_FEE_TREND.detect({ evidence: evidence.filter((entry) => entry.canonical['month'] === '2021'), pages: [] })).toEqual([]);
  });
});
