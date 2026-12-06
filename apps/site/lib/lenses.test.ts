import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PACK_LENSES } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { LANDED_LENSES, landedLensesFor, PENDING_LENSES } from './lenses';

const done = (task: string) => existsSync(fileURLToPath(new URL(`../../../tasks/done/${task}.md`, import.meta.url)));

describe('the lenses the site names (T-261)', () => {
  it('names only lenses the product offers, each built by a task in done/', () => {
    for (const [id, task] of Object.entries(LANDED_LENSES)) {
      expect(PACK_LENSES[id]?.available, `${id} is not an offered lens`).toBe(true);
      expect(done(task), `${id}: ${task} is not in tasks/done/`).toBe(true);
    }
  });

  it('misses no offered lens: add its one line to LANDED_LENSES (or PENDING_LENSES while its task is in review)', () => {
    for (const lens of Object.values(PACK_LENSES).filter((entry) => entry.available)) expect(lens.id in LANDED_LENSES || lens.id in PENDING_LENSES, `${lens.id} is offered but not on the site`).toBe(true);
  });

  it('a pending lens moves to LANDED_LENSES once its task is done', () => {
    for (const [id, task] of Object.entries(PENDING_LENSES)) {
      expect(PACK_LENSES[id]?.available, `${id} is not an offered lens`).toBe(true);
      expect(done(task), `${id}: ${task} is in tasks/done/ — move it to LANDED_LENSES`).toBe(false);
    }
  });

  it('names nothing for a pack without a landed lens', () => {
    expect(landedLensesFor('baseline')).toEqual([]);
    expect(landedLensesFor('no-such-industry')).toEqual([]);
  });
});
