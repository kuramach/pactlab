import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PACK_LENSES } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { LANDED_LENSES, landedLensesFor } from './lenses';

const tracked = (task: string) => ['active', 'review', 'done'].some((state) => existsSync(fileURLToPath(new URL(`../../../tasks/${state}/${task}.md`, import.meta.url))));

describe('the lenses the site names (T-261)', () => {
  it('names only lenses the product offers, each tracked by its build task', () => {
    for (const [id, task] of Object.entries(LANDED_LENSES)) {
      expect(PACK_LENSES[id]?.available, `${id} is not an offered lens`).toBe(true);
      expect(tracked(task), `${id}: ${task} is not active, in review, or done`).toBe(true);
    }
  });

  it('misses no offered lens: add its one line to LANDED_LENSES', () => {
    for (const lens of Object.values(PACK_LENSES).filter((entry) => entry.available)) expect(LANDED_LENSES, `${lens.id} is offered but not on the site`).toHaveProperty([lens.id]);
  });

  it('names nothing for a pack without a landed lens', () => {
    expect(landedLensesFor('baseline')).toEqual([]);
    expect(landedLensesFor('no-such-industry')).toEqual([]);
  });
});
