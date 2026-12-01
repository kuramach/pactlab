import { describe, expect, it } from 'vitest';
import type { PackRuleEvidence } from '../rule-types';
import { regimeOf, structureLeaks, trustGaps } from './practice';
import { citeByYear, LAW_BAR_STANDING, LAW_MALPRACTICE_COVERAGE, LAW_MSA_TERMS, LAW_RAINMAKER_RETENTION, LAW_REALIZATION_TREND } from './rules';

let seq = 0;
const row = (evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id: `e-${(seq += 1)}`, evidenceType, sourceRecordId: String(seq), canonical });
const office = (name: string, state: string) => row('law.office', { office: name, state, lawyers: '10' });
const item = (name: string, kind: string, entity: string, officeName = '') => row('law.entity_item', { item: name, kind, entity, office: officeName });
const months = (years: readonly string[]) => years.flatMap((year) => Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`));

describe('law firm pack (T-209)', () => {
  it('reads the ownership regime from the state', () => {
    expect(regimeOf('AZ')).toBe('ARIZONA_ABS');
    expect(regimeOf('ut')).toBe('UTAH_SANDBOX');
    expect(regimeOf('CA')).toBe('STANDARD');
    expect(regimeOf('DC')).toBe('STANDARD');
  });

  it('flags practice items on the MSO side only where a standard-prohibition office is touched', () => {
    const evidence = [
      office('Phoenix', 'AZ'),
      office('Denver', 'CO'),
      item('Fees - Phoenix', 'legal_fees', 'MSO', 'Phoenix'),
      item('Fees - Denver', 'legal_fees', 'MSO', 'Denver'),
      item('Paralegals', 'nonlawyer_staff', 'MSO'),
      item('Trust account', 'client_trust_account', 'MSO'),
      item('Fees - Boise', 'legal_fees', 'MSO', 'Boise'),
      item('Associates', 'lawyer_staff', 'PC'),
    ];
    const leaks = structureLeaks(evidence);
    expect(leaks.map((leak) => leak.item.item)).toEqual(['Fees - Denver', 'Trust account', 'Fees - Boise']);
    expect(leaks.find((leak) => leak.item.item === 'Fees - Boise')?.unknownOffice).toBe(true);
  });

  it('treats a trust month with no reconciliation date, or balances that disagree, as a gap', () => {
    const recon = (month: string, ledgers = '100.00', reconciledOn = `${month}-28`) => row('law.trust_reconciliation', { month, account: 'IOLTA-1', bank_balance: '100.00', book_balance: '100.00', client_ledgers: ledgers, reconciled_on: reconciledOn });
    expect(trustGaps([recon('2026-01'), recon('2026-02')])).toEqual([]);
    const [gap] = trustGaps([recon('2026-01'), recon('2026-03', '99.00'), recon('2026-04', '100.00', '')]);
    expect(gap?.missing).toEqual(['2026-02']);
    expect(gap?.unreconciled.map((entry) => entry.month)).toEqual(['2026-03', '2026-04']);
  });

  it('cites rows from every year a trend states', () => {
    const years = ['2022', '2023', '2024', '2025'].map((year) => ({ evidenceIds: Array.from({ length: 50 }, (_, index) => `${year}-${index}`) }));
    const cited = citeByYear(years);
    expect(new Set(cited.map((id) => id.slice(0, 4)))).toEqual(new Set(['2022', '2023', '2024', '2025']));
    expect(cited.length).toBeLessThanOrEqual(40);
  });

  it('drafts revenue growing while realization falls, and stays quiet when realization holds', () => {
    const billing = (real: Record<string, string>) =>
      months(['2022', '2023', '2024']).map((month, index) => {
        const billed = 1000 + index * 10;
        return row('law.billing_month', { month, client: 'Carrier A', fee_arrangement: 'hourly', originator: 'O-01', standard_value: (billed / Number(real[month.slice(0, 4)])).toFixed(2), billed: billed.toFixed(2), collected: billed.toFixed(2) });
      });
    const [found] = LAW_REALIZATION_TREND.detect({ evidence: billing({ '2022': '0.95', '2023': '0.92', '2024': '0.89' }), pages: [] });
    expect(found?.title).toBe('Revenue growing while realization falls, FY2022–FY2024');
    expect(LAW_REALIZATION_TREND.detect({ evidence: billing({ '2022': '0.95', '2023': '0.95', '2024': '0.95' }), pages: [] })).toEqual([]);
  });

  it('treats a retention case resting on a non-compete as a finding, and equity or a guarantee as retention', () => {
    const fees = months(['2025']).flatMap((month) => [
      row('law.billing_month', { month, client: 'A', fee_arrangement: 'hourly', originator: 'O-01', standard_value: '100', billed: '60', collected: '60' }),
      row('law.billing_month', { month, client: 'B', fee_arrangement: 'hourly', originator: 'O-02', standard_value: '100', billed: '40', collected: '40' }),
    ]);
    const partner = (ref: string, equity: string, guarantee: string) => row('law.partner', { partner_ref: ref, age: '62', tenure_years: '20', mso_equity: equity, guarantee_years: guarantee, non_compete: 'yes', bar_status: 'active', discipline: 'none' });
    const found = LAW_RAINMAKER_RETENTION.detect({ evidence: [...fees, partner('O-01', 'no', '0'), partner('O-02', 'yes', '0')], pages: [] });
    expect(found.map((proposal) => proposal.title)).toEqual(['Retention of O-01 rests on a non-compete']);
    expect(found[0]?.description).toContain('Model Rule 5.6');
    expect(LAW_RAINMAKER_RETENTION.detect({ evidence: [...fees, partner('O-01', 'no', '2'), partner('O-02', 'yes', '0')], pages: [] })).toEqual([]);
  });

  it('reads the MSA and the malpractice policy from their own documents only', () => {
    const pages = [
      { documentId: 'msa', pageNumber: 1, text: 'Management services agreement (synthetic)' },
      { documentId: 'msa', pageNumber: 2, text: 'The Practice shall pay the Manager a management fee equal to 30% of the Practice\'s collected legal fees. The Practice may terminate this agreement without cause on 90 days\' written notice.' },
      { documentId: 'pol', pageNumber: 1, text: 'Lawyers professional liability policy\nThis policy is written on a claims-made basis.' },
      { documentId: 'memo', pageNumber: 1, text: 'Memo\nThe management fee equal to 30% of collected legal fees is described in the professional liability section.' },
    ];
    const msa = LAW_MSA_TERMS.detect({ evidence: [office('Denver', 'CO')], pages });
    expect(msa.map((proposal) => proposal.key).sort()).toEqual(['fee:msa', 'termination:msa']);
    expect(LAW_MSA_TERMS.detect({ evidence: [office('Phoenix', 'AZ')], pages }).map((proposal) => proposal.key)).toEqual(['termination:msa']);
    expect(LAW_MALPRACTICE_COVERAGE.detect({ evidence: [], pages }).map((proposal) => proposal.key)).toEqual(['tail:pol']);
    const withTail = [...pages, { documentId: 'pol', pageNumber: 2, text: 'An extended reporting period of six years is purchased at closing.' }];
    expect(LAW_MALPRACTICE_COVERAGE.detect({ evidence: [], pages: withTail })).toEqual([]);
  });

  it('drafts a suspended partner as a drag and public discipline as a record', () => {
    const found = LAW_BAR_STANDING.detect({
      evidence: [
        row('law.partner', { partner_ref: 'O-01', bar_status: 'suspended', discipline: 'none' }),
        row('law.partner', { partner_ref: 'O-02', bar_status: 'active', discipline: 'public reprimand, 2019' }),
        row('law.partner', { partner_ref: 'O-03', bar_status: 'active', discipline: 'none' }),
      ],
      pages: [],
    });
    expect(found.map((proposal) => [proposal.title, proposal.direction])).toEqual([
      ['Partner O-01 suspended by the bar', -1],
      ['Public discipline on record: O-02', 0],
    ]);
  });
});
