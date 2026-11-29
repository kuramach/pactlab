import Decimal from 'decimal.js';
import {
  SELLER_GUIDANCE_ENGINE_VERSION,
  SELLER_MOVE_BUYS,
  SELLER_MOVE_LABELS,
  SELLER_MOVES_VERSION,
  SHORT_EXCLUSIVITY_CONCESSION,
  SHORT_EXCLUSIVITY_DAYS,
  type PositionTermLever,
  type PricedRiskType,
  type PushbackResponseKind,
  type SellerMoveKind,
  type SellerSource,
  type SellerSupport,
} from '@pactlab/domain';
import { D } from '../metrics/decimal';
import type { MoneyValue } from '../metrics/types';
import { currencyScale } from '../money';
import { runValuation } from '../valuation/engine';
import type { ScenarioCase } from '../valuation/personas';
import type { MethodAssumptions, PurchasePriceBridge, ValuationInputs, ValuationResult } from '../valuation/types';

/**
 * Seller price guidance (T-196, ADR 0073): deterministic and decimal-only. It reads the seller's own
 * valuation runs, the figures imported into the pact and the seller's own findings and claims, and
 * says, in the seller's interest, where to ask: the defensible top, the floor a buyer's pushback would
 * push to, and each pushback point with the seller's answer. Every figure traces to evidence or is
 * labelled a claim; a derived figure is evidence only when everything it rests on is.
 */

export interface GuidanceRunInput {
  readonly scenarioId: string;
  readonly scenarioName: string;
  readonly scenarioCase: ScenarioCase | null;
  readonly runId: string;
  readonly ranAt: string;
  readonly inputs: ValuationInputs;
  readonly result: ValuationResult;
}

/** A figure imported into the pact (the P&L's trailing figures, a pack metric), with what it rests on. */
export interface EvidenceFigureInput {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly sources: readonly SellerSource[];
}

export interface PushbackInput {
  readonly findingId: string;
  readonly title: string;
  readonly domain: string;
  readonly pricedRisk: { readonly type: PricedRiskType; readonly currency: string; readonly low: string; readonly high: string } | null;
  readonly sources: readonly SellerSource[];
}

/** A strength the seller can cite: an accepted value-confirming finding, or a verified claim. */
export interface StrengthInput {
  readonly kind: 'FINDING' | 'CLAIM';
  readonly id: string;
  readonly title: string;
  readonly domain: string | null;
  readonly sources: readonly SellerSource[];
}

export interface GuidanceFigure {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly unit: 'MONEY' | 'RATE';
  readonly currency: string | null;
  readonly support: SellerSupport;
  readonly note: string;
  readonly sources: readonly SellerSource[];
  /** The figures it is derived from (keys), each itself evidence or a claim. */
  readonly restsOn: readonly string[];
}

export interface PushbackPoint {
  readonly findingId: string;
  readonly title: string;
  readonly domain: string;
  /** The point's priced exposure, from its own evidence; null when the finding is unpriced. */
  readonly exposure: GuidanceFigure | null;
  readonly pricedRisk: PushbackInput['pricedRisk'];
  readonly response: { readonly kind: PushbackResponseKind; readonly text: string; readonly sources: readonly SellerSource[] };
}

export interface PriceGuidance {
  readonly version: typeof SELLER_GUIDANCE_ENGINE_VERSION;
  readonly currency: string;
  readonly derivedFrom: readonly { readonly scenarioId: string; readonly scenarioName: string; readonly runId: string; readonly ranAt: string }[];
  readonly top: GuidanceFigure;
  readonly floor: GuidanceFigure;
  readonly midpoint: GuidanceFigure;
  /** Every input the range rests on: each run's base figure, rate or multiple, bridge amounts and the findings priced into it. */
  readonly inputs: readonly GuidanceFigure[];
  readonly strengths: readonly StrengthInput[];
  readonly pushback: readonly PushbackPoint[];
  /** The run the top comes from, whose inputs the price moves go through. */
  readonly topRunId: string;
  readonly topInputs: ValuationInputs;
}

export type GuidanceOutcome = PriceGuidance | { readonly unavailable: 'NO_VALUATION_RUN' | 'NO_RUN_IN_CURRENCY'; readonly version: typeof SELLER_GUIDANCE_ENGINE_VERSION };

/** Within this share, a scenario's base figure is the imported figure (rounding on the way in). */
const MATCH_TOLERANCE = '0.005';

const round = (value: Decimal, currency: string) => value.toFixed(currencyScale(currency), Decimal.ROUND_HALF_EVEN);

/** The money input a method's value is driven by, and the rate or multiple applied to it. */
function methodDrivers(assumptions: MethodAssumptions): { base: { key: string; label: string; value: string } | null; rate: { key: string; label: string; value: string } | null } {
  switch (assumptions.method) {
    case 'ARR_MULTIPLE':
      return { base: { key: 'arr', label: 'ARR', value: assumptions.arr }, rate: { key: 'multiple', label: 'ARR multiple', value: assumptions.multiple } };
    case 'NOI_CAP_RATE':
      return { base: { key: 'noi', label: 'Net operating income', value: assumptions.noi }, rate: { key: 'capRate', label: 'Capitalization rate', value: assumptions.capRate } };
    case 'DCF':
      return { base: { key: 'baseRevenue', label: 'Base-year revenue', value: assumptions.baseRevenue }, rate: { key: 'discountRate', label: 'Discount rate', value: assumptions.discountRate } };
    case 'PAYER_MIX_EBITDA':
      return { base: { key: 'ebitda', label: 'Reported EBITDA', value: assumptions.ebitda }, rate: { key: 'multiple', label: 'EBITDA multiple', value: assumptions.multiple } };
    case 'ROUND_PRE_MONEY':
      return { base: { key: 'preMoney', label: 'Pre-money valuation', value: assumptions.preMoney }, rate: null };
  }
}

function matching(value: string, evidence: readonly EvidenceFigureInput[]): EvidenceFigureInput | null {
  const target = new D(value);
  if (target.isZero()) return null;
  return evidence.find((figure) => new D(figure.value).minus(target).abs().lte(target.abs().times(MATCH_TOLERANCE))) ?? null;
}

const allEvidence = (figures: readonly GuidanceFigure[]) => figures.length > 0 && figures.every((figure) => figure.support === 'EVIDENCE');
const describe = (figures: readonly GuidanceFigure[]) =>
  figures.map((figure) => `${figure.label} (${figure.support === 'EVIDENCE' ? 'evidence' : 'claim'})`).join(', ');

/** One run's inputs, each traced: imported evidence where a pact figure matches, else a claim. */
function runInputs(run: GuidanceRunInput, evidence: readonly EvidenceFigureInput[], pushback: readonly PushbackInput[], itemSources: Readonly<Record<string, readonly SellerSource[]>>): GuidanceFigure[] {
  const prefix = `${run.runId}:`;
  const currency = run.inputs.currency;
  const figures: GuidanceFigure[] = [];
  const { base, rate } = methodDrivers(run.inputs.assumptions);
  if (base) {
    const match = matching(base.value, evidence);
    figures.push({
      key: `${prefix}${base.key}`,
      label: `${base.label} (${run.scenarioName})`,
      value: round(new D(base.value), currency),
      unit: 'MONEY',
      currency,
      support: match ? 'EVIDENCE' : 'CLAIM',
      note: match ? `Matches ${match.label}, imported into the pact.` : 'Entered on the scenario; no imported figure matches it, so it is your claim until evidence lands.',
      sources: match ? match.sources : [],
      restsOn: [],
    });
  }
  if (rate) {
    figures.push({
      key: `${prefix}${rate.key}`,
      label: `${rate.label} (${run.scenarioName})`,
      value: rate.value,
      unit: 'RATE',
      currency: null,
      support: 'CLAIM',
      note: 'Your assumption on the scenario: a claim a buyer will test against their own.',
      sources: [],
      restsOn: [],
    });
  }
  const bridge = run.inputs.bridge;
  for (const [key, label] of [['cash', 'Cash'], ['debt', 'Debt'], ['debtLikeItems', 'Debt-like items'], ['workingCapitalAdjustment', 'Working capital adjustment']] as const) {
    if (new D(bridge[key]).isZero()) continue;
    figures.push({ key: `${prefix}bridge:${key}`, label: `${label} (${run.scenarioName})`, value: round(new D(bridge[key]), currency), unit: 'MONEY', currency, support: 'CLAIM', note: 'Entered on the scenario’s bridge.', sources: [], restsOn: [] });
  }
  for (const item of run.inputs.balanceSheetItems ?? []) {
    figures.push({
      key: `${prefix}item:${item.itemId}`,
      label: `${item.label} (${run.scenarioName})`,
      value: round(new D(item.amount), currency),
      unit: 'MONEY',
      currency,
      support: (itemSources[item.itemId] ?? []).length > 0 ? 'EVIDENCE' : 'CLAIM',
      note: 'A balance-sheet line read from its cited page.',
      sources: itemSources[item.itemId] ?? [],
      restsOn: [],
    });
  }
  for (const adjustment of run.inputs.adjustments) {
    const finding = pushback.find((point) => point.findingId === adjustment.findingId);
    figures.push({
      key: `${prefix}finding:${adjustment.findingId}`,
      label: `${finding?.title ?? 'Accepted finding'} (${run.scenarioName})`,
      value: round(new D(adjustment.point === 'LOW' ? adjustment.low : adjustment.point === 'HIGH' ? adjustment.high : new D(adjustment.low).plus(adjustment.high).dividedBy(2).toString()), currency),
      unit: 'MONEY',
      currency,
      support: finding && finding.sources.length > 0 ? 'EVIDENCE' : 'CLAIM',
      note: 'Priced into the scenario from the finding’s own evidence.',
      sources: finding?.sources ?? [],
      restsOn: [],
    });
  }
  return figures;
}

function derived(key: string, label: string, value: Decimal, currency: string, rests: readonly GuidanceFigure[], note: string): GuidanceFigure {
  const support = allEvidence(rests) ? 'EVIDENCE' : 'CLAIM';
  return {
    key,
    label,
    value: round(value, currency),
    unit: 'MONEY',
    currency,
    support,
    note: support === 'EVIDENCE' ? `${note} Rests on evidence only.` : `${note} Rests on ${describe(rests.filter((figure) => figure.support === 'CLAIM'))}, so it is a claim until they are evidenced.`,
    sources: [],
    restsOn: rests.map((figure) => figure.key),
  };
}

/** The latest runs to the guidance: the defensible top, the floor, the midpoint, every input traced, and the pushback answered. */
export function priceGuidance(input: { readonly currency: string; readonly runs: readonly GuidanceRunInput[]; readonly evidence: readonly EvidenceFigureInput[]; readonly pushback: readonly PushbackInput[]; readonly strengths: readonly StrengthInput[]; readonly balanceSheetSources?: Readonly<Record<string, readonly SellerSource[]>> }): GuidanceOutcome {
  if (input.runs.length === 0) return { unavailable: 'NO_VALUATION_RUN', version: SELLER_GUIDANCE_ENGINE_VERSION };
  const runs = input.runs.filter((run) => run.inputs.currency === input.currency);
  if (runs.length === 0) return { unavailable: 'NO_RUN_IN_CURRENCY', version: SELLER_GUIDANCE_ENGINE_VERSION };
  const currency = input.currency;
  const traced = new Map(runs.map((run) => [run.runId, runInputs(run, input.evidence, input.pushback, input.balanceSheetSources ?? {})] as const));
  // The top: the highest equity value before any finding is priced in — the seller never concedes the buyer's pushback up front.
  const topRun = [...runs].sort((a, b) => new D(b.result.bridge.equityValue.amount).cmp(a.result.bridge.equityValue.amount) || a.runId.localeCompare(b.runId))[0] as GuidanceRunInput;
  // The floor: the lowest price after the seller's own accepted findings — where a buyer's pushback would land.
  const floorRun = [...runs].sort((a, b) => new D(a.result.bridge.equityPurchasePrice.amount).cmp(b.result.bridge.equityPurchasePrice.amount) || a.runId.localeCompare(b.runId))[0] as GuidanceRunInput;
  const topRests = (traced.get(topRun.runId) ?? []).filter((figure) => !figure.key.includes(':finding:'));
  const floorRests = traced.get(floorRun.runId) ?? [];
  const top = derived('top', 'Defensible top of the range', new D(topRun.result.bridge.equityValue.amount), currency, topRests, `Equity value from ${topRun.scenarioName} before any pushback is priced in.`);
  const floorValue = D.min(new D(floorRun.result.bridge.equityPurchasePrice.amount), new D(top.value));
  const floor = derived('floor', 'Floor if the pushback lands', floorValue, currency, floorRests, `Equity purchase price from ${floorRun.scenarioName} after the findings you accepted.`);
  const midpoint = derived('midpoint', 'Midpoint of the range', new D(top.value).plus(floor.value).dividedBy(2), currency, [...topRests, ...floorRests.filter((figure) => !topRests.includes(figure))], 'Halfway between the top and the floor.');

  const pushback = input.pushback.map((point): PushbackPoint => {
    const exposure: GuidanceFigure | null = point.pricedRisk
      ? {
          key: `pushback:${point.findingId}`,
          label: `Priced exposure: ${point.title}`,
          value: round(new D(point.pricedRisk.high), point.pricedRisk.currency),
          unit: 'MONEY',
          currency: point.pricedRisk.currency,
          support: point.sources.length > 0 ? 'EVIDENCE' : 'CLAIM',
          note: `At most ${point.pricedRisk.high}, from ${point.pricedRisk.low}, on the finding’s own evidence.`,
          sources: point.sources,
          restsOn: [],
        }
      : null;
    const counters = input.strengths.filter((strength) => strength.domain !== null && strength.domain === point.domain && strength.sources.length > 0);
    if (counters.length > 0) {
      return { findingId: point.findingId, title: point.title, domain: point.domain, exposure, pricedRisk: point.pricedRisk, response: { kind: 'COUNTER_EVIDENCE', text: `Answer with ${counters.map((strength) => strength.title).join('; ')}: evidence on file in the same area.`, sources: counters.flatMap((strength) => strength.sources) } };
    }
    if (point.pricedRisk && point.sources.length > 0) {
      return { findingId: point.findingId, title: point.title, domain: point.domain, exposure, pricedRisk: point.pricedRisk, response: { kind: 'BOUNDED', text: `The point is bounded by its own evidence at ${point.pricedRisk.low}–${point.pricedRisk.high}: answer with that price, never an open-ended holdback.`, sources: point.sources } };
    }
    return { findingId: point.findingId, title: point.title, domain: point.domain, exposure, pricedRisk: point.pricedRisk, response: { kind: 'GAP', text: 'Nothing on file answers this yet: prepare the evidence before a buyer raises it.', sources: [] } };
  });

  return {
    version: SELLER_GUIDANCE_ENGINE_VERSION,
    currency,
    derivedFrom: runs.map((run) => ({ scenarioId: run.scenarioId, scenarioName: run.scenarioName, runId: run.runId, ranAt: run.ranAt })),
    top,
    floor,
    midpoint,
    inputs: runs.flatMap((run) => traced.get(run.runId) ?? []),
    strengths: input.strengths,
    pushback,
    topRunId: topRun.runId,
    topInputs: topRun.inputs,
  };
}

export interface PositionTerm {
  readonly lever: PositionTermLever;
  /** Money for the asking price; whole days for exclusivity; null for a structural term. */
  readonly value: string | null;
  readonly currency: string | null;
  readonly note: string;
}

export interface SellFastMove {
  readonly key: SellerMoveKind;
  readonly label: string;
  readonly buys: string;
  readonly concession: GuidanceFigure;
  readonly price: GuidanceFigure;
  readonly terms: readonly PositionTerm[];
}

/** The holdback types a buyer asks for that a price cut can take the place of. */
const HOLDBACK_TYPES: ReadonlySet<PricedRiskType> = new Set(['ESCROW', 'INDEMNITY']);

/**
 * The price-move options under sell fast (`seller-moves-1`): each states its concession and what it is
 * expected to buy. A move with nothing to concede is not offered. The price is the defensible top less
 * the concession, through the valuation bridge of the run the top comes from.
 */
export function sellFastMoves(guidance: PriceGuidance): SellFastMove[] {
  const { currency } = guidance;
  const top = new D(guidance.top.value);
  const holdbacks = guidance.pushback.filter((point) => point.exposure && point.exposure.support === 'EVIDENCE' && point.exposure.currency === currency && point.pricedRisk !== null && HOLDBACK_TYPES.has(point.pricedRisk.type));
  const candidates: { key: SellerMoveKind; concession: Decimal; rests: string[]; extra: PositionTerm[] }[] = [
    { key: 'WIDEN_POOL', concession: top.minus(guidance.midpoint.value), rests: ['top', 'midpoint'], extra: [] },
    {
      key: 'SHORT_EXCLUSIVITY',
      concession: new D(round(top.times(SHORT_EXCLUSIVITY_CONCESSION), currency)),
      rests: ['top'],
      extra: [{ lever: 'EXCLUSIVITY_DAYS', value: String(SHORT_EXCLUSIVITY_DAYS), currency: null, note: `Exclusivity limited to ${SHORT_EXCLUSIVITY_DAYS} days.` }],
    },
    {
      key: 'CLEAN_TERMS',
      concession: holdbacks.reduce((sum, point) => sum.plus(point.pricedRisk?.low ?? '0'), new D(0)),
      rests: ['top', ...holdbacks.map((point) => `pushback:${point.findingId}`)],
      extra: holdbacks.length > 0 ? [{ lever: 'NO_HOLDBACK', value: null, currency: null, note: `No escrow or indemnity holdback for: ${holdbacks.map((point) => point.title).join('; ')}.` }] : [],
    },
  ];
  return candidates
    .filter((candidate) => candidate.concession.gt(0) && candidate.concession.lt(top))
    .map((candidate) => {
      const bridge = moveBridge(guidance, candidate.key, round(candidate.concession, currency));
      const restFigures = candidate.rests.map((key) => figureByKey(guidance, key)).filter((figure): figure is GuidanceFigure => figure !== null);
      const concession = derived(`move:${candidate.key}:concession`, `Concession: ${SELLER_MOVE_LABELS[candidate.key]}`, candidate.concession, currency, restFigures, `The price given up (${SELLER_MOVES_VERSION}).`);
      const price = derived(`move:${candidate.key}:price`, 'Asking price after the move', new D(bridge.equityPurchasePrice.amount), currency, restFigures, 'The defensible top less the concession, through the valuation bridge.');
      return {
        key: candidate.key,
        label: SELLER_MOVE_LABELS[candidate.key],
        buys: SELLER_MOVE_BUYS[candidate.key],
        concession,
        price,
        terms: [{ lever: 'ASKING_PRICE', value: price.value, currency, note: `${SELLER_MOVE_LABELS[candidate.key]}.` }, ...candidate.extra],
      };
    });
}

function figureByKey(guidance: PriceGuidance, key: string): GuidanceFigure | null {
  if (key === 'top') return guidance.top;
  if (key === 'floor') return guidance.floor;
  if (key === 'midpoint') return guidance.midpoint;
  return guidance.pushback.find((point) => point.exposure?.key === key)?.exposure ?? guidance.inputs.find((figure) => figure.key === key) ?? null;
}

/**
 * A move's price through the existing valuation bridge: the top run's inputs, the findings taken out
 * (the top never prices them in) and the concession as a price reduction. Its bridge is what the
 * position records.
 */
export function moveBridge(guidance: PriceGuidance, key: SellerMoveKind, concession: string): PurchasePriceBridge {
  const inputs: ValuationInputs = {
    ...guidance.topInputs,
    adjustments: [{ findingId: `seller-move:${key}`, findingVersion: 1, type: 'PRICE_REDUCTION', currency: guidance.currency, low: concession, high: concession, point: 'LOW', basis: `Sell-fast move: ${SELLER_MOVE_LABELS[key]}` }],
  };
  return runValuation(inputs).bridge;
}

export type { MoneyValue };
