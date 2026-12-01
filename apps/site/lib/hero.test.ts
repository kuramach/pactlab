import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HERO_ASSETS } from './hero';
import { ANNOUNCEMENT, HOME, POSITIONING, TAGLINE } from './content';

const file = (path: string) => readFileSync(new URL(`../public${path}`, import.meta.url));

describe('home hero video (T-130)', () => {
  it('ships the approved assets byte for byte: no re-encode, and phones get the small file', () => {
    for (const asset of Object.values(HERO_ASSETS)) {
      const bytes = file(asset.path);
      expect(bytes.length, asset.path).toBe(asset.bytes);
      expect(createHash('sha256').update(bytes).digest('hex'), asset.path).toBe(asset.sha256);
    }
    expect(HERO_ASSETS.mobile.bytes).toBeLessThan(HERO_ASSETS.desktop.bytes / 2);
  });

  it('keeps the live hero copy over the video, word for word', () => {
    expect(ANNOUNCEMENT).toEqual({ text: 'Now onboarding design partners for live deals.', link: { href: '/demo', label: 'Book a demo' } });
    expect(HOME.eyebrow).toBe('Due diligence for buyers and sellers');
    expect(POSITIONING).toBe('Due diligence for buyers and sellers: Pactlab checks a seller’s numbers against their own records, cites every finding, and turns what it finds into price and terms.');
    expect(TAGLINE).toBe('Test the pact before you sign it.');
  });
});
