import { describe, expect, it } from 'vitest';
import { livePeriodEnded } from './live-period';

describe('livePeriodEnded (T-087b)', () => {
  const now = new Date('2027-06-01T12:00:00Z');
  it('ends at live_until, not before', () => {
    expect(livePeriodEnded(new Date('2027-06-01T11:59:59Z'), now)).toBe(true);
    expect(livePeriodEnded(new Date('2027-06-01T12:00:00Z'), now)).toBe(true);
    expect(livePeriodEnded(new Date('2027-06-01T12:00:01Z'), now)).toBe(false);
  });
  it('a pact without a live period never ends', () => {
    expect(livePeriodEnded(null, now)).toBe(false);
    expect(livePeriodEnded(undefined, now)).toBe(false);
  });
});
