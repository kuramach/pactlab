import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '../utils';
import { TYPE_SCALE } from './type-scale';

/**
 * The shared data table (T-213f, review item 20 and mock A5; docs/ui-patterns.md): a light header row that stays put
 * while the rows scroll, hairline rows with no stripes, and figures right-aligned in tabular numerals. Build every
 * table from these parts; never draw a table of its own. The `Pager` goes in `footer`, under the rows.
 *
 * The header sticks to the top of the table's own box; pass `scroll` for a long table so the rows scroll under it
 * (capped at 70% of the window), otherwise the table grows with the page.
 */
export function DataTable({
  label,
  children,
  footer,
  scroll = false,
  className,
}: {
  /** The table's accessible name, in the reader's language. */
  label: string;
  children: ReactNode;
  /** Under the rows: the shared Pager, or a line saying how many are shown. */
  footer?: ReactNode;
  scroll?: boolean;
  className?: string;
}) {
  return (
    <div data-data-table="" className={cn('flex flex-col gap-2', className)}>
      <div className={cn('overflow-x-auto', scroll && 'max-h-[70vh] overflow-y-auto')}>
        <table aria-label={label} className={cn('w-full border-collapse text-left', TYPE_SCALE.small)}>
          {children}
        </table>
      </div>
      {footer ? <div className="px-2">{footer}</div> : null}
    </div>
  );
}

/** The header row group: light cloud background, label-size column heads. */
export function THead({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn('text-slate-text', className)} {...props} />;
}

/** The rows: hairlines between them, no stripes. */
export function TBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn('divide-y divide-border/70', className)} {...props} />;
}

export function Tr({ className, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn('align-top', className)} {...props} />;
}

/** A column head. `numeric` right-aligns it over a column of figures. */
export function Th({ numeric = false, className, children, ...props }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      scope={props.scope ?? 'col'}
      className={cn('sticky top-0 z-10 bg-cloud px-3 py-2 align-bottom', TYPE_SCALE.label, numeric && 'text-right', className)}
      {...props}
    >
      {children}
    </th>
  );
}

/** A cell. `numeric` right-aligns a figure in tabular numerals, so columns of numbers line up. */
export function Td({ numeric = false, className, ...props }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td data-numeric={numeric ? '' : undefined} className={cn('px-3 py-2 text-foreground', numeric && 'whitespace-nowrap text-right', className)} {...props} />;
}

/** One row that says the table has nothing in it, across every column. */
export function TEmpty({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={columns} className="px-3 py-6 text-center text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}
