import { cn } from '../utils';

/** A grey block standing in for content that is on its way. Decorative: the region around it says it is loading. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" data-skeleton="" className={cn('block rounded-md bg-muted [animation:pactlab-pulse_1.6s_ease-in-out_infinite]', className)} />;
}

/**
 * A page's loading placeholder (T-213f, review item 23; docs/ui-patterns.md): the shape of what is coming, in grey,
 * so a slow page never leaves the previous one frozen on screen. `label` is said once to screen readers.
 * `shape`: `pact` (the navy pact header, its tabs and a section), `list` (a title, filters and rows), `table` (a title
 * and a table) or `reader` (a list beside a page).
 */
export function PageSkeleton({ label, shape = 'list', rows = 6 }: { label: string; shape?: 'pact' | 'list' | 'table' | 'reader'; rows?: number }) {
  const lines = Array.from({ length: rows }, (_, index) => index);
  return (
    <div role="status" aria-busy="true" aria-live="polite" data-page-skeleton={shape} className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      {shape === 'pact' ? (
        <>
          <span aria-hidden="true" data-skeleton="" className="block h-36 w-full rounded-3xl bg-navy/90 [animation:pactlab-pulse_1.6s_ease-in-out_infinite]" />
          <div className="flex gap-6 border-b border-border pb-3">
            {[0, 1, 2, 3].map((tab) => (
              <Skeleton key={tab} className="h-4 w-20" />
            ))}
          </div>
        </>
      ) : null}
      <Skeleton className="h-7 w-64 max-w-full" />
      <Skeleton className="h-4 w-96 max-w-full" />
      {shape === 'reader' ? (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="flex flex-col gap-2">
            {lines.map((line) => (
              <Skeleton key={line} className="h-10 w-full" />
            ))}
          </div>
          <Skeleton className="h-96 w-full" />
        </div>
      ) : (
        <div className="flex flex-col gap-2 rounded-2xl border border-foreground/10 p-4">
          {shape === 'table' ? <Skeleton className="h-6 w-full" /> : <Skeleton className="h-8 w-80 max-w-full" />}
          {lines.map((line) => (
            <Skeleton key={line} className={cn('h-10', line % 3 === 2 ? 'w-4/5' : 'w-full')} />
          ))}
        </div>
      )}
    </div>
  );
}
