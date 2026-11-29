import { describe, expect, it } from 'vitest';
import { READINESS_ITEMS } from '../packs/venture';
import { LEAD_MAGNETS, LEAD_SEGMENTS, magnetDocument, magnetText, SEGMENT_MAGNET, SEGMENT_SLUGS } from './index';

describe('marketing guides (T-088)', () => {
  it('offers each audience its own guide, with its own page', () => {
    expect(new Set(LEAD_SEGMENTS.map((segment) => SEGMENT_MAGNET[segment])).size).toBe(LEAD_MAGNETS.length);
    expect(Object.values(SEGMENT_SLUGS)).toEqual(['pe-firms', 'corp-dev', 'founders']);
  });

  it('builds every guide from product rules, sections first', () => {
    for (const magnet of LEAD_MAGNETS) {
      const doc = magnetDocument(magnet);
      expect(doc.sections.length, magnet).toBeGreaterThanOrEqual(3);
      for (const section of doc.sections) expect(section.items.length, section.heading).toBeGreaterThanOrEqual(1);
      expect(doc.file).toMatch(/^[a-z-]+\.pdf$/);
    }
    // The raise checklist is the Venture Raise investor checklist, item for item.
    const raise = magnetText('RAISE_READINESS').join('\n');
    for (const item of READINESS_ITEMS) expect(raise).toContain(item.why);
    // The screening checklist names the three verdicts the product records.
    const screening = magnetText('PRE_DILIGENCE_SCREENING').join('\n');
    for (const verdict of ['Go', 'No-go', 'Needs more']) expect(screening).toContain(verdict);
    expect(magnetText('POST_CLOSE_PRESERVATION').join('\n')).toMatch(/Assets to preserve[\s\S]*Actions to carry out[\s\S]*Items to watch/);
  });

  it('claims no customers, results or numbers it cannot back', () => {
    const text = LEAD_MAGNETS.flatMap(magnetText).join('\n').toLowerCase();
    for (const claim of ['trusted by', 'our customers', '% faster', 'guarantee', 'certified', 'case study', 'saved', 'revolutionary']) expect(text).not.toContain(claim);
    expect(text).not.toMatch(/\d+\s?%/);
  });
});
