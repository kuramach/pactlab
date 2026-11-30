import { describe, expect, it } from 'vitest';
import { bankDeposits, bankTriangulations, byCompleteQuarter, triangulate, wholeMonthCoverage, type BankTransaction } from './triangulation';
import type { LedgerTransaction } from './types';

const invoice = (date: string, amount: string, i: number): LedgerTransaction => ({ evidenceId: `l${i}`, kind: 'INVOICE', recordId: `Invoice:${i}`, docNumber: String(i), customerKey: null, txnDate: date, createdAt: null, amount, voided: false });
const bank = (date: string, amount: string, i: number, counterparty: string | null = 'ACH CREDIT', direction: 'IN' | 'OUT' = 'IN'): BankTransaction => ({ evidenceId: `b${i}`, accountKey: 'k', direction, amount, date, counterparty });

/** Twelve months of 2025: one invoice and one deposit each, on the 1st and the last day. */
function year(factor: (month: number) => string) {
  const ledger: LedgerTransaction[] = [];
  const deposits: BankTransaction[] = [];
  for (let m = 1; m <= 12; m += 1) {
    const mm = String(m).padStart(2, '0');
    const last = new Date(Date.UTC(2025, m, 0)).getUTCDate();
    ledger.push(invoice(`2025-${mm}-01`, '10000', m), invoice(`2025-${mm}-${last}`, '0', 100 + m));
    deposits.push(bank(`2025-${mm}-01`, factor(m), m), bank(`2025-${mm}-${last}`, '5', 100 + m, 'Online Transfer to Savings'), bank(`2025-${mm}-15`, '9000', 200 + m, 'PAYROLL', 'OUT'));
  }
  return { ledger, deposits };
}

describe('whole months and complete quarters', () => {
  it('never compares a partly covered month at either end', () => {
    expect(wholeMonthCoverage(['2024-11-30', '2025-03-04', '2026-10-22'])).toEqual({ start: '2024-12-01', end: '2026-09-30' });
    expect(wholeMonthCoverage(['2025-01-01', '2025-03-31'])).toEqual({ start: '2025-01-01', end: '2025-03-31' });
    expect(byCompleteQuarter([{ date: '2024-12-05', amount: '1', evidenceId: 'a' }, { date: '2025-02-01', amount: '2', evidenceId: 'b' }], { start: '2024-12-01', end: '2025-03-31' })).toEqual([{ period: '2025-Q1', amount: '2', evidenceIds: ['b'] }]);
  });
  it('leaves out money out and transfers between own accounts', () => {
    expect(bankDeposits([bank('2025-01-02', '1', 1), bank('2025-01-03', '1', 2, 'Online Transfer from Checking'), bank('2025-01-04', '1', 3, 'RENT', 'OUT')]).map((t) => t.evidenceId)).toEqual(['b1']);
  });
});

describe('ledger ↔ bank', () => {
  it('agrees within tolerance: a pass that raises the figures to level 5', () => {
    const { ledger, deposits } = year(() => '10050');
    const { ledgerBank } = bankTriangulations({ ledger: { system: 'QuickBooks Online', sourceKey: 'qbo', transactions: ledger }, bank: { system: 'Plaid', sourceKey: 'plaid', transactions: deposits }, stripe: null });
    expect(ledgerBank?.agrees).toBe(true);
    expect(ledgerBank?.result).toMatchObject({ outcome: 'PASS', key: 'triangulation:ledger-bank' });
    expect(ledgerBank?.periods).toHaveLength(4);
  });
  it('a ledger that claims more than the bank received is a cited −1 draft', () => {
    const { ledger, deposits } = year((m) => (m <= 6 ? '7000' : '10000'));
    const { ledgerBank } = bankTriangulations({ ledger: { system: 'QuickBooks Online', sourceKey: 'qbo', transactions: ledger }, bank: { system: 'Plaid', sourceKey: 'plaid', transactions: deposits }, stripe: null });
    expect(ledgerBank?.result).toMatchObject({ outcome: 'FLAG', direction: -1, period: '2025-Q1, 2025-Q2' });
    expect(ledgerBank?.result.evidenceIds.length).toBeGreaterThan(0);
  });
});

describe('Stripe ↔ bank', () => {
  const lines = Array.from({ length: 12 }, (_, i) => ({ evidenceId: `s${i}`, amount: '10000', date: `2025-${String(i + 1).padStart(2, '0')}-01` }));
  const run = (payout: string) => {
    const deposits = [bank('2025-01-01', '0', 0, 'ACH'), bank('2025-12-31', '0', 999, 'ACH'), ...lines.map((l, i) => bank(l.date.replace(/-01$/, '-03'), payout, 300 + i, 'STRIPE TRANSFER'))];
    return bankTriangulations({ ledger: null, bank: { system: 'Plaid', sourceKey: 'plaid', transactions: deposits }, stripe: { system: 'Stripe', sourceKey: 'stripe', lines } }).stripeBank;
  };
  it('allows the bank to receive less than Stripe billed by Stripe\'s fees', () => {
    expect(run('9710')?.result.outcome).toBe('PASS');
  });
  it('flags payouts short beyond the fees, or above what Stripe billed', () => {
    expect(run('9000')?.result.outcome).toBe('FLAG');
    expect(run('10300')?.result.outcome).toBe('FLAG');
  });
  it('is not comparable with no shared period', () => {
    const outcome = triangulate({ system: 'A', sourceKey: 'a', figures: [] }, { system: 'B', sourceKey: 'b', figures: [] });
    expect(outcome.result.outcome).toBe('NOT_AVAILABLE');
  });
});
