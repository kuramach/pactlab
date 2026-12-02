import { describe, expect, it } from 'vitest';
import { figureTrustLevel, preferHighest, storedTrustLevel, trustBadgeLabel, trustLevelOf } from '../evidence/trust';
import { approvalOwed, assignPseudonyms, cleanTeamStatus, confirmationExpiry, confirmationOutcome, confirmationStatus, disclosureStage, isNameReleased, maskAccountNumber, pseudonymLetter, stageAtLeast } from './index';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('the trust ladder', () => {
  it('computes levels 1–4 from the source', () => {
    expect(trustLevelOf({ kind: 'claim' })).toBe(1);
    expect(trustLevelOf({ kind: 'evidence', provider: 'billing_upload', origin: 'STANDARD', providerPullId: null, rinsed: false })).toBe(2);
    expect(trustLevelOf({ kind: 'document', rinsed: true })).toBe(3);
    expect(trustLevelOf({ kind: 'evidence', provider: 'quickbooks', origin: 'VERIFIED_SOURCE', providerPullId: 'p1', rinsed: false })).toBe(4);
  });

  it('never reads a verified source without a recorded provider response as a pull', () => {
    expect(trustLevelOf({ kind: 'evidence', provider: 'quickbooks', origin: 'VERIFIED_SOURCE', providerPullId: null, rinsed: false })).toBe(2);
    expect(trustLevelOf({ kind: 'evidence', provider: 'stripe', origin: 'STANDARD', providerPullId: 'p1', rinsed: false })).toBe(2);
  });

  it('reads a record\'s stored level 1–4, and computes it from the source when none is stored or it is out of range', () => {
    const pull = { kind: 'evidence', provider: 'quickbooks', origin: 'VERIFIED_SOURCE', providerPullId: 'p1', rinsed: false } as const;
    expect(storedTrustLevel(3, pull)).toBe(3);
    expect(storedTrustLevel(null, pull)).toBe(4);
    expect(storedTrustLevel(5, pull)).toBe(4);
    expect(storedTrustLevel(0, { ...pull, origin: 'STANDARD' })).toBe(2);
  });

  it('gives a figure its weakest source, and none without a source', () => {
    expect(figureTrustLevel([4, 4, 2])).toBe(2);
    expect(figureTrustLevel([])).toBeNull();
  });

  it('prefers the highest set when sources compete', () => {
    const upload = { name: 'upload', trustLevel: 2 as const };
    const pull = { name: 'pull', trustLevel: 4 as const };
    const { chosen, others } = preferHighest([upload, pull]);
    expect(chosen?.name).toBe('pull');
    expect(others).toEqual([upload]);
  });

  it('labels a badge, with the basis level 5 states', () => {
    expect(trustBadgeLabel(4)).toBe('Level 4 · Pulled');
    expect(trustBadgeLabel(5, 'Revenue verified against the bank: matches within 0.4%')).toBe('Triangulated: Revenue verified against the bank: matches within 0.4%');
  });
});

describe('disclosure stages', () => {
  const now = day('2027-02-01');
  it('starts at the teaser', () => {
    expect(disclosureStage({ ndaAt: null, loiCountersignedAt: null, exclusivityEndsAt: null, now })).toBe('TEASER');
  });
  it('moves to NDA once one is in place, not before', () => {
    expect(disclosureStage({ ndaAt: day('2027-01-10'), loiCountersignedAt: null, exclusivityEndsAt: null, now })).toBe('NDA');
    expect(disclosureStage({ ndaAt: day('2027-03-10'), loiCountersignedAt: null, exclusivityEndsAt: null, now })).toBe('TEASER');
  });
  it('is LOI only while exclusivity runs, then falls back to NDA', () => {
    expect(disclosureStage({ ndaAt: day('2027-01-01'), loiCountersignedAt: day('2027-01-20'), exclusivityEndsAt: day('2027-03-01'), now })).toBe('LOI');
    expect(disclosureStage({ ndaAt: day('2027-01-01'), loiCountersignedAt: day('2027-01-02'), exclusivityEndsAt: day('2027-01-30'), now })).toBe('NDA');
  });
  it('orders stages', () => {
    expect(stageAtLeast('NDA', 'TEASER')).toBe(true);
    expect(stageAtLeast('TEASER', 'NDA')).toBe(false);
  });
});

describe('releases', () => {
  const all = [{ audience: 'BUYER' as const, scope: { kind: 'ALL' as const }, withdrawnAt: null }];
  it('never releases a name before LOI, even when the seller has released it', () => {
    expect(isNameReleased('NDA', 'c1', all)).toBe(false);
    expect(isNameReleased('TEASER', 'c1', all)).toBe(false);
  });
  it('releases at LOI only what the seller released, and not after a withdrawal', () => {
    expect(isNameReleased('LOI', 'c1', [])).toBe(false);
    expect(isNameReleased('LOI', 'c1', all)).toBe(true);
    expect(isNameReleased('LOI', 'c1', [{ audience: 'BUYER', scope: { kind: 'RECORDS', recordIds: ['c2'] }, withdrawnAt: null }])).toBe(false);
    expect(isNameReleased('LOI', 'c1', [{ audience: 'BUYER', scope: { kind: 'ALL' }, withdrawnAt: day('2027-01-01') }])).toBe(false);
  });
  it('keeps clean-team releases from the rest of the buyer side', () => {
    expect(isNameReleased('LOI', 'c1', [{ audience: 'CLEAN_TEAM', scope: { kind: 'ALL' }, withdrawnAt: null }])).toBe(false);
  });
});

describe('pseudonyms and masking', () => {
  it('letters past Z', () => {
    expect([0, 25, 26, 27, 701, 702].map(pseudonymLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  });
  it('gives the largest the first letter, and keeps letters already given', () => {
    const first = assignPseudonyms(new Map(), [
      { key: 'k1', size: '100.00' },
      { key: 'k2', size: '900.00' },
      { key: 'k3', size: '50' },
    ]);
    expect(Object.fromEntries(first)).toEqual({ k2: 'A', k1: 'B', k3: 'C' });
    const later = assignPseudonyms(first, [
      { key: 'k1', size: '5000' },
      { key: 'k4', size: '10000' },
    ]);
    expect(later.get('k1')).toBe('B');
    expect(later.get('k4')).toBe('D');
  });
  it('masks account numbers to the last four', () => {
    expect(maskAccountNumber('0123-4567-8901')).toBe('••••8901');
    expect(maskAccountNumber(null)).toBeNull();
  });
});

describe('the clean team and independent confirmations (T-200h)', () => {
  const at = new Date('2026-11-29T00:00:00Z');
  it('is active only once both sides approved, and ends for good', () => {
    expect(cleanTeamStatus({ sellerApprovedAt: at, buyerApprovedAt: null, endedAt: null })).toBe('AWAITING_BUYER');
    expect(cleanTeamStatus({ sellerApprovedAt: null, buyerApprovedAt: at, endedAt: null })).toBe('AWAITING_SELLER');
    expect(cleanTeamStatus({ sellerApprovedAt: at, buyerApprovedAt: at, endedAt: null })).toBe('ACTIVE');
    expect(cleanTeamStatus({ sellerApprovedAt: at, buyerApprovedAt: at, endedAt: at })).toBe('ENDED');
  });

  it('owes an approval only to the side that has not given it', () => {
    const awaitingBuyer = { sellerApprovedAt: at, buyerApprovedAt: null, endedAt: null };
    expect(approvalOwed(awaitingBuyer, { sellerParty: true, buyerDealLead: false })).toBeNull();
    expect(approvalOwed(awaitingBuyer, { sellerParty: false, buyerDealLead: true })).toBe('BUYER');
  });

  it('shows a clean-team release only to active members', () => {
    const releases = [{ audience: 'CLEAN_TEAM' as const, scope: { kind: 'ALL' as const }, withdrawnAt: null }];
    expect(isNameReleased('LOI', 'k', releases)).toBe(false);
    expect(isNameReleased('LOI', 'k', releases, 'CLEAN_TEAM')).toBe(true);
    expect(isNameReleased('NDA', 'k', releases, 'CLEAN_TEAM')).toBe(false);
  });

  it('reads a sent request past its 14 days as expired', () => {
    const expires = confirmationExpiry(at);
    expect(expires.toISOString()).toBe('2026-12-13T00:00:00.000Z');
    expect(confirmationStatus('SENT', expires, new Date('2026-12-12T23:59:59Z'))).toBe('SENT');
    expect(confirmationStatus('SENT', expires, expires)).toBe('EXPIRED');
    expect(confirmationStatus('ANSWERED', expires, new Date('2027-01-01T00:00:00Z'))).toBe('ANSWERED');
  });

  it('reads an answered confirmation with its recorded response as level 4', () => {
    expect(trustLevelOf({ kind: 'evidence', provider: 'third-party-confirmation', origin: 'STANDARD', providerPullId: 'p1', rinsed: false })).toBe(4);
    expect(trustLevelOf({ kind: 'evidence', provider: 'third-party-confirmation', origin: 'STANDARD', providerPullId: null, rinsed: false })).toBe(2);
  });
});

describe('reading a confirmation answer (T-200m)', () => {
  it('agrees, tolerates a rounding difference, and flags a disagreement or a decline', () => {
    expect(confirmationOutcome({ statedAmount: '1000000.00', answer: 'AGREED', answerAmount: null })).toEqual({ kind: 'AGREED' });
    expect(confirmationOutcome({ statedAmount: '1000000.00', answer: 'DISAGREED', answerAmount: '1004000' })).toEqual({ kind: 'WITHIN_TOLERANCE', difference: '4000' });
    expect(confirmationOutcome({ statedAmount: '1000000.00', answer: 'DISAGREED', answerAmount: '1005000' })).toEqual({ kind: 'WITHIN_TOLERANCE', difference: '5000' });
    expect(confirmationOutcome({ statedAmount: '1000000.00', answer: 'DISAGREED', answerAmount: '820000.50' })).toEqual({ kind: 'DISAGREED', difference: '-179999.5', share: '17.99995' });
    expect(confirmationOutcome({ statedAmount: '0', answer: 'DISAGREED', answerAmount: '10' })).toEqual({ kind: 'DISAGREED', difference: '10', share: '' });
    expect(confirmationOutcome({ statedAmount: '500', answer: 'DECLINED', answerAmount: null })).toEqual({ kind: 'DECLINED' });
  });
});
