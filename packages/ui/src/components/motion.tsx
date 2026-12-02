import type { ReactNode } from 'react';
import { cn } from '../utils';

/**
 * Subtle motion (T-213h, review item 27, docs/ui-patterns.md): its children fade in over 150 ms when it mounts. Give
 * it a `key` that changes with what it shows (a finding's status) so it fades when that changes; a route's template
 * remounts it on every section change. Reduced motion stops it, with every other animation (styles.css).
 */
export function Fade({ children, className, as = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'span' }) {
  const Element = as;
  return <Element className={cn('pactlab-fade', className)}>{children}</Element>;
}
