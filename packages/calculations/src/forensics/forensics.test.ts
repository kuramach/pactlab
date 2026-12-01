import { describe, expect, it } from 'vitest';
import {
  benfordCheck,
  companyAgeCheck,
  duplicateNumbersCheck,
  editActivityCheck,
  identityCheck,
  normalizeEntityName,
  postingLagChecks,
  roundAmountsCheck,
  smoothSeriesCheck,
} from './checks';
import { CITED_PER_PERIOD, quarterlyTotals, quarterOf, triangulate } from './triangulation';
import type { LedgerCompany, LedgerTransaction } from './types';

/** Deterministic PRNG so golden values never move. */
function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const company = (over: Partial<LedgerCompany> = {}): LedgerCompany => ({ companyName: 'Acme Widgets', legalName: 'Acme Widgets, Inc.', createdOn: '2020-01-15', taxIdLast4: '4321', evidenceId: 'company', ...over });

let seq = 0;
function invoice(txnDate: string, amount: string, over: Partial<LedgerTransaction> = {}): LedgerTransaction {
  seq += 1;
  return { evidenceId: `e${seq}`, kind: 'INVOICE', recordId: `r${seq}`, docNumber: String(1000 + seq), customerKey: 'c1', txnDate, createdAt: `${txnDate}T10:00:00Z`, amount, voided: false, ...over };
}

describe('account history', () => {
  it('passes a file older than its history', () => {
    const r = companyAgeCheck(company(), [invoice('2021-03-01', '100')], new Date('2027-01-01'));
    expect(r.outcome).toBe('PASS');
  });
  it('flags a recently created file that holds three years', () => {
    const txns = ['2024-01-05', '2025-06-10', '2026-12-20'].map((d) => invoice(d, '500'));
    const r = companyAgeCheck(company({ createdOn: '2026-09-01' }), txns, new Date('2027-01-15'));
    expect(r.outcome).toBe('FLAG');
    expect(r.direction).toBe(-1);
    expect(r.figures).toMatchObject({ createdOn: '2026-09-01', earliestTransaction: '2024-01-05', historyMonths: '36', companyAgeMonths: '4' });
    expect(r.detail).toContain('migration');
  });
  it('says so when the provider gives no creation date', () => {
    expect(companyAgeCheck(company({ createdOn: null }), [invoice('2024-01-01', '1')], new Date()).outcome).toBe('NOT_AVAILABLE');
  });
});

describe('posting lag', () => {
  it('flags a year whose revenue was mostly created in a fortnight months after year end', () => {
    const rows = Array.from({ length: 12 }, (_, m) => invoice(`2025-${String(m + 1).padStart(2, '0')}-10`, '1000', { createdAt: `2026-04-0${(m % 9) + 1}T09:00:00Z` }));
    const [r] = postingLagChecks(rows);
    expect(r?.outcome).toBe('FLAG');
    expect(r?.period).toBe('FY2025');
    expect(r?.figures.bulkShare).toBe('1');
  });
  it('passes revenue entered at the time', () => {
    const rows = Array.from({ length: 12 }, (_, m) => invoice(`2025-${String(m + 1).padStart(2, '0')}-10`, '1000'));
    expect(postingLagChecks(rows).every((r) => r.outcome === 'PASS')).toBe(true);
  });
  it('is not available without creation times', () => {
    expect(postingLagChecks([invoice('2025-01-01', '1', { createdAt: null })])[0]?.outcome).toBe('NOT_AVAILABLE');
  });
});

describe('edit activity', () => {
  it('is never inferred without an audit log', () => {
    expect(editActivityCheck(false).outcome).toBe('NOT_AVAILABLE');
  });
});

describe('identity', () => {
  it('normalizes legal suffixes and punctuation', () => {
    expect(normalizeEntityName('ACME WIDGETS LLC')).toBe(normalizeEntityName('Acme Widgets, Inc.'));
  });
  it('passes the target, flags another entity, and compares tax ids only when both exist', () => {
    expect(identityCheck(company(), { names: ['Acme Widgets'], taxIdLast4: null }).outcome).toBe('PASS');
    expect(identityCheck(company(), { names: ['Bolt Gears Ltd'], taxIdLast4: null }).outcome).toBe('FLAG');
    expect(identityCheck(company(), { names: ['Acme Widgets'], taxIdLast4: '9999' }).outcome).toBe('FLAG');
  });
});

describe("the ledger's own name (T-200j)", () => {
  const xero = { system: 'Xero', company: 'Xero organisation' };
  it('words the company-age, posting-lag and identity results for the ledger read, and QuickBooks by default', () => {
    const young = company({ createdOn: '2026-09-01' });
    const txns = ['2024-01-05', '2025-06-10', '2026-12-20'].map((d) => invoice(d, '500'));
    expect(companyAgeCheck(young, txns, new Date('2027-01-15'), xero).detail).toMatch(/^The Xero organisation was created on 2026-09-01/);
    expect(companyAgeCheck(young, txns, new Date('2027-01-15')).detail).toMatch(/^The QuickBooks company was created/);
    expect(identityCheck(company(), { names: ['Bolt Gears Ltd'], taxIdLast4: null }, xero).detail).toMatch(/^The Xero organisation connected to this pact/);
    const late = Array.from({ length: 6 }, (_, i) => invoice(`2025-0${i + 1}-10`, '1000', { createdAt: '2026-04-02T10:00:00Z' }));
    const [lag] = postingLagChecks(late, xero);
    expect(lag?.outcome).toBe('FLAG');
    expect(lag?.detail).toContain('created in Xero between');
    expect(lag?.detail).not.toContain('QuickBooks');
  });
});

describe('number patterns', () => {
  it('passes amounts that follow Benford, and flags uniform first digits', () => {
    const rand = prng(7);
    const conforming = Array.from({ length: 2000 }, () => invoice('2025-05-05', (10 ** (1 + rand() * 4)).toFixed(2)));
    expect(benfordCheck(conforming).outcome).toBe('PASS');
    const uniform = Array.from({ length: 2000 }, (_, i) => invoice('2025-05-05', `${((i % 9) + 1) * 1000 + 37}.00`));
    const r = benfordCheck(uniform);
    expect(r.outcome).toBe('FLAG');
    expect(Number(r.figures.mad)).toBeGreaterThan(0.015);
  });
  it('needs enough amounts', () => {
    expect(benfordCheck([invoice('2025-01-01', '100')]).outcome).toBe('NOT_AVAILABLE');
  });
  it('flags an excess of round amounts', () => {
    const rows = [...Array.from({ length: 5 }, () => invoice('2025-01-01', '5000.00')), ...Array.from({ length: 5 }, () => invoice('2025-01-01', '5123.45'))];
    expect(roundAmountsCheck(rows)).toMatchObject({ outcome: 'FLAG', figures: { share: '0.5' } });
    expect(roundAmountsCheck(rows.slice(5)).outcome).toBe('PASS');
  });
  it('flags a series that rises by the same amount each month', () => {
    const smooth = Array.from({ length: 30 }, (_, i) => invoice(`${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`, String(10000 + i * 500)));
    expect(smoothSeriesCheck(smooth).outcome).toBe('FLAG');
    const rand = prng(3);
    const noisy = Array.from({ length: 30 }, (_, i) => invoice(`${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`, String(Math.round(10000 + i * 500 + rand() * 4000))));
    expect(smoothSeriesCheck(noisy).outcome).toBe('PASS');
  });
  it('flags reused invoice numbers', () => {
    expect(duplicateNumbersCheck([invoice('2025-01-01', '1', { docNumber: 'INV-1' }), invoice('2025-02-01', '2', { docNumber: 'INV-1' })]).outcome).toBe('FLAG');
    expect(duplicateNumbersCheck([invoice('2025-01-01', '1'), invoice('2025-02-01', '2')]).outcome).toBe('PASS');
  });
});

describe('triangulation', () => {
  const side = (system: string, sourceKey: string, figures: [string, string][]) => ({ system, sourceKey, figures: figures.map(([period, amount]) => ({ period, amount, evidenceIds: [`${system}:${period}`] })) });
  it('agrees within tolerance and states the largest difference', () => {
    const r = triangulate(side('QuickBooks', 'a', [['2025-Q1', '100000'], ['2025-Q2', '120000']]), side('Stripe', 'b', [['2025-Q1', '99600'], ['2025-Q2', '120000']]));
    expect(r.agrees).toBe(true);
    expect(r.result.title).toContain('within 0.4%');
  });
  it('flags a mismatch beyond tolerance, citing both sides', () => {
    const r = triangulate(side('QuickBooks', 'a', [['2025-Q1', '100000']]), side('Bank', 'b', [['2025-Q1', '70000']]));
    expect(r.agrees).toBe(false);
    expect(r.result).toMatchObject({ outcome: 'FLAG', direction: -1, evidenceIds: ['QuickBooks:2025-Q1', 'Bank:2025-Q1'] });
  });
  it('never treats the same source as independent', () => {
    expect(triangulate(side('QuickBooks', 'a', [['2025-Q1', '1']]), side('QuickBooks', 'a', [['2025-Q1', '1']])).result.outcome).toBe('NOT_AVAILABLE');
  });
  it('names quarters', () => {
    expect(quarterOf('2025-11-30')).toBe('2025-Q4');
  });
  it('names the figure compared when given one', () => {
    const pass = triangulate(side('QuickBooks Online', 'a', [['2025-Q1', '100000']]), side('Stripe', 'b', [['2025-Q1', '99000']]), undefined, 'Revenue');
    expect(pass.result.title).toBe('Revenue verified against Stripe: matches within 1.0%');
    const miss = triangulate(side('QuickBooks Online', 'a', [['2025-Q1', '100000']]), side('Stripe', 'b', [['2025-Q1', '75000']]), undefined, 'Revenue');
    expect(miss.result.title).toBe("Revenue in QuickBooks Online doesn't match Stripe");
  });
  it('says when one side has nothing to compare', () => {
    const r = triangulate(side('QuickBooks Online', 'a', [['2025-Q1', '1']]), side('Stripe', 'b', []), undefined, 'Revenue');
    expect(r.result).toMatchObject({ outcome: 'NOT_AVAILABLE', detail: 'There are no Stripe figures to compare.' });
  });
  it('flags at the edge of tolerance only beyond it', () => {
    expect(triangulate(side('A', 'a', [['2025-Q1', '100']]), side('B', 'b', [['2025-Q1', '98']])).agrees).toBe(true);
    expect(triangulate(side('A', 'a', [['2025-Q1', '100']]), side('B', 'b', [['2025-Q1', '97.99']])).agrees).toBe(false);
  });
});

describe('quarterly totals', () => {
  it('sums in decimal by calendar quarter and cites the first records of each', () => {
    const items = [
      { date: '2025-01-05', amount: '0.10', evidenceId: 'a' },
      { date: '2025-02-05', amount: '0.20', evidenceId: 'b' },
      { date: '2025-03-31', amount: '0.30', evidenceId: 'c' },
      { date: '2025-03-31', amount: '1', evidenceId: 'd' },
      { date: '2025-04-01', amount: '5', evidenceId: 'e' },
    ];
    const { figures, skipped } = quarterlyTotals(items);
    expect(skipped).toBe(0);
    expect(figures).toEqual([
      { period: '2025-Q1', amount: '1.6', evidenceIds: ['a', 'b', 'c'] },
      { period: '2025-Q2', amount: '5', evidenceIds: ['e'] },
    ]);
    expect(figures[0]?.evidenceIds).toHaveLength(CITED_PER_PERIOD);
  });
  it('leaves out and counts what it cannot read', () => {
    const { figures, skipped } = quarterlyTotals([
      { date: '2025-13', amount: '1', evidenceId: 'a' },
      { date: '2025-01-01', amount: 'n/a', evidenceId: 'b' },
    ]);
    expect(figures).toEqual([]);
    expect(skipped).toBe(2);
  });
});
