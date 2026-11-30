import { describe, expect, it } from 'vitest';
import { pullQuickBooks } from '../ledger/quickbooks';
import { QuickBooksFixtureTransport } from '../ledger/quickbooks.fixture';
import { BuildiumFixtureTransport, buildiumFixtureCollectedByMonth } from './buildium.fixture';
import { PM_DROPPED_FIELDS, PM_LEASE_EVIDENCE, PM_PROPERTY_EVIDENCE, PM_RENT_ROLL_EVIDENCE, pmSha256, pullPropertyManagement } from './records';
import { PROPERTY_MANAGEMENT_PLATFORMS } from './exports';

const now = () => new Date('2026-11-29T12:00:00Z');

// Each test pulls the whole synthetic Buildium account; one took 7.8 s on a busy CI runner (2026-11-30).
describe('the Buildium fixture pull', { timeout: 30_000 }, () => {
  it('records every response with its hash, and every record names one', async () => {
    const pull = await pullPropertyManagement(new BuildiumFixtureTransport('briarwood-clean', { now }));
    const keys = new Set(pull.responses.map((r) => r.key));
    expect(pull.records.every((r) => r.responseKey && keys.has(r.responseKey))).toBe(true);
    for (const response of pull.responses) expect(response.sha256).toBe(pmSha256(response.body));
    expect(pull.records.filter((r) => r.evidenceType === PM_RENT_ROLL_EVIDENCE)).toHaveLength(120);
    expect(pull.records.filter((r) => r.evidenceType === PM_PROPERTY_EVIDENCE)).toHaveLength(1);
    expect(pull.issues).toEqual([]);
    // The ledger runs past one page.
    expect(pull.responses.filter((r) => r.endpoint.includes('/ledger?')).length).toBeGreaterThan(1);
  });

  it('keeps the rent roll in the import target’s shape', async () => {
    const pull = await pullPropertyManagement(new BuildiumFixtureTransport('briarwood-clean', { now }));
    const unit = pull.records.find((r) => r.evidenceType === PM_RENT_ROLL_EVIDENCE && r.canonical.status === 'occupied');
    expect(Object.keys(unit!.canonical)).toEqual(expect.arrayContaining(['unit', 'building', 'type', 'sqft', 'status', 'lease_start', 'lease_end', 'in_place_rent', 'market_rent', 'balance_due']));
  });

  it('never keeps tenant contact or payment details, though the raw pages carry them', async () => {
    const pull = await pullPropertyManagement(new BuildiumFixtureTransport('briarwood-planted', { now }));
    expect(pull.responses.some((r) => r.body.includes('@example.invalid'))).toBe(true);
    const stored = JSON.stringify(pull.records);
    expect(stored).not.toContain('@example.invalid');
    expect(stored).not.toContain('+1 555');
    for (const field of PM_DROPPED_FIELDS) for (const record of pull.records) expect(Object.keys(record.canonical)).not.toContain(field);
    const lease = pull.records.find((r) => r.evidenceType === PM_LEASE_EVIDENCE);
    expect(lease?.canonical.tenant_name).toMatch(/\(synthetic\)$/);
  });

  it('plants the annex, the backdated batch, the silent units and the rent bump only in the planted account', async () => {
    const planted = await pullPropertyManagement(new BuildiumFixtureTransport('briarwood-planted', { now }));
    expect(planted.records.filter((r) => r.evidenceType === PM_PROPERTY_EVIDENCE)).toHaveLength(2);
    const lates = planted.records.filter((r) => r.evidenceType === PM_LEASE_EVIDENCE && (r.canonical.created_at ?? '') >= '2026-10-01');
    expect(lates.length).toBe(27);
  });

  it('refuses an account that is not synthetic', () => {
    expect(() => new BuildiumFixtureTransport('somebody' as never)).toThrow();
  });
});

describe('the owner’s books twin', () => {
  it('deposits each month what the clean account collects, within half a percent', async () => {
    const pull = await pullQuickBooks(new QuickBooksFixtureTransport('briarwood-books', { now }));
    const deposits = pull.records.filter((r) => r.canonical.kind === 'DEPOSIT');
    const collected = buildiumFixtureCollectedByMonth('briarwood-clean');
    expect(deposits.length).toBe(collected.size);
    for (const d of deposits) {
      const expected = collected.get(String(d.canonical.txn_date).slice(0, 7)) ?? 0;
      expect(Math.abs(Number(d.canonical.amount) - expected) / expected).toBeLessThan(0.005);
    }
  });
});

describe('the platforms', () => {
  it('lists the five, with only Buildium at level 4', () => {
    expect(PROPERTY_MANAGEMENT_PLATFORMS.map((p) => p.id)).toEqual(['buildium', 'appfolio', 'yardi', 'realpage', 'entrata']);
    expect(PROPERTY_MANAGEMENT_PLATFORMS.filter((p) => p.level === 4).map((p) => p.id)).toEqual(['buildium']);
  });
});
