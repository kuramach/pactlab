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

  it('are never hand-built elsewhere, except the lists recorded where they stand', () => {
    // About: a story in chapters and a vision in named phases (T-214f2). The sample deal's walk-through, and a case
    // study's lessons and numbered sources, moved from app/ into views when they were translated (T-214l).
    const recorded: Readonly<Record<string, number>> = { 'about.tsx': 2, 'try.tsx': 1, 'case-studies.tsx': 2 };
    for (const view of readdirSync(VIEWS).filter((name) => name.endsWith('.tsx'))) {
      const lists = read(view).match(/<ol\b/g)?.length ?? 0;
      expect(lists, view).toBe(recorded[view] ?? 0);
    }
    expect(read('about.tsx').match(/not a StepsDiagram \(T-214f2\)/g)).toHaveLength(2);
    expect(read('try.tsx').match(/not a StepsDiagram \(T-214l\)/g)).toHaveLength(1);
    expect(read('case-studies.tsx').match(/not a StepsDiagram \(T-214l\)/g)).toHaveLength(2);
  });
});
