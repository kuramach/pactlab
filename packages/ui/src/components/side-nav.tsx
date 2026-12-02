import { cn } from '../utils';

export interface SideNavItem {
  href: string;
  label: string;
  /** A short line under the label on wide screens, e.g. what the page holds. */
  hint?: string;
  current?: boolean;
}

/** A few short pages under one heading (T-213i), e.g. Settings' You: Profile, Preferences, Sign-in and security, Help. */
export interface SideNavGroup {
  label: string;
  items: readonly SideNavItem[];
}

function isGroup(entry: SideNavItem | SideNavGroup): entry is SideNavGroup {
  return 'items' in entry;
}

function Entry({ item }: { item: SideNavItem }) {
  return (
    <li className="shrink-0">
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
  );
}

/**
 * A page's own left list of sub-pages (T-213d, approved by Kumar 2026-12-01 from the UX review, item 11): Settings'
 * You, Your organization and Billing. A column beside the content from 768 px; below it, a row of the same links
 * above the content that scrolls sideways, so the content keeps the width. The current page is marked for assistive
 * technology (`aria-current`), not by colour alone. A group (T-213i) names a few pages under one heading, indented
 * beneath it in the column and following it in the row.
 */
export function SideNav({ label, items, className }: { label: string; items: readonly (SideNavItem | SideNavGroup)[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn('-mx-1 overflow-x-auto md:mx-0 md:overflow-visible', className)}>
      <ul className="flex gap-1 px-1 md:flex-col md:px-0">
        {items.map((entry) =>
          isGroup(entry) ? (
            <li key={`group:${entry.label}`} className="flex shrink-0 items-center gap-1 md:flex-col md:items-stretch">
              <span className="whitespace-nowrap px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground md:px-3 md:pb-1 md:pt-2">{entry.label}</span>
              <ul aria-label={entry.label} className="flex gap-1 md:flex-col md:pl-3">
                {entry.items.map((item) => (
                  <Entry key={item.href} item={item} />
                ))}
              </ul>
            </li>
          ) : (
            <Entry key={entry.href} item={entry} />
          ),
        )}
      </ul>
    </nav>
  );
}
