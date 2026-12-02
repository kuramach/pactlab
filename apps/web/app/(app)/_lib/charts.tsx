'use client';

import type { ECharts } from 'echarts';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { labelRows } from './label-rows';
import { formatAmount, formatNumber } from '@pactlab/domain';
import { ChartSummary, chartEarnsSpace } from '@pactlab/ui';

/**
 * Brand charts on ECharts (the project's settled visual library), rendered
 * as SVG in the browser. Amounts reach the browser as decimal strings and are
 * converted to numbers here for drawing only — never for calculation.
 */

export const CHART_COLORS = {
  navy: '#081127',
  indigo: '#6978ff',
  indigoInk: '#4a58e8',
  teal: '#14b8a6',
  amber: '#f59e0b',
  rose: '#f43f5e',
  slate: '#94a3b8',
  mist: '#eef1ff',
} as const;
const SERIES = [CHART_COLORS.indigo, CHART_COLORS.teal, CHART_COLORS.amber, CHART_COLORS.navy, CHART_COLORS.rose, CHART_COLORS.slate];

export type ValueFormat = 'money' | 'percent' | 'count';

function formatter(format: ValueFormat, currency: string) {
  // Axis labels only: ECharts plots numbers; the figures themselves stay decimal strings everywhere else.
  return (value: number) =>
    format === 'money'
      ? formatAmount(String(value), currency, { compact: true })
      : format === 'percent'
        ? `${(value * 100).toFixed(1)}%`
        : formatNumber(value, { compact: true, maximumFractionDigits: 1 });
}

const toNumber = (value: string | number | null) => (value === null ? null : typeof value === 'number' ? value : Number(value));

type Option = Record<string, unknown>;

/**
 * Dark mode (T-213h): whether the page is drawn dark, by the person's choice (`data-theme` on <html>) or, with none,
 * by the device. Charts redraw when it changes.
 */
function readDark(): boolean {
  const chosen = document.documentElement.dataset['theme'];
  if (chosen === 'dark') return true;
  if (chosen === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function subscribeDark(onChange: () => void): () => void {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', onChange);
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => {
    media.removeEventListener('change', onChange);
    observer.disconnect();
  };
}

function useDark(): boolean {
  return useSyncExternalStore(subscribeDark, readDark, () => false);
}

/**
 * The charts' light colours and their dark counterparts (the tokens of styles.css): ink, hairlines, white borders and
 * pale fills. Series colours (indigo, teal, amber, rose, slate) read on both and stay.
 */
const DARK_COLORS: Record<string, string> = {
  '#081127': '#c7cce0',
  '#4b5568': '#a5adc7',
  '#e3e8f2': '#1f2a4d',
  '#eef1f6': '#16204a',
  '#eef1ff': '#1f2a4d',
  '#fff': '#0e1733',
  '#ffffff': '#0e1733',
  '#2b3245': '#d7dbea',
  '#c3c9da': '#3a4566',
  '#b8c0d6': '#56618a',
  '#92400e': '#fcd34d',
  '#fde2e4': '#4c1d24',
  '#cbd5e1': '#3a4566',
};

/** The option with every light colour swapped for its dark one, including a colour with an alpha suffix. */
export function darkOption<T>(value: T): T {
  if (typeof value === 'string') {
    const lower = value.toLowerCase();
    const exact = DARK_COLORS[lower];
    if (exact) return exact as T;
    const base = DARK_COLORS[lower.slice(0, 7)];
    if (base && /^#[0-9a-f]{8}$/.test(lower)) return `${base}${lower.slice(7)}` as T;
    return value;
  }
  if (Array.isArray(value)) return value.map((entry) => darkOption(entry)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, darkOption(entry)])) as T;
  }
  return value;
}

/** Defaults for a chart drawn dark: the tooltip, legend and titles on the dark card. */
const DARK_BASE = {
  backgroundColor: 'transparent',
  tooltip: { backgroundColor: '#121c3d', borderColor: '#1f2a4d', textStyle: { color: '#f2f4fb' } },
  legend: { textStyle: { color: '#a5adc7' } },
};

function useChart(build: () => Option, deps: readonly unknown[], bind?: (chart: ECharts) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const dark = useDark();
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let disposed = false;
    let dispose = () => {};
    void import('echarts').then((echarts) => {
      if (disposed) return;
      const chart = echarts.init(element, undefined, { renderer: 'svg' });
      const option: Option = {
        color: SERIES,
        textStyle: { fontFamily: 'var(--font-manrope), ui-sans-serif, system-ui', color: '#4b5568' },
        animationDuration: 600,
        ...build(),
      };
      chart.setOption(dark ? { ...darkOption(option), backgroundColor: DARK_BASE.backgroundColor } : option);
      if (dark) chart.setOption({ ...(option['tooltip'] ? { tooltip: DARK_BASE.tooltip } : {}), ...(option['legend'] ? { legend: DARK_BASE.legend } : {}) });
      bind?.(chart);
      const observer = new ResizeObserver(() => chart.resize());
      observer.observe(element);
      dispose = () => {
        observer.disconnect();
        chart.dispose();
      };
    });
    return () => {
      disposed = true;
      dispose();
    };
  }, [...deps, dark]);
  return ref;
}

/** A chart's figures as text, when there are too few to draw (fewer than three values). */
function summaryValue(value: string | number | null, format: ValueFormat, currency: string): string {
  if (value === null) return '–';
  const text = String(value);
  return format === 'money'
    ? formatAmount(text, currency)
    : format === 'percent'
      ? `${(Number(text) * 100).toFixed(1)}%`
      : formatNumber(Number(text), { maximumFractionDigits: 1 });
}

function categorySummary(
  categories: readonly string[],
  series: readonly { name: string; values: readonly (string | number | null)[] }[],
  format: ValueFormat,
  currency: string,
): { name: string; value: string }[] {
  return categories.flatMap((category, index) =>
    series.map((entry) => ({
      name: series.length > 1 ? [category, entry.name].join(' · ') : category,
      value: summaryValue(entry.values[index] ?? null, format, currency),
    })),
  );
}

function Frame({ label, height, chartRef }: { label: string; height: number; chartRef: React.RefObject<HTMLDivElement | null> }) {
  return <div ref={chartRef} role="img" aria-label={label} style={{ height }} className="w-full" />;
}

/**
 * Drill-down (T-129): clicking anywhere over a category (a bar, or a month on a line) opens its
 * link. The same links are listed under the chart, so a keyboard or screen reader reaches them too.
 */
function drillTo(links: readonly (string | null)[] | undefined, horizontal = false) {
  if (!links || !links.some(Boolean)) return undefined;
  return (chart: ECharts) => {
    const surface = chart.getZr();
    const at = (event: { offsetX: number; offsetY: number }) => {
      const point = [event.offsetX, event.offsetY];
      if (!chart.containPixel('grid', point)) return null;
      const [x, y] = chart.convertFromPixel({ seriesIndex: 0 }, point) as [number, number];
      const index = Math.round(horizontal ? y : x);
      return links[index] ?? null;
    };
    surface.on('click', (event) => {
      const href = at(event);
      if (href) window.location.assign(href);
    });
    surface.on('mousemove', (event) => surface.setCursorStyle(at(event) ? 'pointer' : 'default'));
  };
}

function DrillLinks({ label, categories, links }: { label: string; categories: readonly string[]; links?: readonly (string | null)[] }) {
  if (!links || !links.some(Boolean)) return null;
  return (
    <nav aria-label={`${label}: open one`} className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {categories.map((category, index) => {
        const href = links[index];
        return href ? (
          <a key={`${category}-${index}`} href={href} className="font-semibold text-indigo-ink hover:underline">
            {category}
          </a>
        ) : null;
      })}
    </nav>
  );
}

const axisCommon = {
  axisLine: { lineStyle: { color: '#e3e8f2' } },
  axisTick: { show: false },
  axisLabel: { color: '#4b5568', fontSize: 11 },
  splitLine: { lineStyle: { color: '#eef1f6' } },
};

/** Grouped vertical bars, one group per category. */
export function BarChart({
  label,
  categories,
  series,
  format = 'money',
  currency = 'USD',
  height = 280,
  horizontal = false,
  links,
}: {
  label: string;
  categories: readonly string[];
  /** `colors` overrides the colour of individual bars in a series. */
  series: readonly { name: string; values: readonly (string | number | null)[]; color?: string; colors?: readonly (string | undefined)[] }[];
  format?: ValueFormat;
  currency?: string;
  height?: number;
  horizontal?: boolean;
  /** One per category: where clicking it goes (null: not drillable). */
  links?: readonly (string | null)[];
}) {
  const ref = useChart(() => {
    const fmt = formatter(format, currency);
    const category = { type: 'category', data: categories, ...axisCommon };
    const value = { type: 'value', ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: fmt } };
    return {
      grid: { left: 8, right: 16, top: series.length > 1 ? 36 : 16, bottom: 8, containLabel: true },
      legend: series.length > 1 ? { top: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 12 } : undefined,
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => fmt(v) },
      xAxis: horizontal ? value : category,
      yAxis: horizontal ? category : value,
      series: series.map((entry) => ({
        type: 'bar',
        name: entry.name,
        data: entry.values.map((value, index) => {
          const color = entry.colors?.[index];
          return color ? { value: toNumber(value), itemStyle: { color } } : toNumber(value);
        }),
        barMaxWidth: 36,
        itemStyle: { borderRadius: horizontal ? [0, 6, 6, 0] : [6, 6, 0, 0], ...(entry.color ? { color: entry.color } : {}) },
      })),
    };
  }, [JSON.stringify({ categories, series, format, currency, horizontal, links })], drillTo(links, horizontal));
  // A bar of nothing is not a value: four statuses with one non-zero read better as a line.
  const drawnBars = categories.filter((_, index) =>
    series.some((entry) => {
      const value = toNumber(entry.values[index] ?? null);
      return value !== null && value !== 0;
    }),
  );
  if (!chartEarnsSpace(drawnBars.length)) {
    return (
      <>
        <ChartSummary label={label} items={categorySummary(categories, series, format, currency)} />
        <DrillLinks label={label} categories={categories} links={links} />
      </>
    );
  }
  return (
    <>
      <Frame label={label} height={height} chartRef={ref} />
      <DrillLinks label={label} categories={categories} links={links} />
    </>
  );
}

/** Donut with the total in the middle. */
/** Text for chart tooltips, which ECharts renders as HTML. */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

/**
 * Donut with the total in the middle. A slice may list the items it stands
 * for; hovering the slice or its legend entry shows them.
 */
export function DonutChart({
  label,
  slices,
  centerLabel,
  height = 240,
}: {
  label: string;
  slices: readonly { name: string; value: number; color?: string; items?: readonly string[] }[];
  centerLabel?: string;
  height?: number;
}) {
  const ref = useChart(() => {
    const describe = (name: string) => {
      const slice = slices.find((entry) => entry.name === name);
      if (!slice) return escapeHtml(name);
      const heading = `<b>${escapeHtml(slice.name)}</b> · ${slice.value}`;
      if (!slice.items) return heading;
      const list = slice.items.length
        ? slice.items.map((item) => `<div style="margin-top:2px">• ${escapeHtml(item)}</div>`).join('')
        : '<div style="margin-top:2px;opacity:.7">None</div>';
      return `${heading}${list}`;
    };
    return {
      tooltip: { trigger: 'item', confine: true, formatter: (params: { name: string }) => describe(params.name) },
      legend: {
        bottom: 0,
        icon: 'circle',
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { fontSize: 11 },
        tooltip: { show: true, formatter: (params: { name: string }) => describe(params.name) },
      },
      title: centerLabel
        ? { text: centerLabel, left: 'center', top: '36%', textStyle: { fontSize: 20, fontWeight: 800, color: CHART_COLORS.navy } }
        : undefined,
      series: [
        {
          type: 'pie',
          radius: ['55%', '78%'],
          center: ['50%', '42%'],
          avoidLabelOverlap: true,
          label: { show: false },
          itemStyle: { borderColor: '#fff', borderWidth: 3, borderRadius: 6 },
          data: slices.map((slice) => ({ name: slice.name, value: slice.value, ...(slice.color ? { itemStyle: { color: slice.color } } : {}) })),
        },
      ],
    };
  }, [JSON.stringify({ slices, centerLabel })]);
  const drawn = slices.filter((slice) => slice.value > 0);
  if (!chartEarnsSpace(drawn.length)) {
    return <ChartSummary label={label} items={(drawn.length > 0 ? drawn : slices).map((slice) => ({ name: slice.name, value: formatNumber(slice.value) }))} />;
  }
  return <Frame label={label} height={height} chartRef={ref} />;
}

/** Area line over time. */
export function LineChart({
  label,
  categories,
  series,
  format = 'money',
  currency = 'USD',
  height = 280,
  links,
}: {
  label: string;
  categories: readonly string[];
  series: readonly { name: string; values: readonly (string | number | null)[]; color?: string }[];
  format?: ValueFormat;
  currency?: string;
  height?: number;
  /** One per category: where clicking it goes (null: not drillable). */
  links?: readonly (string | null)[];
}) {
  const ref = useChart(() => {
    const fmt = formatter(format, currency);
    return {
      grid: { left: 8, right: 16, top: series.length > 1 ? 36 : 16, bottom: 8, containLabel: true },
      legend: series.length > 1 ? { top: 0 } : undefined,
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => fmt(v) },
      xAxis: { type: 'category', data: categories, boundaryGap: false, ...axisCommon },
      yAxis: { type: 'value', ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: fmt } },
      series: series.map((entry, index) => {
        const color = entry.color ?? SERIES[index % SERIES.length];
        return {
          type: 'line',
          name: entry.name,
          data: entry.values.map(toNumber),
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 3, color },
          itemStyle: { color },
          areaStyle: index === 0 ? { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: `${color}55` }, { offset: 1, color: `${color}05` }] } } : undefined,
        };
      }),
    };
  }, [JSON.stringify({ categories, series, format, currency, links })], drillTo(links));
  if (!chartEarnsSpace(categories.length)) {
    return (
      <>
        <ChartSummary label={label} items={categorySummary(categories, series, format, currency)} />
        <DrillLinks label={label} categories={categories} links={links} />
      </>
    );
  }
  return (
    <>
      <Frame label={label} height={height} chartRef={ref} />
      <DrillLinks label={label} categories={categories} links={links} />
    </>
  );
}

/**
 * Waterfall: a starting total, signed steps and subtotals — the
 * purchase-price bridge. An optional reference line marks the asking price.
 */
export function WaterfallChart({
  label,
  steps,
  currency = 'USD',
  reference,
  height = 300,
}: {
  label: string;
  steps: readonly { name: string; amount: string; kind: 'total' | 'step' }[];
  currency?: string;
  reference?: { name: string; amount: string } | null;
  height?: number;
}) {
  const ref = useChart(() => {
    const fmt = formatter('money', currency);
    const base: number[] = [];
    const rise: (number | string)[] = [];
    const fall: (number | string)[] = [];
    const total: (number | string)[] = [];
    let running = 0;
    for (const step of steps) {
      const value = Number(step.amount);
      if (step.kind === 'total') {
        running = value;
        base.push(0);
        total.push(value);
        rise.push('-');
        fall.push('-');
      } else {
        const next = running + value;
        base.push(Math.min(running, next));
        rise.push(value >= 0 ? value : '-');
        fall.push(value < 0 ? -value : '-');
        total.push('-');
        running = next;
      }
    }
    return {
      grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: { name: string; dataIndex: number }[]) => {
          const step = steps[params[0]?.dataIndex ?? 0];
          return step ? `${step.name}<br/><b>${fmt(Number(step.amount))}</b>` : '';
        },
      },
      xAxis: { type: 'category', data: steps.map((step) => step.name), ...axisCommon, axisLabel: { ...axisCommon.axisLabel, interval: 0, rotate: steps.length > 6 ? 25 : 0 } },
      yAxis: { type: 'value', ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: fmt } },
      series: [
        { type: 'bar', stack: 'w', data: base, itemStyle: { color: 'transparent' }, emphasis: { disabled: true }, silent: true },
        { type: 'bar', stack: 'w', name: 'Total', data: total, barMaxWidth: 44, itemStyle: { color: CHART_COLORS.navy, borderRadius: [6, 6, 0, 0] } },
        { type: 'bar', stack: 'w', name: 'Adds', data: rise, barMaxWidth: 44, itemStyle: { color: CHART_COLORS.teal, borderRadius: [6, 6, 0, 0] } },
        {
          type: 'bar',
          stack: 'w',
          name: 'Reduces',
          data: fall,
          barMaxWidth: 44,
          itemStyle: { color: CHART_COLORS.rose, borderRadius: [6, 6, 0, 0] },
          markLine: reference
            ? {
                symbol: 'none',
                lineStyle: { color: CHART_COLORS.amber, width: 2, type: 'dashed' },
                label: { formatter: `${reference.name} ${fmt(Number(reference.amount))}`, color: '#92400e', fontWeight: 700 },
                data: [{ yAxis: Number(reference.amount) }],
              }
            : undefined,
        },
      ],
    };
  }, [JSON.stringify({ steps, currency, reference })]);
  return <Frame label={label} height={height} chartRef={ref} />;
}

/** Heatmap grid, e.g. revenue retention by cohort and month. */
export function HeatmapChart({
  label,
  rows,
  columns,
  cells,
  format = 'percent',
  height = 320,
}: {
  label: string;
  rows: readonly string[];
  columns: readonly string[];
  /** `cells[row][column]`, decimal strings or null. */
  cells: readonly (readonly (string | null)[])[];
  format?: ValueFormat;
  height?: number;
}) {
  const ref = useChart(() => {
    const fmt = formatter(format, 'USD');
    const data: [number, number, number][] = [];
    cells.forEach((row, r) => row.forEach((value, c) => value !== null && data.push([c, r, Number(value)])));
    const values = data.map((entry) => entry[2]);
    return {
      grid: { left: 8, right: 16, top: 8, bottom: 48, containLabel: true },
      tooltip: { formatter: (p: { value: [number, number, number] }) => `${rows[p.value[1]]} · ${columns[p.value[0]]}<br/><b>${fmt(p.value[2])}</b>` },
      xAxis: { type: 'category', data: columns, ...axisCommon, splitArea: { show: false } },
      yAxis: { type: 'category', data: rows, ...axisCommon, inverse: true },
      visualMap: {
        min: Math.min(...values, 0),
        max: Math.max(...values, 1),
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        itemHeight: 120,
        inRange: { color: ['#fde2e4', '#eef1ff', '#6978ff', '#081127'] },
        formatter: (value: number) => fmt(value),
      },
      series: [{ type: 'heatmap', data, label: { show: columns.length <= 8, formatter: (p: { value: [number, number, number] }) => fmt(p.value[2]), fontSize: 10 } }],
    };
  }, [JSON.stringify({ rows, columns, cells, format })]);
  return <Frame label={label} height={height} chartRef={ref} />;
}

/** Where each comparable came from, with one colour per origin across every chart. */
export const ORIGIN_COLORS: Readonly<Record<string, string>> = {
  OWN_DEAL: CHART_COLORS.indigo,
  ENTERED: CHART_COLORS.teal,
  PROVIDER: CHART_COLORS.navy,
  SYNTHETIC: CHART_COLORS.amber,
};

interface ComparablePoint {
  readonly name: string;
  readonly multiple: string;
  readonly origin: string;
  readonly originLabel: string;
}

/**
 * Comparable EV ÷ ARR multiples on one axis: a dot per comparable (by
 * origin), the middle half shaded, the median marked, and the scenario's and
 * the asking price's multiples drawn as labelled lines.
 */
export function MultipleRangeChart({
  label,
  comparables,
  stats,
  marks,
  height = 220,
}: {
  label: string;
  comparables: readonly ComparablePoint[];
  stats: { readonly p25: string; readonly median: string; readonly p75: string } | null;
  marks: readonly { readonly name: string; readonly multiple: string; readonly color: string }[];
  height?: number;
}) {
  const ref = useChart(() => {
    const origins = [...new Set(comparables.map((point) => point.originLabel))];
    const values = [...comparables.map((point) => Number(point.multiple)), ...marks.map((mark) => Number(mark.multiple))];
    const max = Math.ceil(Math.max(1, ...values) + 0.5);
    const min = Math.max(0, Math.floor(Math.min(...values, max) - 0.5));
    // The price marks (Sextant, Ask) label above the plot, stacked when close; the median labels below it (batch 2).
    const rows = labelRows(marks.map((mark) => Number(mark.multiple)), (max - min) * 0.16);
    const rowCount = Math.max(1, ...rows.map((row) => row + 1));
    const lines = [
      ...(stats ? [{ name: 'Median', multiple: stats.median, color: CHART_COLORS.slate, dashed: true, position: 'start' as const, distance: 6 }] : []),
      ...marks.map((mark, index) => ({ ...mark, dashed: false, position: 'end' as const, distance: 6 + (rows[index] ?? 0) * 15 })),
    ];
    return {
      grid: { left: 8, right: 16, top: 20 + rowCount * 15, bottom: stats ? 46 : 28, containLabel: true },
      tooltip: {
        trigger: 'item',
        confine: true,
        formatter: (params: { data: { name?: string; value: [number, string] } }) =>
          `<b>${escapeHtml(params.data.name ?? '')}</b><br/>${params.data.value[0].toFixed(2)}× ARR`,
      },
      xAxis: { type: 'value', min, max, ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: (value: number) => `${value}×` } },
      yAxis: { type: 'category', data: origins, ...axisCommon, splitLine: { show: false } },
      series: [
        ...origins.map((originLabel, index) => {
          const points = comparables.filter((point) => point.originLabel === originLabel);
          return {
            name: originLabel,
            type: 'scatter',
            symbolSize: 12,
            itemStyle: { color: ORIGIN_COLORS[points[0]?.origin ?? ''] ?? CHART_COLORS.slate, opacity: 0.85, borderColor: '#fff', borderWidth: 1 },
            data: points.map((point) => ({ name: point.name, value: [Number(point.multiple), originLabel] })),
            ...(index === 0
              ? {
                  markArea: stats
                    ? { silent: true, itemStyle: { color: 'rgba(105,120,255,0.10)' }, data: [[{ xAxis: Number(stats.p25) }, { xAxis: Number(stats.p75) }]] }
                    : undefined,
                  markLine: {
                    silent: true,
                    symbol: 'none',
                    data: lines.map((line) => ({
                      xAxis: Number(line.multiple),
                      lineStyle: { color: line.color, width: 2, type: line.dashed ? 'dashed' : 'solid' },
                      label: { formatter: `${line.name} ${Number(line.multiple).toFixed(1)}×`, color: line.color, fontWeight: 700, fontSize: 11, position: line.position, distance: line.distance },
                    })),
                  },
                }
              : {}),
          };
        }),
      ],
    };
  }, [JSON.stringify({ comparables, stats, marks })]);
  return <Frame label={label} height={height} chartRef={ref} />;
}

/** Comparables by ARR growth (x) and EV ÷ ARR multiple (y); dot size by ARR, colour by origin. */
export function ComparablesScatterChart({
  label,
  points,
  height = 320,
}: {
  label: string;
  points: readonly (ComparablePoint & { readonly growth: string; readonly arr: string })[];
  height?: number;
}) {
  const ref = useChart(() => {
    const origins = [...new Set(points.map((point) => point.originLabel))];
    const size = (arr: string) => Math.max(8, Math.min(34, 4 * Math.log10(Math.max(Number(arr), 1)) - 14));
    return {
      grid: { left: 8, right: 16, top: 16, bottom: 44, containLabel: true },
      legend: { bottom: 0, icon: 'circle', itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11 } },
      tooltip: {
        trigger: 'item',
        confine: true,
        formatter: (params: { data: { name: string; value: [number, number] } }) =>
          `<b>${escapeHtml(params.data.name)}</b><br/>ARR growth ${(params.data.value[0] * 100).toFixed(0)}% · ${params.data.value[1].toFixed(2)}× ARR`,
      },
      xAxis: {
        type: 'value',
        name: 'ARR growth (year over year)',
        nameLocation: 'middle',
        nameGap: 26,
        ...axisCommon,
        axisLabel: { ...axisCommon.axisLabel, formatter: (value: number) => `${Math.round(value * 100)}%` },
      },
      yAxis: { type: 'value', name: 'EV ÷ ARR', ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: (value: number) => `${value}×` } },
      series: origins.map((originLabel) => {
        const group = points.filter((point) => point.originLabel === originLabel);
        return {
          name: originLabel,
          type: 'scatter',
          itemStyle: { color: ORIGIN_COLORS[group[0]?.origin ?? ''] ?? CHART_COLORS.slate, opacity: 0.8, borderColor: '#fff', borderWidth: 1 },
          data: group.map((point) => ({ name: point.name, value: [Number(point.growth), Number(point.multiple)], symbolSize: size(point.arr) })),
        };
      }),
    };
  }, [JSON.stringify(points)]);
  return <Frame label={label} height={height} chartRef={ref} />;
}

/** Opens an internal link from a clicked chart item; anything else is ignored. */
function openHref(params: { data?: unknown }) {
  const href = (params.data as { href?: unknown } | undefined)?.href;
  if (typeof href === 'string' && href.startsWith('/') && !href.startsWith('//')) window.location.assign(href);
}

const PEOPLE_GROUP_COLORS: Readonly<Record<string, string>> = {
  'Critical owner': CHART_COLORS.rose,
  Coordinator: CHART_COLORS.indigo,
  Builder: CHART_COLORS.teal,
  'Cross-area': CHART_COLORS.amber,
  'Recently quiet': CHART_COLORS.slate,
  'No tag': CHART_COLORS.navy,
};

export interface PeopleMapChartPoint {
  /** Stable key, used to pick out one person (search). */
  readonly key?: string;
  readonly name: string;
  readonly code: number;
  readonly coordination: number;
  readonly resolved: number;
  readonly group: string;
  readonly href: string;
}

/**
 * Code vs delivery: commits across, Jira coordination (issues created +
 * comments) up, bubble size by issues resolved, colour by main tag. Dashed
 * lines at the team medians split builders from coordinators. Describes
 * activity; it is not a ranking. Click a bubble to open the profile.
 */
export function PeopleMapChart({
  label,
  points,
  medians,
  height = 400,
  large = false,
  highlight = null,
}: {
  label: string;
  points: readonly PeopleMapChartPoint[];
  medians: { readonly code: number; readonly coordination: number };
  height?: number;
  /** Large teams (T-055): no labels, small points, zoom and pan. */
  large?: boolean;
  /** Key of one person to pick out (search). */
  highlight?: string | null;
}) {
  const ref = useChart(
    () => {
      const groups = [...new Set(points.map((point) => point.group))];
      const maxResolved = Math.max(1, ...points.map((point) => point.resolved));
      const size = (resolved: number) => (large ? 4 + 8 * Math.sqrt(resolved / maxResolved) : 12 + 30 * Math.sqrt(resolved / maxResolved));
      return {
        grid: { left: 8, right: 24, top: 24, bottom: 52, containLabel: true },
        ...(large ? { dataZoom: [{ type: 'inside', xAxisIndex: 0 }, { type: 'inside', yAxisIndex: 0 }] } : {}),
        legend: { bottom: 0, icon: 'circle', itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11 } },
        tooltip: {
          trigger: 'item',
          confine: true,
          formatter: (params: { data: { name: string; value: [number, number]; resolved: number; group: string } }) =>
            `<b>${escapeHtml(params.data.name)}</b><br/>${escapeHtml(params.data.group)}<br/>${params.data.value[0]} commits · ${params.data.value[1]} Jira issues created + comments · ${params.data.resolved} issues resolved<br/><i>Click to open the profile</i>`,
        },
        xAxis: { type: 'value', name: 'Code commits (12 months)', nameLocation: 'middle', nameGap: 28, minInterval: 1, ...axisCommon },
        yAxis: { type: 'value', name: 'Delivery coordination (Jira created + comments)', nameTextStyle: { align: 'left' }, minInterval: 1, ...axisCommon },
        series: groups.map((group, index) => ({
          name: group,
          type: 'scatter',
          cursor: 'pointer',
          itemStyle: { color: PEOPLE_GROUP_COLORS[group] ?? CHART_COLORS.slate, opacity: large ? 0.7 : 0.85, borderColor: '#fff', borderWidth: large ? 0 : 1.5 },
          label: { show: !large, position: 'right', formatter: '{b}', fontSize: 10, color: '#4b5568' },
          labelLayout: { hideOverlap: true },
          data: points
            .filter((point) => point.group === group)
            .map((point) => {
              const picked = point.key === highlight;
              return {
                name: point.name,
                value: [point.code, point.coordination],
                symbolSize: picked ? 22 : size(point.resolved),
                resolved: point.resolved,
                group: point.group,
                href: point.href,
                ...(picked ? { itemStyle: { borderColor: CHART_COLORS.rose, borderWidth: 3, opacity: 1 }, label: { show: true, fontWeight: 'bold' }, z: 10 } : {}),
              };
            }),
          ...(index === 0
            ? {
                markLine: {
                  silent: true,
                  symbol: 'none',
                  lineStyle: { type: 'dashed', color: '#b8c0d6' },
                  label: { formatter: 'team median', fontSize: 10, color: '#8a93a8' },
                  data: [{ xAxis: medians.code }, { yAxis: medians.coordination }],
                },
              }
            : {}),
        })),
      };
    },
    [JSON.stringify(points), medians.code, medians.coordination, large, highlight],
    (chart) => chart.on('click', openHref),
  );
  return <Frame label={label} height={height} chartRef={ref} />;
}

export interface OwnershipNetworkData {
  readonly people: readonly { id: string; name: string; href: string; critical: boolean; departed: boolean }[];
  /** `others`: people in the area not drawn (large teams); click the area to show them. */
  readonly areas: readonly { id: string; area: string; commits: number; busFactor: number; others?: number }[];
  readonly links: readonly { source: string; target: string; strength: 'SOLE' | 'OWNER' | 'ACTIVE' }[];
}

/**
 * Who works where: people (circles) linked to code areas (squares). Thick red
 * links are sole ownership (≥ 80% of an area's commits), indigo is ownership
 * (≥ 50%), thin grey is other activity; red squares are areas with a bus
 * factor of one. Drag to rearrange; click a person to open the profile.
 */
export function OwnershipNetworkChart({
  label,
  graph,
  height = 460,
  onAreaClick,
}: {
  label: string;
  graph: OwnershipNetworkData;
  height?: number;
  /** Large teams (T-055): clicking an area expands or collapses its people. */
  onAreaClick?: (area: string) => void;
}) {
  const ref = useChart(
    () => {
      const maxCommits = Math.max(1, ...graph.areas.map((area) => area.commits));
      const linkStyle = {
        SOLE: { width: 5, color: CHART_COLORS.rose, opacity: 0.85 },
        OWNER: { width: 3, color: CHART_COLORS.indigo, opacity: 0.8 },
        ACTIVE: { width: 1, color: '#c3c9da', opacity: 0.9 },
      } as const;
      return {
        tooltip: {
          trigger: 'item',
          confine: true,
          formatter: (params: { dataType: string; data: { name?: string; tip?: string } }) => escapeHtml(params.data.tip ?? params.data.name ?? ''),
        },
        legend: { bottom: 0, data: ['People', 'Code areas'], icon: 'circle', itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11 } },
        series: [
          {
            type: 'graph',
            layout: 'force',
            roam: true,
            draggable: true,
            cursor: 'pointer',
            force: { repulsion: 260, edgeLength: [60, 140], gravity: 0.08 },
            categories: [
              { name: 'People', itemStyle: { color: CHART_COLORS.navy } },
              { name: 'Code areas', itemStyle: { color: CHART_COLORS.indigo } },
            ],
            label: { show: true, fontSize: 10, color: '#2b3245' },
            labelLayout: { hideOverlap: true },
            emphasis: { focus: 'adjacency', lineStyle: { width: 6 } },
            data: [
              ...graph.people.map((person) => ({
                id: person.id,
                name: person.name,
                href: person.href,
                category: 0,
                symbol: 'circle',
                symbolSize: 22,
                itemStyle: { color: person.departed ? CHART_COLORS.slate : CHART_COLORS.navy, borderColor: person.critical ? CHART_COLORS.rose : '#fff', borderWidth: person.critical ? 3 : 1.5 },
                label: { position: 'right' },
                tip: `${person.name}${person.critical ? ' — sole owner of at least one area' : ''}${person.departed ? ' (departed)' : ''}. Click to open the profile.`,
              })),
              ...graph.areas.map((area) => ({
                id: area.id,
                name: area.others ? `${area.area} (+${area.others})` : area.area,
                area: area.area,
                category: 1,
                symbol: 'roundRect',
                symbolSize: 18 + 22 * Math.sqrt(area.commits / maxCommits),
                itemStyle: { color: area.busFactor <= 1 ? CHART_COLORS.rose : CHART_COLORS.indigo },
                label: { position: 'bottom', color: '#2b3245', fontWeight: 'bold' },
                tip: `${area.area}: ${area.commits} commits · bus factor ${area.busFactor}${area.others ? ` · ${area.others} more people — click to show them` : ''}`,
              })),
            ],
            links: graph.links.map((link) => ({ source: link.source, target: link.target, lineStyle: linkStyle[link.strength] })),
          },
        ],
      };
    },
    [JSON.stringify(graph)],
    (chart) =>
      chart.on('click', (params: unknown) => {
        const area = (params as { data?: { area?: string } }).data?.area;
        if (area && onAreaClick) onAreaClick(area);
        else openHref(params as Parameters<typeof openHref>[0]);
      }),
  );
  return <Frame label={label} height={height} chartRef={ref} />;
}
