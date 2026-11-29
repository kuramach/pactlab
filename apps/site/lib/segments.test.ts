import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEAD_MAGNETS, magnetText } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { BANNED_WORDS } from './content';
import { buildMagnetPdf, winAnsi } from './magnets';
import { SEGMENT_PAGES, SEGMENT_ROUTES } from './segments';
import { llmsText, MARKETING_PUBLISHED, SITE_ROUTES } from './seo';

const PAGE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../app/(en)/for/[slug]/page.tsx'), 'utf8');
const CLAIMS = ['trusted by', 'our customers', '% faster', 'guarantee', 'certified', 'best-in-class', 'leading', 'case study', 'soc 2', 'iso 27001', 'saved', 'clients'];

describe('audience pages (T-088)', () => {
  it('are three, one per audience, each with its own guide', () => {
    expect(SEGMENT_ROUTES).toEqual(['/for/pe-firms', '/for/corp-dev', '/for/founders']);
    expect(new Set(SEGMENT_PAGES.map((page) => page.magnet)).size).toBe(3);
    for (const page of SEGMENT_PAGES) {
      expect(page.pains.length, page.slug).toBeGreaterThanOrEqual(3);
      expect(page.truths.length, page.slug).toBeGreaterThanOrEqual(3);
    }
  });

  it('link every product truth to a real page, and end at one action and the price', () => {
    for (const page of SEGMENT_PAGES) for (const truth of page.truths) expect(SITE_ROUTES, `${page.slug} -> ${truth.href}`).toContain(truth.href);
    expect(PAGE).toContain('href="/try"');
    expect(PAGE).toContain('Run a pact');
    expect(PAGE).toContain('href="/pricing"');
    expect(PAGE).toContain('<GuideForm');
  });

  it('stay unpublished until SITE_MARKETING_PAGES=on: no sitemap, no llms.txt, noindex', () => {
    expect(MARKETING_PUBLISHED).toBe(false);
    for (const route of SEGMENT_ROUTES) {
      expect(SITE_ROUTES).not.toContain(route);
      expect(llmsText()).not.toContain(route);
    }
    expect(PAGE).toMatch(/MARKETING_PUBLISHED \? metadata : \{ \.\.\.metadata, robots: \{ index: false, follow: false \} \}/);
  });

  it('keep the voice rules and invent no proof, on the pages and in the guides', () => {
    const copy = [JSON.stringify(SEGMENT_PAGES), ...LEAD_MAGNETS.flatMap(magnetText)].join('\n').toLowerCase();
    for (const word of BANNED_WORDS) expect(copy).not.toContain(word);
    for (const claim of CLAIMS) expect(copy).not.toContain(claim);
    // No statistics, counts of deals or customers, or percentages.
    expect(copy).not.toMatch(/\d+\s?%|\d+\+? (deals|customers|firms|teams|founders)/);
  });
});

describe('guide PDFs (T-088)', () => {
  it('draw every line of each guide, sections in order, as a real PDF', async () => {
    for (const magnet of LEAD_MAGNETS) {
      const { bytes, lines } = await buildMagnetPdf(magnet);
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
      const drawn = lines.join(' ').replace(/\s+/g, ' ');
      for (const text of magnetText(magnet)) expect(drawn, magnet).toContain(winAnsi(text).replace(/\s+/g, ' '));
      const headings = magnetText(magnet).filter((text) => /^\d\. /.test(text));
      expect(headings.length, magnet).toBeGreaterThanOrEqual(3);
      expect(headings.map((heading) => drawn.indexOf(heading))).toEqual([...headings.map((heading) => drawn.indexOf(heading))].sort((a, b) => a - b));
    }
  });

  it('are byte-identical from one build to the next', async () => {
    const [first, second] = await Promise.all([buildMagnetPdf('RAISE_READINESS'), buildMagnetPdf('RAISE_READINESS')]);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(true);
  });
});
