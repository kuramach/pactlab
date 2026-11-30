import { describe, expect, it } from 'vitest';
import {
  buildClosingChecklist,
  claimedDate,
  confirmFigure,
  duplicatesWithDifferentFigures,
  metadataAnomalies,
  statedFigures,
  type FigureInput,
} from './engine';
import { FIGURE_STATUSES, INTEGRITY_SIGNAL_EFFECT, INTEGRITY_SIGNALS } from './registry';

const page = { kind: 'DOCUMENT_PAGE' as const, label: 'deck.pdf p.3', documentId: 'd1', pageNumber: 3, evidenceItemIds: [] };
const rows = { kind: 'IMPORT_ROWS' as const, label: 'pnl.csv', documentId: null, pageNumber: null, evidenceItemIds: ['e1'] };
const figure = (overrides: Partial<FigureInput> = {}): FigureInput => ({
  key: 'basis:revenue',
  kind: 'VALUATION_BASIS',
  label: 'Trailing revenue',
  value: '1000',
  currency: 'USD',
  sources: [rows],
  footing: 'NOT_CHECKED',
  footingNote: null,
  claim: null,
  integrity: [],
  findingId: null,
  ...overrides,
});

describe('confirmFigure (confirmation-1)', () => {
  it('confirms a figure that traces to its source', () => {
    expect(confirmFigure(figure())).toMatchObject({ status: 'CONFIRMED', provenance: true });
  });
  it('is inconsistent when the evidence contradicts a claim, or the documents disagree', () => {
    expect(confirmFigure(figure({ kind: 'CLAIM', claim: { status: 'CONTRADICTED', origin: 'PACK_RULE' }, sources: [page] })).status).toBe('INCONSISTENT');
    expect(confirmFigure(figure({ footing: 'DISAGREES', footingNote: 'Filed 900, imported 1000' }))).toMatchObject({ status: 'INCONSISTENT', reason: 'Filed 900, imported 1000' });
  });
  it('treats an original that does not foot as a failed footing', () => {
    expect(confirmFigure(figure({ integrity: ['SOURCE_DISCREPANCY'] })).status).toBe('INCONSISTENT');
  });
  it('keeps claims and hand-sourced entries unconfirmed until documentary evidence verifies them', () => {
    expect(confirmFigure(figure({ kind: 'CLAIM', claim: { status: 'UNVERIFIED', origin: 'MANUAL' }, sources: [] })).status).toBe('UNCONFIRMED');
    const hand = confirmFigure(figure({ kind: 'CLAIM', claim: { status: 'UNVERIFIED', origin: 'HAND_SOURCED' }, sources: [] }));
    expect(hand).toMatchObject({ status: 'UNCONFIRMED', handSourced: true });
    expect(hand.reason).toMatch(/hand-sourced/i);
    // Verified with no evidence linked is still a claim.
    expect(confirmFigure(figure({ kind: 'CLAIM', claim: { status: 'VERIFIED', origin: 'HAND_SOURCED' }, sources: [] })).status).toBe('UNCONFIRMED');
    expect(confirmFigure(figure({ kind: 'CLAIM', claim: { status: 'VERIFIED', origin: 'HAND_SOURCED' }, sources: [rows] })).status).toBe('CONFIRMED');
  });
  it('needs provenance, and holds back a figure whose document carries a signal', () => {
    expect(confirmFigure(figure({ sources: [] })).status).toBe('UNCONFIRMED');
    expect(confirmFigure(figure({ integrity: ['DUPLICATE_DIFFERS'] })).status).toBe('UNCONFIRMED');
    expect(confirmFigure(figure({ integrity: ['CONVERSION_MISMATCH'] })).status).toBe('CONFIRMED');
  });
  it('reads an independent confirmation as documentary evidence from outside the seller (T-200m)', () => {
    const agreed = { confirmationId: 'c1', counterparty: 'First Bank', outcome: 'AGREES' as const, evidenceItemId: 'e9', findingId: null };
    const disagreed = { ...agreed, outcome: 'DISAGREES' as const, findingId: 'f9' };
    const claim = figure({ kind: 'CLAIM', claim: { status: 'UNVERIFIED', origin: 'HAND_SOURCED' }, sources: [] });
    expect(confirmFigure({ ...claim, thirdParty: [agreed] })).toMatchObject({ status: 'CONFIRMED', provenance: true, reason: 'Confirmed directly to the buyer by First Bank.' });
    expect(confirmFigure({ ...claim, thirdParty: [agreed, disagreed] })).toMatchObject({ status: 'INCONSISTENT', findingId: 'f9' });
    // A contradiction in the documents stays a contradiction whatever the counterparty said.
    expect(confirmFigure(figure({ footing: 'DISAGREES', thirdParty: [agreed] })).status).toBe('INCONSISTENT');
  });
  it('covers every status and signal in its registries', () => {
    expect(FIGURE_STATUSES).toHaveLength(3);
    for (const signal of INTEGRITY_SIGNALS) expect(INTEGRITY_SIGNAL_EFFECT[signal]).toBeDefined();
  });
});

describe('integrity signals', () => {
  it('reads figures, never years', () => {
    expect([...statedFigures('Revenue 2025: 1,234,500 and 980.50; units 204')].sort()).toEqual(['1234500', '204', '980.50']);
  });
  it('flags near-duplicates whose figures differ, never exact copies', () => {
    const body = 'Statement of operations for the year ended 31 December 2025. Revenue from rooms and food and beverage, operating expenses and net operating income as reported by management to the lender each quarter. ';
    const a = { id: 'a', name: 'a.pdf', sha256: 'x', text: `${body.repeat(4)} Net operating income 1,250,000` };
    const b = { id: 'b', name: 'b.pdf', sha256: 'y', text: `${body.repeat(4)} Net operating income 1,450,000` };
    const c = { id: 'c', name: 'c.pdf', sha256: 'x', text: a.text };
    const found = duplicatesWithDifferentFigures([a, b, c]);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ documentId: 'a', otherDocumentId: 'b', onlyHere: ['1250000'], onlyThere: ['1450000'] });
  });
  it('reads the date a document states', () => {
    expect(claimedDate('Balance sheet as of 31 December 2025')).toBe('2025-12-31');
    expect(claimedDate('For the year ended December 31, 2025 and the quarter ended 2026-03-31')).toBe('2026-03-31');
    expect(claimedDate('No date here')).toBeNull();
  });
  it('flags creation before the stated date, and long edits after creation', () => {
    expect(metadataAnomalies({ documentId: 'd', createdAt: '2024-06-01T10:00:00Z', modifiedAt: '2024-06-01T10:00:00Z', claimedDate: '2025-12-31' })).toHaveLength(1);
    expect(metadataAnomalies({ documentId: 'd', createdAt: '2026-01-10T00:00:00Z', modifiedAt: '2026-09-10T00:00:00Z', claimedDate: '2025-12-31' })[0]).toMatch(/243 days after/);
    expect(metadataAnomalies({ documentId: 'd', createdAt: '2026-01-10T00:00:00Z', modifiedAt: '2026-01-12T00:00:00Z', claimedDate: '2025-12-31' })).toEqual([]);
  });
});

describe('the closing checklist', () => {
  const item = (key: string, passed: boolean, kind: 'FIGURE' | 'JOINT' = 'FIGURE') => ({ key, kind, title: key, confirms: key, evidence: [], passed, reason: '' });
  it('completes an item only by a passed confirmation or a live waiver', () => {
    const waivers = [
      { itemKey: 'b', action: 'WAIVED' as const, reason: 'Accepted on the seller warranty', by: 'Lead', at: '2026-11-01T00:00:00Z' },
      { itemKey: 'c', action: 'WAIVED' as const, reason: 'Waived first', by: 'Lead', at: '2026-11-01T00:00:00Z' },
      { itemKey: 'c', action: 'WITHDRAWN' as const, reason: null, by: 'Lead', at: '2026-11-02T00:00:00Z' },
      { itemKey: 'j', action: 'WAIVED' as const, reason: 'One side cannot waive a joint item', by: 'Lead', at: '2026-11-01T00:00:00Z' },
    ];
    const list = buildClosingChecklist([item('a', true), item('b', false), item('c', false), item('j', false, 'JOINT')], waivers);
    expect(list.map((entry) => entry.state)).toEqual(['CONFIRMED', 'WAIVED', 'OPEN', 'OPEN']);
    expect(list[1]?.waiver).toMatchObject({ reason: 'Accepted on the seller warranty', by: 'Lead' });
  });
});
