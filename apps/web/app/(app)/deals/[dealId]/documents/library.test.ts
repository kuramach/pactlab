import { describe, expect, it } from 'vitest';
import type { DocumentIntakeView } from '../../../documents/_lib/view';
import { categoryCell, scanLine } from './library';

const intake = (overrides: Partial<DocumentIntakeView>): { intake: DocumentIntakeView } => ({
  intake: {
    state: 'FILED',
    category: 'CUSTOMER_CONTRACT',
    source: 'AI',
    confidence: 0.96,
    reason: 'Titled Master Subscription Agreement.',
    question: null,
    entityName: null,
    counterpartyName: null,
    sourcePath: null,
    ...overrides,
  },
});
const labels = { CUSTOMER_CONTRACT: 'Customer contract' };

describe('library category column (T-098)', () => {
  it('names the category, the customer and who filed it', () => {
    expect(categoryCell(intake({ counterpartyName: 'Acme Logistics LLC' }), labels)).toEqual({
      label: 'Customer contract · Acme Logistics LLC',
      tone: 'reviewed',
      title: 'Filed by AI (96% sure) — Titled Master Subscription Agreement.',
    });
    expect(categoryCell(intake({ source: 'PERSON', confidence: null, reason: null }), labels).title).toBe('Filed by a person');
  });

  it('flags files waiting for a person, with the question on hover', () => {
    expect(categoryCell(intake({ state: 'NEEDS_YOU', question: 'Is this a lease?' }), labels)).toEqual({ label: 'Needs you', tone: 'draft', title: 'Is this a lease?' });
    expect(categoryCell(intake({ state: 'NOT_READ', question: null }), labels)).toEqual({ label: 'Needs you', tone: 'draft' });
  });

  it('shows documents from before intake as not sorted', () => {
    expect(categoryCell({ intake: undefined }, labels)).toEqual({ label: 'Not sorted', tone: 'neutral' });
  });
});

describe('library malware check (T-103)', () => {
  it('says a file is being checked, then blocked or not stored, and nothing once it is ready', () => {
    expect(scanLine({ status: 'SCANNING' })).toEqual({ text: 'Checking for malware…', alert: false });
    expect(scanLine({ status: 'REJECTED_MALWARE' })).toEqual({ text: 'This file was blocked: it looks like malware. It was not stored.', alert: true });
    expect(scanLine({ status: 'SCAN_FAILED' })?.text).toMatch(/couldn't be checked for malware, so it was not stored/);
    expect(scanLine({ status: 'AVAILABLE' })).toBeNull();
    expect(scanLine({ status: 'PURGED' })).toBeNull();
  });
});
