import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRUCTURING_NOTICE } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { en } from '../../../../../messages/en';

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(here, 'page.tsx'), 'utf8');
const closing = readFileSync(join(here, '../closing/page.tsx'), 'utf8');

/** T-122: the no-advice notice is on every structuring surface. */
describe('structuring surfaces carry the no-advice notice', () => {
  it('says what the domain says', () => {
    expect(en.structuring.notice.replace(/’/g, "'")).toBe(STRUCTURING_NOTICE);
  });

  it('renders it in the header, the window, the tracks, the burn reserve and the references on Structuring', () => {
    expect(page.match(/<StructuringNotice text=\{s\.notice\} \/>/g)?.length).toBe(5);
  });

  it('renders it on the seller’s own closing item', () => {
    const own = closing.slice(closing.indexOf('view.sellerOnly ? ('), closing.indexOf('view.financing ? ('));
    expect(own).toContain('t.m.structuring.notice');
  });
});
