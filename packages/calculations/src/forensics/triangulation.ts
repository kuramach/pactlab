import { D, parseDecimal } from '../metrics/decimal';
import { FORENSIC_THRESHOLDS } from './checks';
import { FORENSICS_VERSION, type ForensicResult } from './types';

/** One independent system's figure per period, with the evidence it rests on. */
export interface PeriodFigure {
  readonly period: string;
  readonly amount: string;
  readonly evidenceIds: readonly string[];
}

export interface TriangulationSide {
  readonly system: string;
  /** Connection or credential identity: two sides must differ to count as independent. */
  readonly sourceKey: string;
  readonly figures: readonly PeriodFigure[];
}

export interface TriangulationOutcome {
  readonly result: ForensicResult;
  /** True when every period compared agrees within tolerance and the sides are independent: level 5. */
  readonly agrees: boolean;
  readonly periods: readonly { readonly period: string; readonly left: string; readonly right: string; readonly delta: string; readonly within: boolean }[];
}

/** Calendar quarter of a YYYY-MM-DD date. */
export function quarterOf(date: string): string {
  return `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
}

/**
 * Two independent systems' figures by period: agreement in every period compared, within the stated
 * tolerance of the larger figure, raises them to level 5; a mismatch in any period is a −1 draft
 * citing both sides. The same provider, or the same credential, is never independent.
 */
export function triangulate(left: TriangulationSide, right: TriangulationSide, tolerance: string = FORENSIC_THRESHOLDS.TRIANGULATION_TOLERANCE): TriangulationOutcome {
  const tol = new D(tolerance);
  if (tol.lt(0) || tol.gt(1)) throw new Error('Tolerance must be between 0 and 1');
  const key = `triangulation:${left.system}:${right.system}`;
  const thresholds = { TRIANGULATION_TOLERANCE: tolerance };
  const independent = left.system !== right.system && left.sourceKey !== right.sourceKey;
  const rights = new Map(right.figures.map((f) => [f.period, f]));
  const periods = left.figures
    .flatMap((l) => {
      const r = rights.get(l.period);
      if (!r) return [];
      const a = parseDecimal(l.amount) ?? new D(0);
      const b = parseDecimal(r.amount) ?? new D(0);
      const larger = D.max(a.abs(), b.abs());
      const delta = a.minus(b).abs();
      const share = larger.isZero() ? new D(0) : delta.dividedBy(larger);
      return [{ period: l.period, left: a.toFixed(), right: b.toFixed(), delta: delta.toFixed(), share, within: share.lte(tol), evidenceIds: [...l.evidenceIds, ...r.evidenceIds] }];
    })
    .sort((x, y) => (x.period < y.period ? -1 : 1));
  const shape = (rows: typeof periods) => rows.map(({ period, left: l, right: r, delta, within }) => ({ period, left: l, right: r, delta, within }));
  const base = { check: 'TRIANGULATION' as const, version: FORENSICS_VERSION as typeof FORENSICS_VERSION, key, thresholds };
  if (!independent || periods.length === 0)
    return {
      agrees: false,
      periods: shape(periods),
      result: { ...base, outcome: 'NOT_AVAILABLE', direction: 0, period: null, title: `${left.system} and ${right.system} cannot be compared`, detail: !independent ? 'The two sides are not independent systems.' : 'They share no period.', figures: {}, evidenceIds: [] },
    };
  const misses = periods.filter((p) => !p.within);
  const worst = [...periods].sort((x, y) => y.share.comparedTo(x.share))[0] as (typeof periods)[number];
  const worstPct = worst.share.times(100).toDecimalPlaces(1, D.ROUND_HALF_EVEN).toFixed(1);
  if (misses.length === 0)
    return {
      agrees: true,
      periods: shape(periods),
      result: { ...base, outcome: 'PASS', direction: 0, period: null, title: `${left.system} verified against ${right.system}: matches within ${worstPct}%`, detail: `${periods.length} period${periods.length === 1 ? '' : 's'} compared; the largest difference is ${worstPct}% (${worst.period}).`, figures: { periods: String(periods.length), largestDifferenceShare: worst.share.toDecimalPlaces(4).toFixed() }, evidenceIds: periods.flatMap((p) => p.evidenceIds).slice(0, 25) },
    };
  return {
    agrees: false,
    periods: shape(periods),
    result: {
      ...base,
      outcome: 'FLAG',
      direction: -1,
      period: misses.map((m) => m.period).join(', '),
      title: `${left.system} doesn't match ${right.system}`,
      detail: `In ${misses.length} of ${periods.length} periods the two systems differ by more than ${new D(tolerance).times(100).toFixed()}% (largest ${worstPct}% in ${worst.period}: ${worst.left} against ${worst.right}). Ask the seller to reconcile them.`,
      figures: { periods: String(periods.length), mismatched: String(misses.length), largestDifferenceShare: worst.share.toDecimalPlaces(4).toFixed() },
      evidenceIds: misses.flatMap((m) => m.evidenceIds).slice(0, 25),
    },
  };
}
