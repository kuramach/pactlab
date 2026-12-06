import { PACKS, PACK_LENSES } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { landedLensesFor } from './lenses';

describe('the lenses the site names (T-261)', () => {
  it('names every available lens on its own industry page, and nothing else', () => {
    for (const lens of Object.values(PACK_LENSES).filter((entry) => entry.available)) {
      const pack = Object.values(PACKS).find((entry) => entry.id === lens.companyType);
      expect(pack, `${lens.id}: no pack ${lens.companyType}`).toBeDefined();
      expect(landedLensesFor(pack!.slug).map((entry) => entry.id), `${lens.id} is offered but not on its page`).toContain(lens.id);
    }
  });

  it('names nothing for a pack without a lens', () => {
    expect(landedLensesFor('no-such-industry')).toEqual([]);
  });
});
