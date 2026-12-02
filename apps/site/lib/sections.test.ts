import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const VIEWS = fileURLToPath(new URL('../views/', import.meta.url));
const read = (name: string) => readFileSync(`${VIEWS}${name}`, 'utf8');

/**
 * One pattern for numbered steps (T-214 item 23, T-214f2): a page's step list is `StepsDiagram`. The only ordered lists
 * left in the page views are About's, recorded where they stand: a story in chapters and a vision in named phases.
 */
describe('numbered steps on the site', () => {
  it('are StepsDiagram on the connectors and partner pages', () => {
    for (const view of ['connectors.tsx', 'resellers.tsx', 'home.tsx']) {
      expect(read(view), view).toContain('<StepsDiagram');
      expect(read(view), view).not.toContain('<ol');
    }
  });

  it('are never hand-built elsewhere, except About’s two recorded lists', () => {
    for (const view of readdirSync(VIEWS).filter((name) => name.endsWith('.tsx'))) {
      const lists = read(view).match(/<ol\b/g)?.length ?? 0;
      expect(lists, view).toBe(view === 'about.tsx' ? 2 : 0);
    }
    expect(read('about.tsx').match(/not a StepsDiagram \(T-214f2\)/g)).toHaveLength(2);
  });
});
