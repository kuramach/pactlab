import { describe, expect, it } from 'vitest';
import {
  accrue,
  addDays,
  balances,
  clearedAt,
  customerDiscountApplies,
  customerYear,
  decideAttribution,
  leakedProgramFigures,
  payoutConversion,
  planPayout,
  programTermsProblems,
  rateWindow,
  refundMovement,
  RESELLER_CODE,
  resellerCode,
  statement,
  type AttributionForAccrual,
  type LedgerEntry,
  type ProgramTerms,
  type ResellerPrincipals,
} from './index';

/** Kumar's program (2026-10-27) as a stored terms row would hold it: a fixture, never a code default. */
const TERMS: ProgramTerms = {
  version: 1,
  ratesByCustomerYear: ['15', '10', '5'],
  customerDiscount: { percent: '10', months: 12 },
  clearanceDays: 30,
  dealRegistrationDays: 90,
  payoutMinimum: { USD: '100', EUR: '100', JPY: '15000' },
};

const at = (iso: string) => new Date(iso);
const tagged = (over: Partial<AttributionForAccrual> = {}): AttributionForAccrual => ({
  resellerId: 'r1',
  customerOrgId: 'c1',
  firstCollectedAt: at('2026-03-15T00:00:00Z'),
  selfDealing: false,
  standing: 'ACTIVE',
  terminatedAt: null,
  ...over,
});

function entry(over: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e1',
    kind: 'COMMISSION',
    paymentId: 'p1',
    customerOrgId: 'c1',
    customerYear: 1,
    rate: '15',
    amount: '675.00',
    currency: 'USD',
    state: 'ACCRUED',
    at: at('2026-03-15T00:00:00Z'),
    clearsAt: at('2026-04-14T00:00:00Z'),
    payoutId: null,
    ...over,
  };
}

describe('terms', () => {
  it('accepts the program and refuses nonsense', () => {
    expect(programTermsProblems(TERMS)).toEqual([]);
    expect(programTermsProblems({ ...TERMS, ratesByCustomerYear: ['150'], payoutMinimum: { JPY: '1.5' } })).toEqual([
      'Year 1 must be between 0 and 100',
      'The JPY payout minimum has more decimals than JPY allows',
    ]);
  });
});

describe('customer-years and rates', () => {
  const first = at('2026-03-15T10:00:00Z');
  it('runs from the first collected payment', () => {
    expect(customerYear(first, at('2026-03-15T10:00:00Z'))).toBe(1);
    expect(customerYear(first, at('2027-03-15T09:59:59Z'))).toBe(1);
    expect(customerYear(first, at('2027-03-15T10:00:00Z'))).toBe(2);
    expect(customerYear(at('2024-02-29T00:00:00Z'), at('2025-02-28T00:00:00Z'))).toBe(2);
  });

  it('accrues at year 1, 2 and 3 rates, and nothing in year 4 (renewals)', () => {
    const renewals = ['2026-03-15T10:00:00Z', '2027-03-15T10:00:00Z', '2028-03-15T10:00:00Z', '2029-03-15T10:00:00Z'];
    const result = renewals.map((when, i) => accrue(TERMS, tagged({ firstCollectedAt: first }), { id: `p${i}`, customerOrgId: 'c1', collectedAt: at(when), amount: '16200.00', currency: 'USD' }));
    expect(result.map((r) => [r.customerYear, r.rate, r.amount, r.earns])).toEqual([
      [1, '15', '2430.00', true],
      [2, '10', '1620.00', true],
      [3, '5', '810.00', true],
      [4, '0', '0.00', false],
    ]);
    expect(result[3]?.reason).toBe('SCHEDULE_ENDED');
  });

  it('shows the rate plainly with its end', () => {
    expect(rateWindow(TERMS, first, at('2026-11-28T00:00:00Z'))).toEqual({ year: 1, rate: '15', until: at('2027-03-15T10:00:00Z'), ended: false });
    expect(rateWindow(TERMS, first, at('2030-01-01T00:00:00Z'))?.ended).toBe(true);
  });

  it('gives the customer discount through their first year only', () => {
    expect(customerDiscountApplies(TERMS, null, at('2026-03-01T00:00:00Z'))).toBe(true);
    expect(customerDiscountApplies(TERMS, first, at('2027-03-15T09:00:00Z'))).toBe(true);
    expect(customerDiscountApplies(TERMS, first, at('2027-03-15T10:00:00Z'))).toBe(false);
  });

  it('accrues a yen payment in yen, at whole yen', () => {
    const yen = accrue(TERMS, tagged(), { id: 'p', customerOrgId: 'c1', collectedAt: at('2026-04-01T00:00:00Z'), amount: '675003', currency: 'JPY' });
    expect([yen.amount, yen.currency]).toEqual(['101250', 'JPY']);
  });

  it('earns nothing on self-dealing, or after termination for cause; trailing commission continues on exit', () => {
    const payment = { id: 'p', customerOrgId: 'c1', collectedAt: at('2026-06-01T00:00:00Z'), amount: '1000', currency: 'USD' };
    expect(accrue(TERMS, tagged({ selfDealing: true }), payment).reason).toBe('SELF_DEALING');
    expect(accrue(TERMS, tagged({ standing: 'TERMINATED_FOR_CAUSE', terminatedAt: at('2026-05-01T00:00:00Z') }), payment).reason).toBe('TERMINATED_FOR_CAUSE');
    expect(accrue(TERMS, tagged({ standing: 'EXITED' }), payment).earns).toBe(true);
  });
});

describe('the ledger', () => {
  it('becomes payable only after clearance', () => {
    const entries = [entry({})];
    expect(clearedAt(entries, at('2026-04-13T23:59:59Z'))).toEqual([]);
    expect(clearedAt(entries, at('2026-04-14T00:00:00Z'))).toEqual(['e1']);
  });

  it('reverses an accrual on a refund before payout', () => {
    const original = entry({});
    const reversal = refundMovement(original, '4500.00', at('2026-03-20T00:00:00Z'), 'e2');
    expect([reversal.kind, reversal.amount, reversal.state]).toEqual(['REVERSAL', '-675.00', 'ACCRUED']);
    expect(balances([original, reversal])).toEqual([{ currency: 'USD', inClearance: '0.00', payable: '0.00', paid: '0.00' }]);
  });

  it('recovers a post-payout refund from the next payout, negative until then', () => {
    const paid = entry({ state: 'PAID', payoutId: 'po1' });
    const clawback = refundMovement(paid, '4500.00', at('2026-05-01T00:00:00Z'), 'e2');
    expect([clawback.kind, clawback.state]).toEqual(['CLAWBACK', 'PAYABLE']);
    const ledger = [paid, clawback];
    expect(balances(ledger)[0]?.payable).toBe('-675.00');
    expect(planPayout(TERMS, ledger, 'USD').refusal).toBe('NOTHING_PAYABLE');
    const next = entry({ id: 'e3', paymentId: 'p2', amount: '900.00', state: 'PAYABLE' });
    const plan = planPayout(TERMS, [...ledger, next], 'USD');
    expect([plan.ok, plan.amount, plan.entryIds]).toEqual([true, '225.00', ['e2', 'e3']]);
  });

  it('pays out only above the minimum', () => {
    expect(planPayout(TERMS, [entry({ amount: '99.99', state: 'PAYABLE' })], 'USD').refusal).toBe('BELOW_MINIMUM');
    expect(planPayout(TERMS, [entry({ amount: '5', currency: 'GBP', state: 'PAYABLE' })], 'GBP').refusal).toBe('NO_SELF_SERVE_MINIMUM');
  });

  it('states a yen commission paid out in euros with the rate and date, keeping the yen amount', () => {
    expect(payoutConversion('101250', 'JPY', 'EUR', { rate: '0.006123', date: '2026-05-15' })).toEqual({
      amount: '101250', currency: 'JPY', payoutAmount: '619.95', payoutCurrency: 'EUR', rate: '0.006123', rateDate: '2026-05-15',
    });
    expect(() => payoutConversion('101250', 'JPY', 'EUR', null)).toThrow(RangeError);
  });

  it('itemizes a month', () => {
    const s = statement({
      period: '2026-03',
      entries: [entry({}), entry({ id: 'e9', at: at('2026-04-02T00:00:00Z') })],
      customerName: () => 'Customer X',
      charges: new Map([['p1', '4500.00']]),
      payouts: [],
    });
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ customer: 'Customer X', charge: '4500.00', rate: '15', amount: '675.00', state: 'ACCRUED' });
    expect(s.totals).toEqual([{ currency: 'USD', amount: '675.00' }]);
  });
});

describe('attribution', () => {
  const principals = (id: string): ResellerPrincipals => ({ resellerId: id, organizationIds: id === 'r1' ? ['reseller-org'] : [], userIds: id === 'r1' ? ['u-owner'] : [] });
  const customer = { organizationId: 'c1', emailDomain: 'acme.example', ownerUserIds: ['u-c'], at: at('2026-06-01T00:00:00Z') };
  const registration = { id: 'dr1', resellerId: 'r2', status: 'APPROVED' as const, prospectDomain: 'acme.example', approvedAt: at('2026-05-01T00:00:00Z'), expiresAt: addDays(at('2026-05-01T00:00:00Z'), 90) };

  it('tags on a valid code and locks: a second code cannot re-tag', () => {
    expect(decideAttribution({ existing: null, code: { resellerId: 'r1', valid: true, via: 'CODE' }, registrations: [], customer, principals })).toMatchObject({ outcome: 'TAGGED', resellerId: 'r1', source: 'CODE' });
    expect(decideAttribution({ existing: { resellerId: 'r1', source: 'CODE' }, code: { resellerId: 'r2', valid: true, via: 'LINK' }, registrations: [], customer, principals })).toEqual({ outcome: 'ALREADY_TAGGED', resellerId: 'r1', flag: 'SECOND_CODE' });
  });

  it('refuses self-dealing and flags it', () => {
    const own = { ...customer, organizationId: 'reseller-org' };
    expect(decideAttribution({ existing: null, code: { resellerId: 'r1', valid: true, via: 'CODE' }, registrations: [], customer: own, principals })).toEqual({ outcome: 'SELF_DEALING', resellerId: 'r1', flag: 'SELF_DEALING' });
    const principalOwned = { ...customer, ownerUserIds: ['u-owner'] };
    expect(decideAttribution({ existing: null, code: { resellerId: 'r1', valid: true, via: 'CODE' }, registrations: [], customer: principalOwned, principals }).outcome).toBe('SELF_DEALING');
  });

  it('tags a registered prospect without a code inside the window, and not after it', () => {
    expect(decideAttribution({ existing: null, code: null, registrations: [registration], customer, principals })).toMatchObject({ outcome: 'TAGGED', resellerId: 'r2', source: 'DEAL_REGISTRATION', registrationId: 'dr1' });
    const late = { ...customer, at: at('2026-07-31T00:00:00Z') };
    expect(decideAttribution({ existing: null, code: null, registrations: [registration], customer: late, principals })).toEqual({ outcome: 'NONE', flag: null });
    expect(decideAttribution({ existing: null, code: { resellerId: 'r1', valid: true, via: 'CODE' }, registrations: [registration], customer, principals })).toMatchObject({ resellerId: 'r2', flag: 'REGISTERED_ELSEWHERE' });
  });

  it('makes readable codes', () => {
    let i = 0;
    const code = resellerCode('Meridian Advisory GmbH', () => i++ % 32);
    expect(code).toMatch(RESELLER_CODE);
    expect(code.startsWith('MERIDIAN-')).toBe(true);
  });
});

describe('the public-surface guard', () => {
  it('finds the program figures as rates, in every launch language', () => {
    expect(leakedProgramFigures('Earn 15% on every customer', TERMS)).toEqual(['15%']);
    expect(leakedProgramFigures('Kunden erhalten 10 Prozent Rabatt', TERMS)).toEqual(['10 Prozent']);
    expect(leakedProgramFigures('手数料は5％です', TERMS)).toEqual(['5％']);
    expect(leakedProgramFigures('Partners get demo access, co-marketing and a real portal. 150 deals, 2015.', TERMS)).toEqual([]);
  });
});
