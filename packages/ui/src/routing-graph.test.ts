import { describe, expect, it } from 'vitest';
import { layoutRoutingGraph, ROUTING_GRAPH_SIZES } from './routing-graph';

const spec = {
  inputs: ['docs', 'scans', 'questions'] as const,
  jobs: ['sort', 'read', 'extract', 'answer'] as const,
  outputs: ['filed', 'findings', 'answers'] as const,
  flows: {
    sort: { from: ['docs'], to: 'filed' },
    read: { from: ['scans'], to: 'filed' },
    extract: { from: ['docs', 'scans'], to: 'findings' },
    answer: { from: ['questions'], to: 'answers' },
  },
} as const;

describe('routing graph layout (T-214k)', () => {
  it('places inputs, jobs and outputs in three columns, side boxes never overlapping', () => {
    const layout = layoutRoutingGraph(spec);
    expect(layout.jobs.map((box) => box.id)).toEqual(['sort', 'read', 'extract', 'answer']);
    expect(new Set(layout.inputs.map((box) => box.x))).toEqual(new Set([0]));
    expect(layout.outputs.every((box) => box.x + box.w === layout.width)).toBe(true);
    for (const column of [layout.inputs, layout.outputs]) {
      const sorted = [...column].sort((a, b) => a.y - b.y);
      for (let index = 1; index < sorted.length; index += 1) expect(sorted[index]!.y).toBeGreaterThanOrEqual(sorted[index - 1]!.y + ROUTING_GRAPH_SIZES.side.h);
      for (const box of column) expect(box.y + box.h).toBeLessThanOrEqual(layout.height + 1);
    }
  });

  it('draws one edge per input a job reads and one to what it hands on', () => {
    const layout = layoutRoutingGraph(spec);
    expect(layout.edges.map((edge) => edge.id).sort()).toEqual(['answer-answers', 'docs-extract', 'docs-sort', 'extract-findings', 'questions-answer', 'read-filed', 'scans-extract', 'scans-read', 'sort-filed'].sort());
    for (const edge of layout.edges) expect(edge.path).toMatch(/^M[\d.]+,[\d.]+ C/);
  });

  it('refuses a flow from an input or to an output that is not drawn', () => {
    expect(() => layoutRoutingGraph({ ...spec, inputs: ['docs', 'questions'] as const } as never)).toThrow(/scans/);
    expect(() => layoutRoutingGraph({ ...spec, outputs: ['filed', 'answers'] as const } as never)).toThrow(/findings/);
  });
});
