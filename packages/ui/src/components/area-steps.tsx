import type { ComponentType, ReactNode } from 'react';
import { cn } from '../utils';
import { TYPE_SCALE } from './type-scale';

export interface AreaStep {
  readonly href: string;
  readonly title: ReactNode;
  /** One short line under the title: what this step is for. */
  readonly hint: ReactNode;
  readonly current?: boolean;
}

type LinkLike = ComponentType<{ href: string; className?: string; 'aria-current'?: 'step'; children?: ReactNode }>;

/**
 * Area steps (T-213g, review item 24; docs/ui-patterns.md): the numbered steps along the top of an area that is one
 * journey across several pages, such as the pact's Evidence (Collect, Review, Browse). Each step is a link to its page,
 * numbered, with its title and one line of what it is for; the current one is filled and marked `aria-current="step"`.
 * Below 640 px the hints fold away and the steps stay on one row. `link` lets the app pass its client-side Link.
 */
export function AreaSteps({ label, steps, link, className }: { label: string; steps: readonly AreaStep[]; link?: LinkLike; className?: string }) {
  const Anchor: LinkLike | 'a' = link ?? 'a';
  return (
    <nav aria-label={label} className={className}>
      <ol className="grid grid-flow-col auto-cols-fr gap-2">
        {steps.map((step, index) => (
          <li key={step.href} className="min-w-0">
            <Anchor
              href={step.href}
              aria-current={step.current ? 'step' : undefined}
              className={cn(
                'flex h-full min-h-11 items-start gap-2 rounded-lg border px-3 py-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                step.current ? 'border-primary bg-muted' : 'border-border hover:bg-muted',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full', TYPE_SCALE.label,
                  step.current ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className={cn(TYPE_SCALE.small, 'font-semibold', step.current ? 'text-foreground' : 'text-muted-foreground')}>{step.title}</span>
                <span className={cn(TYPE_SCALE.small, 'hidden text-muted-foreground sm:block')}>{step.hint}</span>
              </span>
            </Anchor>
          </li>
        ))}
      </ol>
    </nav>
  );
}
