import { describe, expect, it } from 'vitest';
import { packHistory } from './history';
import { COMMERCIAL_PROPERTY_RULES, CRE_HISTORY, commercialPropertyMetrics } from './commercial-property';
import { HOSPITALS_HISTORY, HOSPITALS_RULES } from './hospitals';
import { HOTELS_HISTORY, HOTELS_RULES } from './hotels';
import type { PackRuleEvidence } from './rule-types';

/**
 * Five years of history for hospitals, commercial property and hotels (T-184c): each pack's drivers by calendar
 * year against values worked by hand, the planted trends drafting once, and partial history stating its coverage.
 */
const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });
const months = (year: number) => Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
const value = (result: ReturnType<typeof packHistory>, key: string) => Object.fromEntries((result.allDrivers.get(key) ?? []).map((year) => [year.year, year.value]));

describe('hospitals history (T-184c)', () => {
  // Two service lines; each year admits 100 fewer a month on general medicine. Government programme A pays 600 a month,
  // the commercial plan 400, so the government share is 60% every year.
  const evidence = [2021, 2022, 2023, 2024, 2025].flatMap((year, index) =>
    months(year).flatMap((month) => [
      row(`c-${month}-a`, 'hospitals.census_month', { month, service_line: 'Cardiology', admissions: '300', patient_days: '1200' }),
      row(`c-${month}-b`, 'hospitals.census_month', { month, service_line: 'General medicine', admissions: String(1000 - 100 * index), patient_days: String(3650 - 365 * index) }),
      row(`p-${month}-g`, 'hospitals.payer_month', { month, payer: 'Government programme A (synthetic)', net_revenue: '600.00' }),
      row(`p-${month}-c`, 'hospitals.payer_month', { month, payer: 'Commercial plan Keystone (synthetic)', net_revenue: '400.00' }),
    ]),
  );

  it('reads admissions, patient days, average daily census and the government share by year', () => {
    const history = packHistory(HOSPITALS_HISTORY, evidence);
    // FY2021: (300 + 1,000) × 12 = 15,600 admissions; FY2025: (300 + 600) × 12 = 10,800.
    expect(value(history, 'admissions')).toMatchObject({ '2021': '15600', '2025': '10800' });
    // FY2021: (1,200 + 3,650) × 12 = 58,200 days ÷ 365 = 159.5; FY2024 (a leap year): (1,200 + 2,555) × 12 = 45,060 ÷ 366 = 123.1.
    expect(value(history, 'average_daily_census')).toMatchObject({ '2021': '159.5', '2024': '123.1' });
    // 7,200 ÷ 12,000 = 60%.
    expect(value(history, 'government_share')['2023']).toBe('0.6000');
    expect(history.table.coverage.find((entry) => entry.key === 'drivers')?.summary).toBe('FY2021–FY2025 (5 years; earlier years not provided)');
  });

  it('drafts the admissions trend once, citing the years', () => {
    const rule = HOSPITALS_RULES.find((entry) => entry.id === 'hospitals-admissions-trend');
    const drafts = rule?.detect({ evidence, pages: [] }) ?? [];
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ title: 'Admissions falling every year, FY2021–FY2025', direction: -1 });
    expect(drafts[0]?.evidenceIds.length).toBeGreaterThan(0);
  });

  it('two years of census state their coverage and ask the seller', () => {
    const two = evidence.filter((entry) => (entry.canonical['month'] ?? '') >= '2024');
    const history = packHistory(HOSPITALS_HISTORY, two);
    expect(history.table.coverage.find((entry) => entry.key === 'drivers')?.summary).toMatch(/2 of 5 years/);
    expect(history.table.asks.find((ask) => ask.needs.includes('HOSPITALS_CENSUS'))?.note).toMatch(/FY2021/);
  });
});

describe('commercial property history (T-184c)', () => {
  // 100,000 sq ft; 95,000 leased in FY2021 falling 5,000 a year; 1,000,000 of base rent a month throughout.
  const evidence = [2021, 2022, 2023, 2024, 2025].flatMap((year, index) =>
    months(year).map((month) =>
      row(`o-${month}`, 'cre.occupancy_month', { month, rentable_sqft: '100000', leased_sqft: String(95000 - 5000 * index), base_rent: '1000000.00', expired_sqft: month.endsWith('-06') && index > 0 ? '5000' : '0' }),
    ),
  );

  it('reads occupancy, rent per leased sq ft and lease expiries by year', () => {
    const history = packHistory(CRE_HISTORY, evidence);
    expect(value(history, 'occupancy')).toMatchObject({ '2021': '0.9500', '2025': '0.7500' });
    // 12,000,000 ÷ (95,000 × 12) × 12 = 126.32 a sq ft a year; FY2025: 12,000,000 ÷ 900,000 × 12 = 160.00.
    expect(value(history, 'rent_per_sqft')).toMatchObject({ '2021': '126.32', '2025': '160.00' });
    expect(value(history, 'lease_expiries')).toMatchObject({ '2021': '0', '2022': '5000' });
  });

  it('drafts the occupancy trend at the multifamily threshold, and gives the latest month a History strip', () => {
    const drafts = COMMERCIAL_PROPERTY_RULES.find((entry) => entry.id === 'cre-occupancy-trend')?.detect({ evidence, pages: [] }) ?? [];
    expect(drafts.map((draft) => draft.title)).toEqual(['Occupancy (leased ÷ rentable sq ft) falling every year, FY2021–FY2025']);
    const report = commercialPropertyMetrics({ evidence, currency: 'USD' });
    const occupancy = report.metrics.find((metric) => metric.key === 'occupancy');
    expect(occupancy).toMatchObject({ value: '0.7500', historyStrip: true });
    expect(occupancy?.history?.map((point) => point.value)).toEqual(['0.9500', '0.9000', '0.8500', '0.8000', '0.7500']);
  });
});

describe('hotels history (T-184c)', () => {
  // 1,000 rooms available a month; 800 sold in FY2021 falling 20 a year; ADR 100.
  const evidence = [2021, 2022, 2023, 2024, 2025].flatMap((year, index) =>
    months(year).map((month) => {
      const sold = 800 - 20 * index;
      return row(`h-${month}`, 'hotels.operating_month', { month, rooms_available: '1000', rooms_sold: String(sold), room_revenue: String(sold * 100) });
    }),
  );

  it('reads occupancy, ADR and RevPAR by year and drafts the occupancy trend once', () => {
    const history = packHistory(HOTELS_HISTORY, evidence);
    expect(value(history, 'occupancy')).toMatchObject({ '2021': '0.8000', '2025': '0.7200' });
    expect(value(history, 'adr')['2023']).toBe('100.00');
    expect(value(history, 'revpar')).toMatchObject({ '2021': '80.00', '2025': '72.00' });
    const drafts = HOTELS_RULES.find((entry) => entry.id === 'hotels-occupancy-trend')?.detect({ evidence, pages: [] }) ?? [];
    expect(drafts.map((draft) => draft.title)).toEqual(['Occupancy falling every year, FY2021–FY2025']);
  });

  it('a 2-point slide is under the threshold and drafts nothing', () => {
    const gentle = evidence.map((entry) => ({ ...entry, canonical: { ...entry.canonical, rooms_sold: String(800 - 5 * (Number(entry.canonical['month']?.slice(0, 4)) - 2021)) } }));
    expect(HOTELS_RULES.find((entry) => entry.id === 'hotels-occupancy-trend')?.detect({ evidence: gentle, pages: [] })).toEqual([]);
  });
});
