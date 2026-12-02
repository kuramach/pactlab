import { cn } from '../utils';

export interface SideNavItem {
  href: string;
  label: string;
  /** A short line under the label on wide screens, e.g. what the page holds. */
  hint?: string;
  current?: boolean;
}

/**
 * A page's own left list of sub-pages (T-213d, approved by Kumar 2026-12-01 from the UX review, item 11): Settings'
 * You, Your organization and Billing. A column beside the content from 768 px; below it, a row of the same links
 * above the content that scrolls sideways, so the content keeps the width. The current page is marked for assistive
 * technology (`aria-current`), not by colour alone.
 */
export function SideNav({ label, items, className }: { label: string; items: readonly SideNavItem[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn('-mx-1 overflow-x-auto md:mx-0 md:overflow-visible', className)}>
      <ul className="flex gap-1 px-1 md:flex-col md:px-0">
        {items.map((item) => (
          <li key={item.href} className="shrink-0">
            <a
              href={item.href}
              aria-current={item.current ? 'page' : undefined}
              className={cn(
                'flex flex-col rounded-md border-l-2 px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                item.current ? 'border-indigo-ink bg-muted font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <span className="whitespace-nowrap">{item.label}</span>
              {item.hint ? <span className="hidden text-xs font-normal text-muted-foreground md:block">{item.hint}</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
