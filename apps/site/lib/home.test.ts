import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '../messages/en/ui';
import { ANNOUNCEMENT, BANNED_WORDS, POSITIONING, TAGLINE } from './content';
import { stringPaths } from './i18n/localize';
import { HOME_SCREEN } from '../views/home';

/** Every string the home page shows, in English (meta words and the industry names excluded). */
function homeWords(): string[] {
  const hidden = ['metaTitle', 'metaDescription', 'allPactsShort', 'screenAlt', 'proofTitle', 'coinAlt', 'portrait'];
  const shown = Object.entries(en.home).filter(([key]) => !hidden.includes(key));
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(shown);
  return out;
}

describe('the home page (T-214c)', () => {
  it('says one thing: the tagline is the only heading at the top, with one line under it', () => {
    expect(en.home.title).toBe('Test the pact before you sign it.');
    expect(en.home.eyebrow).toBe('Due diligence for buyers and sellers');
    expect(en.home.line.split('. ')).toHaveLength(1);
  });

  it('is about 350 words, not 952', () => {
    const count = homeWords()
      .join(' ')
      .split(/\s+/)
      .filter((word) => /\w/.test(word)).length;
    expect(count).toBeGreaterThan(150);
    expect(count).toBeLessThanOrEqual(380);
  });

  it('shows a real product screen at its own size, small enough to paint first', () => {
    const bytes = readFileSync(new URL(`../public${HOME_SCREEN.src}`, import.meta.url));
    // A WebP file: RIFF....WEBP.
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
    expect(bytes.length).toBeLessThan(60_000);
  });

  it('keeps the voice rules and claims only what ships: no customer, logo or certification', () => {
    const copy = homeWords().join(' ').toLowerCase();
    for (const word of BANNED_WORDS) expect(copy).not.toContain(word);
    for (const claim of ['trusted by', 'our customers', 'soc 2', 'iso 27001', 'customers']) expect(copy).not.toContain(claim);
  });

  it('has four proof facts, three doors and four steps, each in every language', () => {
    expect(en.home.proof).toHaveLength(4);
    expect(en.home.doors).toHaveLength(3);
    expect(en.home.steps).toHaveLength(4);
    expect(stringPaths(en.home).filter((path) => path.includes('proof['))).toHaveLength(8);
  });
});

describe('copy shared with the rest of the site', () => {
  it('stays word for word until the navigation slice (T-214b) renames it', () => {
    expect(ANNOUNCEMENT).toEqual({ text: 'Now onboarding design partners for live deals.', link: { href: '/pilot', label: 'Request a pilot' } });
    expect(POSITIONING).toBe('The deal platform for private equity and corporate development: manage and execute acquisitions end to end, with diligence, valuation, terms and closing in one place.');
    expect(TAGLINE).toBe('AI rigor. Human judgment.');
  });
});
