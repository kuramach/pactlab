/**
 * The AI routing diagram's graph (T-214k): what comes in on the left, the jobs in the middle, what people receive on the
 * right. Pure layout, no React and no words, so the site's public diagram and the app's routing view can draw the same
 * graph their own way (the app's `routing-graph.ts` predates it; moving it onto this layout is a follow-up).
 */

export interface RoutingGraphSpec<I extends string, J extends string, O extends string> {
  readonly inputs: readonly I[];
  /** The jobs, top to bottom, in the registry's order. */
  readonly jobs: readonly J[];
  readonly outputs: readonly O[];
  /** For each job, what it reads and what it hands on. */
  readonly flows: Readonly<Record<J, { readonly from: readonly I[]; readonly to: O }>>;
}

export interface PlacedBox<T extends string> {
  readonly id: T;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PlacedEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** An SVG path from the right edge of one box to the left edge of the next. */
  readonly path: string;
}

export interface RoutingGraphLayout<I extends string, J extends string, O extends string> {
  readonly width: number;
  readonly height: number;
  readonly inputs: readonly PlacedBox<I>[];
  readonly jobs: readonly PlacedBox<J>[];
  readonly outputs: readonly PlacedBox<O>[];
  readonly edges: readonly PlacedEdge[];
}

/** Sizes in viewBox units: a side box, a job box, the gap between columns and between rows. */
export const ROUTING_GRAPH_SIZES = { side: { w: 200, h: 64 }, job: { w: 280, h: 100 }, columnGap: 90, rowGap: 14 } as const;

/** Centre each side box on the jobs it touches, then push apart any that would overlap, keeping their order. */
function placeSide<T extends string>(ids: readonly T[], centreOf: (id: T) => number, x: number, height: number): PlacedBox<T>[] {
  const { side, rowGap } = ROUTING_GRAPH_SIZES;
  const wanted = ids.map((id) => ({ id, y: centreOf(id) - side.h / 2 })).sort((a, b) => a.y - b.y);
  let floor = 0;
  const placed = wanted.map((box) => {
    const y = Math.max(box.y, floor);
    floor = y + side.h + rowGap;
    return { id: box.id, x, y, w: side.w, h: side.h };
  });
  // Pull the column back up when it runs past the jobs' height.
  const overflow = Math.max(0, floor - rowGap - height);
  return placed.map((box) => ({ ...box, y: Math.max(0, box.y - overflow) }));
}

const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const mid = (x1 + x2) / 2;
  return `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`;
};

export function layoutRoutingGraph<I extends string, J extends string, O extends string>(spec: RoutingGraphSpec<I, J, O>): RoutingGraphLayout<I, J, O> {
  const { side, job, columnGap, rowGap } = ROUTING_GRAPH_SIZES;
  const jobX = side.w + columnGap;
  const outX = jobX + job.w + columnGap;
  const jobs = spec.jobs.map((id, index) => ({ id, x: jobX, y: index * (job.h + rowGap), w: job.w, h: job.h }));
  const height = Math.max(0, jobs.length * (job.h + rowGap) - rowGap);
  const centre = new Map(jobs.map((box) => [box.id as string, box.y + box.h / 2]));
  const average = (values: readonly number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : height / 2);
  const touching = (predicate: (flow: { from: readonly I[]; to: O }) => boolean) => spec.jobs.filter((id) => predicate(spec.flows[id])).map((id) => centre.get(id) as number);
  const inputs = placeSide(spec.inputs, (id) => average(touching((flow) => flow.from.includes(id))), 0, height);
  const outputs = placeSide(spec.outputs, (id) => average(touching((flow) => flow.to === id)), outX, height);
  const middle = (box: PlacedBox<string>) => box.y + box.h / 2;
  const edges: PlacedEdge[] = spec.jobs.flatMap((id) => {
    const target = jobs.find((box) => box.id === id) as PlacedBox<J>;
    const flow = spec.flows[id];
    const into = flow.from.map((from) => {
      const source = inputs.find((box) => box.id === from);
      if (!source) throw new Error(`routing graph: ${id} reads ${from}, which is not an input`);
      return { id: `${from}-${id}`, from, to: id, path: curve(source.x + source.w, middle(source), target.x, middle(target)) };
    });
    const out = outputs.find((box) => box.id === flow.to);
    if (!out) throw new Error(`routing graph: ${id} hands on ${flow.to}, which is not an output`);
    return [...into, { id: `${id}-${flow.to}`, from: id, to: flow.to, path: curve(target.x + target.w, middle(target), out.x, middle(out)) }];
  });
  return { width: outX + side.w, height, inputs, jobs, outputs, edges };
}
