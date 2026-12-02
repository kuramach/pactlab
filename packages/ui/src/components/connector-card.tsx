import type { ReactNode } from 'react';
import { cn } from '../utils';
import { ProviderLogo } from './provider-button/provider-button';
import type { ProviderMark } from './provider-button/brands';
import { TYPE_SCALE } from './type-scale';

/**
 * A connector in a list (T-213g; docs/ui-patterns.md): the provider's mark and name, its badges (how it reaches Pactlab,
 * whether it is connected), the one line of what it proves, and at the foot what a person can do now: the provider's
 * own button (`ProviderButton`), or a plain line when there is nothing to press. Never a button that does nothing.
 */
export function ConnectorCard({
  name,
  mark,
  badges,
  proves,
  detail,
  action,
  className,
}: {
  name: string;
  mark?: { readonly mark: ProviderMark; readonly colour: string | undefined } | null;
  badges?: ReactNode;
  proves: ReactNode;
  /** A short muted line under what it proves, such as its trust level. */
  detail?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div data-connector={name} className={cn('flex h-full flex-col gap-2 rounded-lg border border-border bg-card p-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 font-semibold">
          {mark ? <ProviderLogo mark={mark.mark} colour={mark.colour} className="size-5 shrink-0" /> : null}
          <span className="truncate">{name}</span>
        </span>
        {badges ? <span className="flex flex-wrap gap-1">{badges}</span> : null}
      </div>
      <p className={TYPE_SCALE.small}>{proves}</p>
      {detail ? <p className={cn(TYPE_SCALE.small, 'text-muted-foreground')}>{detail}</p> : null}
      {action ? <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">{action}</div> : null}
    </div>
  );
}
