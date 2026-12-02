import { Fade } from '@pactlab/ui';
import type { ReactNode } from 'react';

/**
 * Subtle motion (T-213h, review item 27): a template remounts on every move between a pact's sections, so the section
 * fades in over 150 ms while the pact header (the layout) stays put. Reduced motion stops it. The page is laid out as
 * the layout laid it out (a column, 24 px apart), so a page of several parts reads the same.
 */
export default function PactSectionTemplate({ children }: { children: ReactNode }) {
  return <Fade className="flex flex-col gap-6">{children}</Fade>;
}
