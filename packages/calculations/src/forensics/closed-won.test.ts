import { describe, expect, it } from 'vitest';
import { addQuarters, closedWonSides, closedWonTriangulation, type CrmWonDeal, type FirstInvoiceCandidate } from './closed-won';

const asOf = new Date('2026-11-30T00:00:00Z');
const won = (evidenceId: string, customerName: string | null, closeDate: string, amount: string, currency: string | null = 'USD'): CrmWonDeal => ({ evidenceId, customerName, closeDate, amount, currency });
const inv = (evidenceId: string, customerName: string | null, txnDate: string, amount: string, voided = false): FirstInvoiceCandidate => ({ evidenceId, customerName, txnDate, amount, currency: 'USD', voided });
const input = (deals: CrmWonDeal[], invoices: FirstInvoiceCandidate[]) => ({ crm: { system: 'HubSpot', sourceKey: 'crm', deals }, ledger: { system: 'QuickBooks Online', sourceKey: 'ledger', invoices }, asOf });

describe('closed-won against first invoices', () => {
  it('counts quarters', () => {
    expect(addQuarters('2025-Q4', 1)).toBe('2026-Q1');
    expect(addQuarters('2025-Q1', -1)).toBe('2024-Q4');
  });

  it('meets a win with the first invoice in the same or the next quarter, matched by name after normalization', () => {
    const r = closedWonTriangulation(
      input(
        [won('d1', 'Acme Widgets, Inc.', '2025-03-20', '1200.00'), won('d2', 'Birch LLC', '2025-05-02', '800')],
        [inv('i1', 'ACME WIDGETS', '2025-04-02', '1200'), inv('i2', 'Acme Widgets', '2025-05-02', '99'), inv('i3', 'Birch', '2025-05-02', '800.00')],
      ),
    );
    expect(r.agrees).toBe(true);
    expect(r.result).toMatchObject({ outcome: 'PASS', check: 'TRIANGULATION', key: 'triangulation:HubSpot:QuickBooks Online:closed-won', thresholds: { CLOSED_WON_LAG_QUARTERS: '1' } });
    expect(r.result.title).toBe('Closed-won in HubSpot verified against first invoices in QuickBooks Online: matches within 0.0%');
    expect(r.periods.map((p) => p.period)).toEqual(['2025-Q1', '2025-Q2']);
    expect(JSON.stringify(r.result)).not.toMatch(/Acme|Birch/);
  });

  it('counts only the quarter a customer was first won; later expansions have no first invoice to meet', () => {
    const sides = closedWonSides(input([won('d1', 'Acme', '2025-01-10', '100'), won('d2', 'Acme', '2025-02-10', '50'), won('d3', 'Acme', '2025-09-01', '999')], [inv('i1', 'Acme', '2025-02-15', '150')]));
    expect(sides.crm).toEqual([{ period: '2025-Q1', amount: '150', evidenceIds: ['d1', 'd2'] }]);
    expect(sides.ledger).toEqual([{ period: '2025-Q1', amount: '150', evidenceIds: ['i1'] }]);
  });

  it('flags won customers never invoiced, or invoiced before the win or too late, citing both sides', () => {
    const r = closedWonTriangulation(
      input(
        [won('d1', 'Acme', '2025-01-10', '1000'), won('d2', 'Ghost', '2025-01-12', '5000'), won('d3', 'Early', '2025-01-15', '700'), won('d4', 'Late', '2025-01-20', '300')],
        [inv('i1', 'Acme', '2025-01-30', '1000'), inv('i3', 'Early', '2024-12-01', '700'), inv('i4', 'Late', '2025-08-01', '300')],
      ),
    );
    expect(r.result).toMatchObject({ outcome: 'FLAG', direction: -1, period: '2025-Q1', title: "Closed-won in HubSpot doesn't match first invoices in QuickBooks Online" });
    expect(r.periods[0]).toMatchObject({ left: '7000', right: '1000' });
    expect(r.result.evidenceIds).toEqual(expect.arrayContaining(['d1', 'd2', 'i1']));
  });

  it('leaves voided invoices and unnamed records out, and says so', () => {
    const r = closedWonTriangulation(input([won('d1', 'Acme', '2025-01-10', '100'), won('d2', null, '2025-01-10', '100')], [inv('i0', 'Acme', '2025-01-11', '100', true), inv('i1', 'Acme', '2025-01-12', '100'), inv('i2', null, '2025-01-12', '1')]));
    expect(r.result.outcome).toBe('PASS');
    expect(r.result.figures).toMatchObject({ unnamed: '2', customers: '1' });
    expect(r.result.detail).toContain('2 records without a customer name left out');
  });

  it('does not compare a quarter until its lag window has closed', () => {
    const r = closedWonTriangulation(input([won('d1', 'Acme', '2026-09-10', '100')], []));
    expect(r.result.outcome).toBe('NOT_AVAILABLE');
    expect(r.result.figures).toMatchObject({ openQuarters: '1' });
  });

  it('never compares across currencies', () => {
    const r = closedWonTriangulation(input([won('d1', 'Acme', '2025-01-10', '100', 'EUR')], [inv('i1', 'Acme', '2025-01-11', '100')]));
    expect(r.result).toMatchObject({ outcome: 'NOT_AVAILABLE', detail: expect.stringContaining('EUR, USD') });
  });

  it('never treats the same source as independent', () => {
    const r = closedWonTriangulation({ ...input([won('d1', 'Acme', '2025-01-10', '100')], [inv('i1', 'Acme', '2025-01-11', '100')]), ledger: { system: 'HubSpot', sourceKey: 'crm', invoices: [inv('i1', 'Acme', '2025-01-11', '100')] } });
    expect(r.result.outcome).toBe('NOT_AVAILABLE');
  });
});
