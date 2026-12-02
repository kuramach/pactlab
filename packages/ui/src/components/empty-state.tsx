import type { ReactNode } from 'react';
import { cn } from '../utils';
import { TYPE_SCALE } from './type-scale';

/** The website's module mark: a white line icon on a navy-to-indigo tile. Decorative. */
export function Mark({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-mark=""
      className={cn(
        'inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-navy to-indigo-ink text-white dark:to-indigo shadow-md shadow-navy/20 ring-1 ring-inset ring-white/15 [&_svg]:h-6 [&_svg]:w-6',
        className,
      )}
    >
      {children}
    </span>
  );
}

/** The brand's flask, empty and drawn in line only: nothing is in here yet (mock A1). Decorative. */
export function EmptyFlask({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" data-empty-flask="" viewBox="-4 -4 68 90" className={cn('h-20 w-16 shrink-0', className)} fill="none" strokeWidth="3" strokeLinejoin="round">
      <path d="M18 0h24M24 0v26L4 66a8 8 0 0 0 7 12h38a8 8 0 0 0 7-12L36 26V0" className="stroke-foreground" />
      <path d="M12 58h36" className="stroke-indigo" strokeDasharray="4 4" />
    </svg>
  );
}

/**
 * An empty state (T-213f, review item 22 and mock A1; docs/ui-patterns.md): the empty flask, a title that names what
 * is missing, one sentence on how it arrives, and one action that starts it. Never a sentence about filters when
 * there are none, and never a step the reader may not have (a repository they don't use).
 */
export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  /** One sentence on how it arrives; omitted only where the title says it all (an operator's queue). */
  description?: string;
  /** The one next step: a primary button or link. */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div role="status" data-empty-state="" className={cn('flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card px-6 py-8 text-center', className)}>
      <EmptyFlask className="mb-2" />
      <p className={TYPE_SCALE.section}>{title}</p>
      {description ? <p className={cn('max-w-md text-muted-foreground', TYPE_SCALE.body)}>{description}</p> : null}
      {action ? <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
