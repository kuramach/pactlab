import { cn } from '../utils';
import { TYPE_SCALE } from './type-scale';

/**
 * Charts that earn their space (T-213h, review item 27, docs/ui-patterns.md): a chart is drawn only from three values
 * up. With fewer, the same figures read better as a line of text ("3 Medium · 1 High"), so a donut with one slice or
 * a bar chart of two bars becomes `ChartSummary`. The figures and their order are the chart's own.
 */
export const MIN_CHART_VALUES = 3;

/** Whether a chart of this many values (slices, bars, points) is worth drawing. */
export function chartEarnsSpace(values: number): boolean {
  return values >= MIN_CHART_VALUES;
}

export function ChartSummary({
  label,
  items,
  className,
}: {
  /** What the chart would have shown; read by assistive technology. */
  label: string;
  items: readonly { name: string; value: string }[];
  className?: string;
}) {
  return (
    <p aria-label={label} data-chart-summary="" className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-1', TYPE_SCALE.body, className)}>
      {items.map((item, index) => (
        <span key={`${item.name}-${index}`} className="inline-flex items-baseline gap-1">
          {index > 0 ? (
            <span aria-hidden className="text-muted-foreground">
              ·
            </span>
          ) : null}
          <span data-numeric="" className="font-bold text-foreground">
            {item.value}
          </span>
          <span className="text-muted-foreground">{item.name}</span>
        </span>
      ))}
    </p>
  );
}
