import { describe, expect, it } from 'vitest';
import { anchorPresent, editPackItem, sellerPackItem, type PackItem } from './pack';
import { PACK_SECTIONS, PACK_SECTION_LABELS, SELLER_MOVE_BUYS, SELLER_MOVE_KINDS, SELLER_POSTURES, SELLER_POSTURE_ASK } from './registry';

const cited: PackItem = {
  key: 'headline:noi',
  section: 'HEADLINE',
  text: 'Trailing twelve-month NOI of USD 1,234,500.00 from the T-12.',
  anchor: 'USD 1,234,500.00',
  support: 'EVIDENCE',
  sources: [{ kind: 'METRIC', label: 'T-12 NOI (12 rows)', documentId: null, pageNumber: null, evidenceItemIds: [] }],
  citationRemoved: false,
  edited: false,
};

describe('the justification pack: citations survive edits or are visibly lost', () => {
  it('keeps the citation while the text still states the cited figure, however it is written around', () => {
    const edited = editPackItem(cited, 'Net operating income over the last twelve months: 1234500.00 (USD), straight from the T-12.');
    expect(edited).toMatchObject({ support: 'EVIDENCE', citationRemoved: false, edited: true });
    expect(edited.sources).toHaveLength(1);
  });
  it('drops the citation, visibly, when the edit changes the figure', () => {
    const edited = editPackItem(cited, 'Trailing NOI of USD 1,400,000.00.');
    expect(edited).toMatchObject({ support: 'CLAIM', citationRemoved: true, sources: [] });
  });
  it('never turns a claim into evidence, and a seller-added line is a claim', () => {
    const claim: PackItem = { ...cited, support: 'CLAIM', sources: [], anchor: null };
    expect(editPackItem(claim, 'Trailing NOI of USD 1,234,500.00.')).toMatchObject({ support: 'CLAIM', citationRemoved: false });
    expect(sellerPackItem('own:1', 'STRENGTH', '  A loyal  tenant base ')).toMatchObject({ support: 'CLAIM', text: 'A loyal tenant base', sources: [] });
  });
  it('leaves an unchanged item as it was', () => {
    expect(editPackItem(cited, cited.text)).toBe(cited);
  });
  it('reads an anchor of words as words', () => {
    expect(anchorPresent('Occupancy has held above 90% — Stabilised occupancy confirmed by the rent roll.', 'Stabilised occupancy confirmed by the rent roll')).toBe(true);
    expect(anchorPresent('Occupancy is strong.', 'Stabilised occupancy confirmed by the rent roll')).toBe(false);
  });
});

describe('seller registries', () => {
  it('give every posture an ask and every move what it buys', () => {
    for (const posture of SELLER_POSTURES) expect(SELLER_POSTURE_ASK[posture]).toBeDefined();
    for (const kind of SELLER_MOVE_KINDS) expect(SELLER_MOVE_BUYS[kind].length).toBeGreaterThan(10);
    for (const section of PACK_SECTIONS) expect(PACK_SECTION_LABELS[section]).toBeTruthy();
  });
});
