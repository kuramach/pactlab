import { describe, expect, it } from 'vitest';
import { STRUCTURING_STEP_KEYS, STRUCTURING_TRACK_DEFINITIONS, STRUCTURING_TRACKS, stepDefinition, stepState, structuringWindow, type StepEntry } from './registry';

const entry = (id: string, kind: StepEntry['kind'], capacity: StepEntry['capacity'], recordedAt: string): StepEntry => ({ id, kind, capacity, recordedAt });

describe('structuring registry (T-122)', () => {
  it('has the IDGT track as the one primary track, with its transfer, payments and repayment steps', () => {
    expect(STRUCTURING_TRACKS.filter((track) => STRUCTURING_TRACK_DEFINITIONS[track].primary)).toEqual(['IDGT_SALE']);
    const records = STRUCTURING_TRACK_DEFINITIONS.IDGT_SALE.steps.map((entry) => entry.record);
    expect(records).toContain('TRANSFER');
    expect(records).toContain('PAYMENTS');
    expect(records).toContain('REPAYMENT');
    expect(records).toContain('NOTE_TERMS');
  });

  it('never reuses a step key across tracks', () => {
    expect(new Set(STRUCTURING_STEP_KEYS).size).toBe(STRUCTURING_STEP_KEYS.length);
  });

  it('runs the window OPEN → AT RISK at a letter of intent → CLOSED at a binding agreement', () => {
    expect(structuringWindow({ loiIssuedAt: null, bindingAgreementAt: null })).toEqual({ window: 'OPEN', cause: 'PACT_TIMELINE', since: null });
    expect(structuringWindow({ loiIssuedAt: '2026-11-01T00:00:00.000Z', bindingAgreementAt: null })).toEqual({ window: 'AT_RISK', cause: 'LOI_ISSUED', since: '2026-11-01T00:00:00.000Z' });
    expect(structuringWindow({ loiIssuedAt: '2026-11-01T00:00:00.000Z', bindingAgreementAt: '2026-12-01T00:00:00.000Z' }).window).toBe('CLOSED');
  });

  it('counts a step done by its latest mark, and confirmed only by its own advisor seat after that mark', () => {
    const trust = stepDefinition('IDGT_SALE', 'TRUST_DRAFTED');
    if (!trust) throw new Error('missing step');
    const done = entry('a', 'DONE', 'SELLER', '2026-10-01T00:00:00.000Z');
    expect(stepState(trust, [done], null)).toMatchObject({ done: true, confirmed: false });
    expect(stepState(trust, [done, entry('b', 'CONFIRMED', 'CPA', '2026-10-02T00:00:00.000Z')], null).confirmed).toBe(false);
    expect(stepState(trust, [done, entry('c', 'CONFIRMED', 'ESTATE_ATTORNEY', '2026-10-02T00:00:00.000Z')], null).confirmed).toBe(true);
    // Reopened, a confirmation before it no longer counts; marked done again, it needs a fresh one.
    const later = [done, entry('c', 'CONFIRMED', 'ESTATE_ATTORNEY', '2026-10-02T00:00:00.000Z'), entry('d', 'REOPENED', 'SELLER', '2026-10-03T00:00:00.000Z'), entry('e', 'DONE', 'SELLER', '2026-10-04T00:00:00.000Z')];
    expect(stepState(trust, later, null)).toMatchObject({ done: true, confirmed: false });
  });

  it('flags a pre-LOI step done after a letter of intent was issued', () => {
    const appraisal = stepDefinition('IDGT_SALE', 'QUALIFIED_APPRAISAL');
    if (!appraisal) throw new Error('missing step');
    expect(stepState(appraisal, [entry('a', 'DONE', 'CPA', '2026-11-05T00:00:00.000Z')], '2026-11-01T00:00:00.000Z').lateForWindow).toBe(true);
    expect(stepState(appraisal, [entry('a', 'DONE', 'CPA', '2026-10-05T00:00:00.000Z')], '2026-11-01T00:00:00.000Z').lateForWindow).toBe(false);
  });
});
