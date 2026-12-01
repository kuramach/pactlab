import { describe, expect, it } from 'vitest';
import {
  leaseBackdatingCheck,
  occupancyVsHistoryCheck,
  occupiedNoPaymentsCheck,
  propertyAddedLateCheck,
  rentBumpClusterCheck,
  rentCollectedByMonth,
  rentRollVsT12Check,
  type PmLease,
  type PmLedgerEntry,
  type PmUnit,
} from './property';
import { triangulate } from './triangulation';

const pulledAt = new Date('2026-11-29T12:00:00Z');
const lease = (i: number, over: Partial<PmLease> = {}): PmLease => ({ evidenceId: `l${i}`, leaseRef: `L${i}`, unitRef: `U${i}`, propertyRef: 'P1', status: 'ACTIVE', start: '2024-03-01', createdAt: '2024-02-26T10:00:00Z', rent: '1500', previousRent: null, rentChangedOn: null, ...over });
const unit = (i: number, over: Partial<PmUnit> = {}): PmUnit => ({ evidenceId: `u${i}`, unitRef: `U${i}`, status: 'occupied', leaseRef: `L${i}`, inPlaceRent: '1500', ...over });
const pay = (i: number, date: string, amount = '1500'): PmLedgerEntry => ({ evidenceId: `e${i}-${date}`, leaseRef: `L${i}`, unitRef: `U${i}`, kind: 'PAYMENT', date, amount });

describe('a property added late', () => {
  it('flags a recent property holding older leases, and passes an old one', () => {
    const props = [{ evidenceId: 'p1', ref: 'P1', createdAt: '2026-10-10T00:00:00Z' }];
    const flagged = propertyAddedLateCheck(props, [lease(1)], pulledAt);
    expect(flagged).toMatchObject({ outcome: 'FLAG', direction: -1 });
    expect(flagged.evidenceIds).toEqual(['p1', 'l1']);
    expect(propertyAddedLateCheck([{ ...props[0]!, createdAt: '2019-01-01T00:00:00Z' }], [lease(1)], pulledAt).outcome).toBe('PASS');
    expect(propertyAddedLateCheck([{ ...props[0]!, createdAt: null }], [], pulledAt).outcome).toBe('NOT_AVAILABLE');
  });
});

describe('backdated leases', () => {
  it('flags a batch entered in one window long after starting', () => {
    const batch = Array.from({ length: 6 }, (_, i) => lease(i, { start: '2025-02-01', createdAt: `2026-10-2${i % 4}T10:00:00Z` }));
    expect(leaseBackdatingCheck(batch)).toMatchObject({ outcome: 'FLAG', figures: { leases: '6' } });
  });
  it('passes leases entered as they start, and a few late ones scattered', () => {
    const scattered = Array.from({ length: 6 }, (_, i) => lease(i, { start: '2025-02-01', createdAt: `2025-${String(5 + i).padStart(2, '0')}-01T00:00:00Z` }));
    expect(leaseBackdatingCheck([...scattered, lease(9)]).outcome).toBe('PASS');
  });
});

describe('occupied units with no payments', () => {
  it('flags an established occupied unit silent for three months; a new lease is not yet established', () => {
    const units = [unit(1), unit(2), unit(3)];
    const leases = [lease(1), lease(2), lease(3, { start: '2026-11-01' })];
    const ledger = [pay(1, '2026-09-03'), pay(1, '2026-10-03'), pay(2, '2026-06-03')];
    const r = occupiedNoPaymentsCheck(units, leases, ledger, pulledAt);
    expect(r).toMatchObject({ outcome: 'FLAG', figures: { units: '1', monthlyRent: '1500.00' } });
    expect(r.evidenceIds).toEqual(['u2']);
    expect(JSON.stringify(r)).not.toMatch(/Resident/);
  });
});

describe('rent rises clustered before the sale', () => {
  const spread = (i: number) => {
    const month = (i % 12) + 1;
    const changed = `${month <= 11 ? 2026 : 2025}-${String(month).padStart(2, '0')}-10`;
    return lease(i, { rent: '1545', previousRent: '1500', rentChangedOn: changed <= '2026-11-29' ? changed : '2025-12-10' });
  };
  it('passes renewals spread through the year', () => {
    expect(rentBumpClusterCheck(Array.from({ length: 48 }, (_, i) => spread(i)), pulledAt).outcome).toBe('PASS');
  });
  it('flags most leases raised in the last 90 days', () => {
    const bumped = Array.from({ length: 48 }, (_, i) => (i % 4 === 0 ? spread(i) : lease(i, { rent: '1620', previousRent: '1500', rentChangedOn: '2026-10-01' })));
    expect(rentBumpClusterCheck(bumped, pulledAt)).toMatchObject({ outcome: 'FLAG', direction: -1 });
  });
});

describe('cross-checks', () => {
  it('reconciles the rent roll to the T-12 within tolerance, and flags a gap', () => {
    const units = [unit(1), unit(2), unit(3, { status: 'vacant', inPlaceRent: '0' })];
    expect(rentRollVsT12Check(units, [{ evidenceId: 't', month: '2026-10', rentalIncome: '2990' }]).outcome).toBe('PASS');
    expect(rentRollVsT12Check(units, [{ evidenceId: 't', month: '2026-10', rentalIncome: '2500' }])).toMatchObject({ outcome: 'FLAG', direction: -1 });
    expect(rentRollVsT12Check(units, []).outcome).toBe('NOT_AVAILABLE');
  });
  it('compares occupancy with the latest month of the history', () => {
    const units = [unit(1), unit(2), unit(3), unit(4, { status: 'vacant' })];
    expect(occupancyVsHistoryCheck(units, [{ evidenceId: 'h', period: '2026-10', units: '4', occupiedUnits: '3' }]).outcome).toBe('PASS');
    expect(occupancyVsHistoryCheck(units, [{ evidenceId: 'h', period: '2026-10', units: '4', occupiedUnits: '4' }]).outcome).toBe('FLAG');
  });
  it('triangulates rent collected against independent deposits by month', () => {
    const collected = rentCollectedByMonth([pay(1, '2026-09-03'), pay(2, '2026-09-04'), pay(1, '2026-10-03')]);
    expect(collected.map((f) => [f.period, f.amount])).toEqual([['2026-09', '3000.00'], ['2026-10', '1500.00']]);
    const agree = triangulate({ system: 'buildium', sourceKey: 'a', figures: collected }, { system: 'quickbooks', sourceKey: 'b', figures: [{ period: '2026-09', amount: '2995', evidenceIds: ['d1'] }, { period: '2026-10', amount: '1500', evidenceIds: ['d2'] }] });
    expect(agree.agrees).toBe(true);
  });
});
