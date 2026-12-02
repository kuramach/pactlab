import type { ComponentType, ReactNode } from 'react';
import { cn } from '../utils';
import { TYPE_SCALE } from './type-scale';

export interface ChipItem {
  readonly href: string;
  readonly label: ReactNode;
  readonly current?: boolean;
}

type LinkLike = ComponentType<{ href: string; className?: string; 'aria-current'?: 'page'; children?: ReactNode }>;

/**
 * Section chips (T-213f, review item 20; docs/ui-patterns.md): the row of rounded links that moves between the parts of
 * one page or tab: the pact's sections, the operator console's tabs, a sub-view's choices. The current one is filled
 * and marked `aria-current="page"`. `link` lets the app pass its client-side Link; a plain anchor otherwise.
 */
export function SectionChips({ label, items, link, className }: { label: string; items: readonly ChipItem[]; link?: LinkLike; className?: string }) {
  const Anchor: LinkLike | 'a' = link ?? 'a';
  return (
    <nav aria-label={label} className={cn('flex flex-wrap gap-2', className)}>
      {items.map((item) => (
        <Anchor
          key={item.href}
          href={item.href}
          aria-current={item.current ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-7 items-center rounded-full border px-3 py-1 transition-colors',
            TYPE_SCALE.small,
            item.current ? 'border-primary bg-muted font-semibold text-foreground' : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          {item.label}
        </Anchor>
      ))}
    </nav>
  );
}
