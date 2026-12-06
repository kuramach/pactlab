import type { PublicAiRouting } from '@pactlab/contracts';
import { layoutRoutingGraph } from '@pactlab/ui/routing-graph';
import { AI_ROUTING, JOB_FLOWS, ROUTING_INPUTS, ROUTING_OUTPUTS, routedJobs } from '../lib/ai-routing';
import { site } from '../lib/i18n/catalog';
import type { Locale } from '../lib/i18n/locales';

/**
 * The site's diagrams (T-214h, docs/ui-patterns.md): inline SVG in the brand colours. Every label comes from the
 * reader's catalog, never baked into the drawing, and each diagram carries its text alternative as a list a screen
 * reader reads in order (the drawing itself is hidden from it). On a phone the row turns into a column.
 */

const NAVY = 'var(--color-navy)';
const INDIGO = 'var(--color-indigo)';
const INK = 'var(--color-indigo-ink)';
const MIST = 'var(--color-mist)';
/** Text and surfaces that change with the theme (dark mode, T-213h2). */
const FOREGROUND = 'var(--color-foreground)';
const CARD = 'var(--color-card)';
/** A deep indigo fill that stays deep in both themes, so white text on it keeps its contrast. */
const DEEP = 'var(--color-indigo-deep)';

interface Node {
  readonly label: string;
  readonly note?: string;
}

/** Wrap a label into lines of at most `width` characters (CJK text breaks anywhere). */
function lines(text: string, width: number): string[] {
  if (/[぀-ヿ一-鿿]/.test(text)) {
    const out: string[] = [];
    for (let index = 0; index < text.length; index += Math.ceil(width / 1.8)) out.push(text.slice(index, index + Math.ceil(width / 1.8)));
    return out;
  }
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out[out.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= width) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

function Label({ x, y, text, width, size, weight, fill }: { x: number; y: number; text: string; width: number; size: number; weight: number; fill: string }) {
  const rows = lines(text, width);
  const top = y - ((rows.length - 1) * size * 1.2) / 2;
  return (
    <text x={x} textAnchor="middle" fontSize={size} fontWeight={weight} fill={fill} fontFamily="inherit">
      {rows.map((row, index) => (
        <tspan key={row} x={x} y={top + index * size * 1.2} dominantBaseline="middle">
          {row}
        </tspan>
      ))}
    </text>
  );
}

/** A row of numbered steps joined by arrows: wide as one row, on a phone as a column. */
function Sequence({ nodes, tone, numbered }: { nodes: readonly Node[]; tone: 'light' | 'dark'; numbered: boolean }) {
  const dark = tone === 'dark';
  const box = { w: 170, h: 92, gap: 46 };
  const width = nodes.length * box.w + (nodes.length - 1) * box.gap;
  const fill = dark ? 'rgba(255,255,255,0.06)' : CARD;
  const stroke = dark ? INDIGO : INK;
  const text = dark ? '#ffffff' : FOREGROUND;
  const note = dark ? 'rgba(255,255,255,0.72)' : 'var(--color-slate-text)';
  const draw = (horizontal: boolean) => {
    const vw = horizontal ? width : 260;
    const vh = horizontal ? box.h + 8 : nodes.length * box.h + (nodes.length - 1) * 30 + 8;
    return (
      <svg viewBox={`0 0 ${vw} ${vh}`} className={horizontal ? 'hidden h-auto w-full md:block' : 'mx-auto block h-auto w-full max-w-xs md:hidden'} aria-hidden="true" focusable="false">
        {nodes.map((node, index) => {
          const x = horizontal ? index * (box.w + box.gap) : 4;
          const y = horizontal ? 4 : index * (box.h + 30) + 4;
          const w = horizontal ? box.w : vw - 8;
          return (
            <g key={node.label}>
              <rect x={x} y={y} width={w} height={box.h} rx={16} fill={fill} stroke={stroke} strokeWidth={1.5} />
              {numbered ? (
                <>
                  <circle cx={x + 22} cy={y + 22} r={12} fill={INDIGO} />
                  <text x={x + 22} y={y + 23} textAnchor="middle" dominantBaseline="middle" fontSize={13} fontWeight={800} fill={NAVY}>
                    {index + 1}
                  </text>
                </>
              ) : null}
              <Label x={x + w / 2} y={y + (node.note ? 38 : box.h / 2)} text={node.label} width={horizontal ? 16 : 24} size={17} weight={800} fill={text} />
              {node.note ? <Label x={x + w / 2} y={y + 68} text={node.note} width={horizontal ? 22 : 34} size={12} weight={500} fill={note} /> : null}
              {index < nodes.length - 1 ? (
                horizontal ? (
                  <g>
                    <line x1={x + box.w + 6} y1={y + box.h / 2} x2={x + box.w + box.gap - 12} y2={y + box.h / 2} stroke={stroke} strokeWidth={2} />
                    <path d={`M${x + box.w + box.gap - 14},${y + box.h / 2 - 6} L${x + box.w + box.gap - 4},${y + box.h / 2} L${x + box.w + box.gap - 14},${y + box.h / 2 + 6} z`} fill={stroke} />
                  </g>
                ) : (
                  <g>
                    <line x1={vw / 2} y1={y + box.h + 4} x2={vw / 2} y2={y + box.h + 20} stroke={stroke} strokeWidth={2} />
                    <path d={`M${vw / 2 - 6},${y + box.h + 18} L${vw / 2},${y + box.h + 28} L${vw / 2 + 6},${y + box.h + 18} z`} fill={stroke} />
                  </g>
                )
              ) : null}
            </g>
          );
        })}
      </svg>
    );
  };
  return (
    <>
      {draw(true)}
      {draw(false)}
    </>
  );
}

function Diagram({ title, caption, nodes, tone = 'light', numbered = true }: { title: string; caption?: string; nodes: readonly Node[]; tone?: 'light' | 'dark'; numbered?: boolean }) {
  return (
    <figure className="flex flex-col gap-4">
      <Sequence nodes={nodes} tone={tone} numbered={numbered} />
      {/* The text alternative: the same steps, in order, for a screen reader. */}
      <ol className="sr-only" aria-label={title}>
        {nodes.map((node) => (
          <li key={node.label}>
            {node.label}
            {node.note ? `: ${node.note}` : ''}
          </li>
        ))}
      </ol>
      {caption ? <figcaption className={`text-sm ${tone === 'dark' ? 'text-white/75' : 'text-slate-text'}`}>{caption}</figcaption> : null}
    </figure>
  );
}

/** The evidence chain: document → finding → price. */
export function EvidenceChainDiagram({ locale, tone = 'light' }: { locale: Locale; tone?: 'light' | 'dark' }) {
  const words = site(locale).ui.visuals.diagrams.chain;
  return <Diagram title={words.title} caption={words.caption} nodes={words.nodes} tone={tone} numbered={false} />;
}

/** The trust ladder: where a figure came from, levels 1 to 5, drawn as rising steps. */
export function TrustLadderDiagram({ locale }: { locale: Locale }) {
  const words = site(locale).ui.visuals.diagrams.ladder;
  const step = { w: 150, rise: 34, base: 70 };
  const width = words.levels.length * step.w;
  const height = step.base + (words.levels.length - 1) * step.rise + 70;
  return (
    <figure className="flex flex-col gap-4">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" aria-hidden="true" focusable="false">
        {words.levels.map((level, index) => {
          const h = step.base + index * step.rise;
          const x = index * step.w;
          const shade = index === words.levels.length - 1 ? DEEP : index >= 3 ? INDIGO : MIST;
          // White on the deep top step, navy on brand indigo (5.1:1), the page's ink on the pale steps.
          const ink = index === words.levels.length - 1 ? '#ffffff' : index >= 3 ? NAVY : FOREGROUND;
          return (
            <g key={level.label}>
              <rect x={x + 4} y={height - h} width={step.w - 8} height={h} rx={10} fill={shade} stroke={INK} strokeWidth={index >= 3 ? 0 : 1.2} />
              <text x={x + step.w / 2} y={height - h + 24} textAnchor="middle" fontSize={14} fontWeight={800} fill={ink}>
                {index + 1}
              </text>
              <Label x={x + step.w / 2} y={height - h + 54} text={level.label} width={14} size={14} weight={700} fill={ink} />
            </g>
          );
        })}
      </svg>
      <ol className="sr-only" aria-label={words.title}>
        {words.levels.map((level, index) => (
          <li key={level.label}>
            {index + 1}. {level.label}: {level.note}
          </li>
        ))}
      </ol>
      <figcaption className="grid gap-2 text-sm text-slate-text sm:grid-cols-5">
        {words.levels.map((level, index) => (
          <span key={level.label}>
            <span className="font-bold text-foreground">{index + 1}.</span> {level.note}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/**
 * How AI work is routed (T-214k): what comes in, the kinds of work the routing registry has, and what each hands on,
 * drawn from the shared graph layout (`@pactlab/ui/routing-graph`). On a phone, and for a screen reader, the same flow is a
 * list: each kind of work, what it reads, what it hands on and whether a fallback stands behind it.
 */
export function RoutingDiagram({ locale, routing = AI_ROUTING }: { locale: Locale; routing?: PublicAiRouting }) {
  const words = site(locale).ui.aiPage;
  const jobs = routedJobs(routing);
  const layout = layoutRoutingGraph({ inputs: ROUTING_INPUTS, jobs, outputs: ROUTING_OUTPUTS, flows: JOB_FLOWS });
  const fallback = new Set(routing.jobs.filter((job) => job.fallback).map((job) => job.id));
  const side = (box: { x: number; y: number; w: number; h: number }, label: string, key: string) => (
    <g key={key}>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={14} fill={MIST} stroke={INK} strokeWidth={1.2} />
      <Label x={box.x + box.w / 2} y={box.y + box.h / 2} text={label} width={22} size={14} weight={700} fill={NAVY} />
    </g>
  );
  return (
    <figure className="flex flex-col gap-4">
      <svg viewBox={`-4 -4 ${layout.width + 8} ${layout.height + 8}`} className="hidden h-auto w-full md:block" aria-hidden="true" focusable="false">
        {layout.edges.map((edge) => (
          <path key={edge.id} d={edge.path} fill="none" stroke={INDIGO} strokeWidth={1.6} strokeOpacity={0.55} />
        ))}
        {layout.inputs.map((box) => side(box, words.inputs[box.id], box.id))}
        {layout.outputs.map((box) => side(box, words.outputs[box.id], box.id))}
        {layout.jobs.map((box) => (
          <g key={box.id}>
            <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={14} fill={CARD} stroke={INK} strokeWidth={1.5} />
            <Label x={box.x + box.w / 2} y={box.y + 20} text={words.jobs[box.id].title} width={34} size={15} weight={800} fill={FOREGROUND} />
            <Label x={box.x + box.w / 2} y={box.y + 56} text={words.jobs[box.id].body} width={40} size={11.5} weight={500} fill="var(--color-slate-text)" />
            {fallback.has(box.id) ? (
              <text x={box.x + box.w / 2} y={box.y + box.h - 10} textAnchor="middle" fontSize={11} fontWeight={700} fill={INK}>
                {`↳ ${words.fallback}`}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      {/* The text alternative, shown as the diagram itself on a phone. */}
      <ul className="flex flex-col gap-3 md:sr-only" aria-label={words.diagramTitle}>
        {jobs.map((id) => (
          <li key={id} className="rounded-2xl border border-indigo-ink/40 bg-card p-4">
            <span className="block font-extrabold">{words.jobs[id].title}</span>
            <span className="block text-sm text-slate-text">{words.jobs[id].body}</span>
            <span className="mt-1 block text-sm">
              {JOB_FLOWS[id].from.map((input) => words.inputs[input]).join(', ')} → {words.outputs[JOB_FLOWS[id].to]}
            </span>
            {fallback.has(id) ? <span className="mt-1 block text-sm font-bold text-indigo-ink">{`↳ ${words.fallback}`}</span> : null}
          </li>
        ))}
      </ul>
      <figcaption className="text-sm text-slate-text">{words.diagramCaption}</figcaption>
    </figure>
  );
}
