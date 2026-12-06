import { D } from '../../metrics/decimal';
import { addYears } from '../music/catalog';
import { grouped, moneyIn, percent } from '../common';
import { MAX_CITED, sentences, type PackRule, type PackRuleEvidence, type PackRulePage, type PackRuleProposal, type PackRuleQuote } from '../rule-types';
import { analysisDate, ENERGY_ENTRY, ENERGY_EVIDENCE_TYPES, energyRows, productionModel, type EnergyRows, type Interest, type ProductionModel } from './assets';

/**
 * The securitization lens of the energy pack (T-217, lens `energy.abs`, ADR 0043 addendum): a mature field sold
 * into, or valued against, an asset-backed securitization of its proved developed producing (PDP) reserves.
 * It tests the structure's own stated terms against the evidence — what backs the notes, the advance rate, the
 * coverage, concentration and hedging — and nothing more: no rating-agency modelling, no rating prediction, no
 * projection. Every figure is the term sheet's or the hedge confirmations' (imported, the mapping confirmed by a
 * person), the reserve report's, or the existing production model's. Decimal only; each finding a DRAFT.
 */
export const ENERGY_ABS_VERSION = 'energy-abs-1';

export const ENERGY_ABS_EVIDENCE = {
  STRUCTURE: 'energy.abs_structure',
  HEDGE: 'energy.hedge',
} as const;
export const ENERGY_ABS_EVIDENCE_TYPES = Object.values(ENERGY_ABS_EVIDENCE);

/**
 * The lens's thresholds, versioned with the pack beside ENERGY_THRESHOLDS. A term the structure states replaces
 * its default; where the term sheet is silent the default applies and the silence is itself a gap.
 */
export const ENERGY_ABS_THRESHOLDS = {
  /** Note amount ÷ the reserve report's PDP value (PV-10) above this is leverage beyond what the proved cash flows support. */
  maxAdvanceRate: '0.70',
  /** Trailing net cash flow ÷ annual debt service below this is thin coverage, unless the structure states its own minimum. */
  minDscr: '1.25',
  /** Largest single field, operator and basin as a share of the pool's trailing production, where the term sheet is silent. */
  maxFieldShare: '0.35',
  maxOperatorShare: '0.50',
  maxBasinShare: '0.75',
  /** Share of the pool's production hedged over the next twelve months, and the hedged tenor, where the term sheet is silent. */
  hedgeRequiredShare: '0.70',
  hedgeRequiredMonths: 36,
} as const;

export const ENERGY_ABS_CONVENTIONS = [
  'The structure’s terms are the term sheet’s, as imported (one row per structure); only proved developed producing (PDP) reserves are eligible collateral.',
  'Advance rate: the note amount ÷ the PDP value discounted at 10% in the third-party reserve report (a confirmed entry first, else the report’s own sentence). Pactlab never estimates reserves or their value.',
  'Coverage: the pooled interests’ trailing-twelve-month revenue at their net revenue interest (gross revenue × the division-order decimal) ÷ the structure’s annual debt service. Operating costs and taxes are not deducted: the revenue model holds none, so a coverage that passes on this basis still needs the operator’s statements.',
  'Concentration: each field, operator and basin as a share of the pooled interests’ trailing production (BOE: oil and NGL barrels plus gas mcf ÷ 6).',
  'Hedge cover: the barrels (and gas mcf ÷ 6) the hedge confirmations fix for the twelve months after the analysis date ÷ the pool’s trailing-twelve-month production — actual production as the reference, never a forecast. Tenor: whole months from the analysis date to the last hedge’s end.',
  'Exit comparison: the structure’s proceeds (note amount less the fees and retained interests it states) beside each scenario’s enterprise value. A comparison of two stated structures, not a valuation opinion.',
];

type Decimal = InstanceType<typeof D>;

const text = (row: PackRuleEvidence, name: string) => (row.canonical[name] ?? '').trim();
const decimal = (row: PackRuleEvidence, name: string): Decimal | null => {
  const value = text(row, name).replaceAll(',', '');
  return /^-?\d+(\.\d+)?$/.test(value) ? new D(value) : null;
};
const dateOf = (row: PackRuleEvidence, name: string) => (/^\d{4}-\d{2}-\d{2}/.test(text(row, name)) ? text(row, name).slice(0, 10) : null);
const share = (row: PackRuleEvidence, name: string) => decimal(row, name)?.div(100) ?? null;
const cited = (ids: readonly string[]) => [...new Set(ids)].slice(0, MAX_CITED);
const money = (currency: string | null, value: Decimal) => `${currency ? `${currency} ` : ''}${grouped(value)}`;
const ratio2 = (value: Decimal) => value.toFixed(2);

export interface AbsStructure {
  readonly id: string;
  readonly evidenceId: string;
  readonly noteAmount: Decimal;
  readonly currency: string | null;
  readonly couponPct: Decimal | null;
  readonly annualDebtService: Decimal | null;
  readonly minDscr: Decimal | null;
  readonly eligibility: string | null;
  /** Interest ids the structure names; null when it names none (every interest in the register is pooled). */
  readonly pooledIds: readonly string[] | null;
  readonly pool: { readonly PDP: { volume: Decimal | null; value: Decimal | null }; readonly PDNP: { volume: Decimal | null; value: Decimal | null }; readonly PUD: { volume: Decimal | null; value: Decimal | null } };
  readonly limits: { readonly field: Decimal | null; readonly operator: Decimal | null; readonly basin: Decimal | null };
  readonly hedgeRequiredShare: Decimal | null;
  readonly hedgeRequiredMonths: number | null;
  readonly fees: Decimal | null;
  readonly retainedInterest: Decimal | null;
}

export interface Hedge {
  readonly id: string;
  readonly evidenceId: string;
  /** The structure it was put on for; null applies to every structure. */
  readonly structureId: string | null;
  readonly product: string;
  readonly instrument: string | null;
  readonly monthlyVolume: Decimal;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly floor: Decimal | null;
  readonly ceiling: Decimal | null;
}

/** The term sheets and hedge confirmations as imported; malformed rows (no id, no amount, no dates) are left out, never guessed. */
export function absRows(evidence: readonly PackRuleEvidence[]): { structures: AbsStructure[]; hedges: Hedge[] } {
  const structures: AbsStructure[] = [];
  const hedges: Hedge[] = [];
  for (const row of evidence) {
    if (row.evidenceType === ENERGY_ABS_EVIDENCE.STRUCTURE && text(row, 'structure_id') && decimal(row, 'note_amount')) {
      const pooled = text(row, 'pooled_interests')
        .split(/[;|]/)
        .map((id) => id.trim())
        .filter(Boolean);
      const months = decimal(row, 'hedge_required_months');
      structures.push({
        id: text(row, 'structure_id'),
        evidenceId: row.id,
        noteAmount: decimal(row, 'note_amount') as Decimal,
        currency: text(row, 'currency') || null,
        couponPct: decimal(row, 'coupon_pct'),
        annualDebtService: decimal(row, 'annual_debt_service'),
        minDscr: decimal(row, 'min_dscr'),
        eligibility: text(row, 'eligibility') || null,
        pooledIds: pooled.length ? [...new Set(pooled)].sort() : null,
        pool: {
          PDP: { volume: decimal(row, 'pool_pdp_volume'), value: decimal(row, 'pool_pdp_value') },
          PDNP: { volume: decimal(row, 'pool_pdnp_volume'), value: decimal(row, 'pool_pdnp_value') },
          PUD: { volume: decimal(row, 'pool_pud_volume'), value: decimal(row, 'pool_pud_value') },
        },
        limits: { field: share(row, 'max_field_pct'), operator: share(row, 'max_operator_pct'), basin: share(row, 'max_basin_pct') },
        hedgeRequiredShare: share(row, 'hedge_required_pct'),
        hedgeRequiredMonths: months && months.gt(0) ? Number(months.toFixed(0)) : null,
        fees: decimal(row, 'fees'),
        retainedInterest: decimal(row, 'retained_interest'),
      });
    } else if (row.evidenceType === ENERGY_ABS_EVIDENCE.HEDGE && text(row, 'hedge_id') && decimal(row, 'monthly_volume') && dateOf(row, 'starts_on') && dateOf(row, 'ends_on')) {
      hedges.push({
        id: text(row, 'hedge_id'),
        evidenceId: row.id,
        structureId: text(row, 'structure_id') || null,
        product: text(row, 'product').toLowerCase(),
        instrument: text(row, 'instrument').toLowerCase() || null,
        monthlyVolume: decimal(row, 'monthly_volume') as Decimal,
        startsOn: dateOf(row, 'starts_on') as string,
        endsOn: dateOf(row, 'ends_on') as string,
        floor: decimal(row, 'floor_price'),
        ceiling: decimal(row, 'ceiling_price'),
      });
    }
  }
  return { structures: structures.sort((a, b) => a.id.localeCompare(b.id)), hedges: hedges.sort((a, b) => a.id.localeCompare(b.id)) };
}

/** The interests a structure pools: those it names (that the register holds), else every interest. */
export function pooledInterests(structure: AbsStructure, rows: EnergyRows): { interests: Interest[]; unknown: string[] } {
  if (!structure.pooledIds) return { interests: [...rows.interests], unknown: [] };
  const named = new Set(structure.pooledIds);
  return { interests: rows.interests.filter((interest) => named.has(interest.id)), unknown: structure.pooledIds.filter((id) => !rows.interests.some((interest) => interest.id === id)) };
}

/** The PDP value discounted at 10% the reserve report states: a confirmed entry first, else the report's own sentence. */
export function pdpValue(rows: EnergyRows, pages: readonly PackRulePage[]): { value: Decimal; currency: string | null; evidenceIds: string[]; quote: PackRuleQuote | null } | null {
  const entries = rows.reserveValues.filter((entry) => entry.category === 'PDP');
  if (entries.length) return { value: entries.reduce((total, entry) => total.plus(entry.value), new D(0)), currency: null, evidenceIds: entries.map((entry) => entry.id), quote: null };
  for (const page of pages) {
    for (const sentence of sentences(page.text)) {
      if (!/\bPDP\b/.test(sentence) || !/discounted|PV-?10|present value/i.test(sentence) || /\b(PDNP|PUD)\b/.test(sentence)) continue;
      const stated = moneyIn(sentence);
      if (!stated || !stated.amount.gt(0)) continue;
      return { value: stated.amount, currency: stated.currency, evidenceIds: [], quote: { documentId: page.documentId, pageNumber: page.pageNumber, quote: sentence.length > 400 ? sentence.slice(0, 400) : sentence } };
    }
  }
  return null;
}

/** A pooled interest's trailing net cash flow: its trailing gross revenue × its net revenue interest (the division order's decimal). */
const netRevenue = (interest: Interest, production: ProductionModel) => (production.byAsset.get(interest.id)?.trailingRevenue ?? new D(0)).times(interest.divisionOrderNri ?? new D(0));
const trailingBoe = (interest: Interest, production: ProductionModel) => production.byAsset.get(interest.id)?.trailingBoe ?? new D(0);
const hedgeBoe = (hedge: Hedge, volume: Decimal) => (hedge.product === 'gas' ? volume.div(6) : hedge.product === 'oil' || hedge.product === 'ngl' ? volume : new D(0));

/** Months a hedge fixes inside [from, to): each calendar month whose last day falls in the hedge's term and the window. */
function hedgedMonths(hedge: Hedge, from: string, to: string): number {
  let count = 0;
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7)) + 1;
  for (let step = 0; step < 600; step += 1) {
    if (month > 12) {
      year += 1;
      month = 1;
    }
    const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    if (end > to) break;
    if (end >= hedge.startsOn && end <= hedge.endsOn) count += 1;
    month += 1;
  }
  return count;
}

const monthsFrom = (from: string, to: string) => Math.max(0, (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)));

export type ConcentrationDimension = 'field' | 'operator' | 'basin';
const DIMENSION_LABEL: Readonly<Record<ConcentrationDimension, string>> = { field: 'field', operator: 'operator', basin: 'basin' };
const DEFAULT_LIMIT: Readonly<Record<ConcentrationDimension, string>> = { field: ENERGY_ABS_THRESHOLDS.maxFieldShare, operator: ENERGY_ABS_THRESHOLDS.maxOperatorShare, basin: ENERGY_ABS_THRESHOLDS.maxBasinShare };

export interface ConcentrationCheck {
  readonly dimension: ConcentrationDimension;
  /** The largest group and its share of the pool's trailing production; null when the attribute is missing on a pooled interest. */
  readonly largest: { readonly name: string; readonly share: Decimal; readonly interestIds: readonly string[] } | null;
  readonly missing: readonly string[];
  readonly limit: Decimal;
  readonly limitSource: 'STATED' | 'DEFAULT';
  readonly breach: boolean;
}

export interface AbsAnalysis {
  readonly structure: AbsStructure;
  readonly analysisDate: string | null;
  readonly pooled: readonly Interest[];
  readonly unknownIds: readonly string[];
  /** Ineligible categories the pool presents (PDNP, PUD) with the volume and value it states for each. */
  readonly ineligible: readonly { readonly category: 'PDNP' | 'PUD'; readonly volume: Decimal | null; readonly value: Decimal | null }[];
  readonly advance: { readonly pdp: Decimal; readonly currency: string | null; readonly rate: Decimal; readonly limit: Decimal; readonly above: boolean; readonly evidenceIds: readonly string[]; readonly quote: PackRuleQuote | null } | null;
  readonly coverage: { readonly cashFlow: Decimal; readonly debtService: Decimal; readonly dscr: Decimal | null; readonly minimum: Decimal; readonly minimumSource: 'STATED' | 'DEFAULT'; readonly below: boolean } | null;
  readonly concentration: readonly ConcentrationCheck[];
  /** Dimensions the term sheet sets no limit for. */
  readonly silentLimits: readonly ConcentrationDimension[];
  readonly hedging: {
    readonly hedges: readonly Hedge[];
    readonly referenceBoe: Decimal;
    readonly hedgedBoe: Decimal;
    readonly cover: Decimal | null;
    readonly tenorMonths: number;
    readonly requiredShare: Decimal;
    readonly requiredMonths: number;
    readonly source: 'STATED' | 'DEFAULT';
    readonly shortCover: boolean;
    readonly shortTenor: boolean;
  };
  readonly proceeds: { readonly note: Decimal; readonly fees: Decimal | null; readonly retained: Decimal | null; readonly net: Decimal };
  readonly productionIds: readonly string[];
}

/** One structure tested against the evidence: eligibility, advance rate, coverage, concentration, hedges and proceeds. */
export function analyseStructure(structure: AbsStructure, rows: EnergyRows, hedges: readonly Hedge[], pages: readonly PackRulePage[], production: ProductionModel = productionModel(rows)): AbsAnalysis {
  const date = analysisDate(rows);
  const { interests: pooled, unknown } = pooledInterests(structure, rows);
  const ineligible = (['PDNP', 'PUD'] as const).flatMap((category) => {
    const presented = structure.pool[category];
    return (presented.volume && presented.volume.gt(0)) || (presented.value && presented.value.gt(0)) ? [{ category, volume: presented.volume, value: presented.value }] : [];
  });
  const pdp = pdpValue(rows, pages);
  const advanceLimit = new D(ENERGY_ABS_THRESHOLDS.maxAdvanceRate);
  const advance = pdp && pdp.value.gt(0) ? { pdp: pdp.value, currency: pdp.currency, rate: structure.noteAmount.div(pdp.value), limit: advanceLimit, above: structure.noteAmount.div(pdp.value).gt(advanceLimit), evidenceIds: pdp.evidenceIds, quote: pdp.quote } : null;
  const cashFlow = pooled.reduce((total, interest) => total.plus(netRevenue(interest, production)), new D(0));
  const minimum = structure.minDscr ?? new D(ENERGY_ABS_THRESHOLDS.minDscr);
  const coverage = structure.annualDebtService && structure.annualDebtService.gt(0)
    ? { cashFlow, debtService: structure.annualDebtService, dscr: cashFlow.div(structure.annualDebtService), minimum, minimumSource: structure.minDscr ? ('STATED' as const) : ('DEFAULT' as const), below: cashFlow.div(structure.annualDebtService).lt(minimum) }
    : null;
  const poolBoe = pooled.reduce((total, interest) => total.plus(trailingBoe(interest, production)), new D(0));
  const concentration = (['field', 'operator', 'basin'] as const).map((dimension): ConcentrationCheck => {
    const stated = structure.limits[dimension];
    const limit = stated ?? new D(DEFAULT_LIMIT[dimension]);
    const missing = pooled.filter((interest) => !interest[dimension]).map((interest) => interest.id);
    if (missing.length || !poolBoe.gt(0)) return { dimension, largest: null, missing, limit, limitSource: stated ? 'STATED' : 'DEFAULT', breach: false };
    const groups = new Map<string, { boe: Decimal; ids: string[] }>();
    for (const interest of pooled) {
      const name = interest[dimension] as string;
      const group = groups.get(name) ?? { boe: new D(0), ids: [] };
      group.boe = group.boe.plus(trailingBoe(interest, production));
      group.ids.push(interest.id);
      groups.set(name, group);
    }
    const [name, top] = [...groups.entries()].sort((a, b) => b[1].boe.comparedTo(a[1].boe) || a[0].localeCompare(b[0]))[0] as [string, { boe: Decimal; ids: string[] }];
    const topShare = top.boe.div(poolBoe);
    return { dimension, largest: { name, share: topShare, interestIds: top.ids }, missing, limit, limitSource: stated ? 'STATED' : 'DEFAULT', breach: topShare.gt(limit) };
  });
  const own = hedges.filter((hedge) => hedge.structureId === null || hedge.structureId === structure.id);
  const windowEnd = date ? addYears(date, 1) : null;
  const hedgedBoe = date && windowEnd ? own.reduce((total, hedge) => total.plus(hedgeBoe(hedge, hedge.monthlyVolume.times(hedgedMonths(hedge, date, windowEnd)))), new D(0)) : new D(0);
  const lastEnd = own.reduce<string | null>((latest, hedge) => (latest === null || hedge.endsOn > latest ? hedge.endsOn : latest), null);
  const tenorMonths = date && lastEnd ? monthsFrom(date, lastEnd) : 0;
  const requiredShare = structure.hedgeRequiredShare ?? new D(ENERGY_ABS_THRESHOLDS.hedgeRequiredShare);
  const requiredMonths = structure.hedgeRequiredMonths ?? ENERGY_ABS_THRESHOLDS.hedgeRequiredMonths;
  const cover = poolBoe.gt(0) ? hedgedBoe.div(poolBoe) : null;
  const net = structure.noteAmount.minus(structure.fees ?? new D(0)).minus(structure.retainedInterest ?? new D(0));
  return {
    structure,
    analysisDate: date,
    pooled,
    unknownIds: unknown,
    ineligible,
    advance,
    coverage,
    concentration,
    silentLimits: (['field', 'operator', 'basin'] as const).filter((dimension) => !structure.limits[dimension]),
    hedging: {
      hedges: own,
      referenceBoe: poolBoe,
      hedgedBoe,
      cover,
      tenorMonths,
      requiredShare,
      requiredMonths,
      source: structure.hedgeRequiredShare || structure.hedgeRequiredMonths ? 'STATED' : 'DEFAULT',
      shortCover: own.length > 0 && (cover === null || cover.lt(requiredShare)),
      shortTenor: own.length > 0 && tenorMonths < requiredMonths,
    },
    proceeds: { note: structure.noteAmount, fees: structure.fees, retained: structure.retainedInterest, net },
    productionIds: pooled.flatMap((interest) => production.byAsset.get(interest.id)?.lineIds.slice(0, 2) ?? []),
  };
}

/** Every structure in the evidence, analysed. */
export function securitizationModel(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[]): { analyses: AbsAnalysis[]; hedges: Hedge[] } {
  const rows = energyRows(evidence);
  const production = productionModel(rows);
  const { structures, hedges } = absRows(evidence);
  return { analyses: structures.map((structure) => analyseStructure(structure, rows, hedges, pages, production)), hedges };
}

/** The lens's rules read the structure, the hedges, the energy registers and the confirmed reserve entries. */
const READS = [...ENERGY_ABS_EVIDENCE_TYPES, ...ENERGY_EVIDENCE_TYPES, ...Object.values(ENERGY_ENTRY)];
const named = (analysis: AbsAnalysis) => `the ${analysis.structure.id} structure`;
const poolText = (analysis: AbsAnalysis) => (analysis.structure.pooledIds ? `${analysis.pooled.length} pooled interest${analysis.pooled.length === 1 ? '' : 's'}` : `every interest in the register (${analysis.pooled.length})`);

function eachStructure(detect: (analysis: AbsAnalysis, documentsRead: boolean) => readonly PackRuleProposal[]): PackRule['detect'] {
  return ({ evidence, pages }) => securitizationModel(evidence, pages).analyses.flatMap((analysis) => detect(analysis, pages.length > 0));
}

/** 1. PDP eligibility: PDNP or PUD volume or value presented in the structure's collateral pool. */
export const ENERGY_ABS_PDP_ELIGIBILITY: PackRule = {
  id: 'energy-abs-pdp-eligibility',
  version: '1',
  evidenceTypes: READS,
  readsDocuments: true,
  detect: eachStructure((analysis) => {
    if (analysis.ineligible.length === 0) return [];
    const { structure } = analysis;
    const listed = analysis.ineligible.map((entry) => `${entry.category}${entry.volume ? ` ${grouped(entry.volume)} MBOE` : ''}${entry.value ? ` valued at ${money(structure.currency, entry.value)}` : ''}`).join('; ');
    return [
      {
        key: `${structure.id}:${analysis.ineligible.map((entry) => entry.category).join('+')}`,
        domain: 'FINANCIAL',
        title: `Ineligible collateral in the securitization pool: ${analysis.ineligible.map((entry) => entry.category).join(' and ')} (${structure.id})`,
        description: `The collateral pool of ${named(analysis)} presents reserves outside the proved developed producing category: ${listed}. Only PDP reserves back a securitization of producing cash flows${structure.eligibility ? `, and the term sheet's own eligibility statement reads: “${structure.eligibility}”` : ''}. Counting non-producing or undeveloped reserves inflates the pool the notes are sized against; the collateral is the PDP line alone.`,
        severity: 'HIGH',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'Collateral that should not be in the pool overstates what backs the notes: a drag on the securitization leg, for the reviewer to price.',
        evidenceIds: [structure.evidenceId],
      },
    ];
  }),
};

/** 2. Advance rate: note amount ÷ the reserve report's PDP value, against the pack's threshold. */
export const ENERGY_ABS_ADVANCE_RATE: PackRule = {
  id: 'energy-abs-advance-rate',
  version: '1',
  evidenceTypes: READS,
  readsDocuments: true,
  detect: eachStructure((analysis, documentsRead) => {
    const { structure, advance } = analysis;
    if (!advance) {
      // The reserve report can settle it: wait until documents have been read, so no stale gap is left behind (§8b).
      if (!documentsRead) return [];
      return [
        {
          key: `${structure.id}:no-pdp-value`,
          domain: 'FINANCIAL',
          title: `Advance rate not measurable: no PDP value from a reserve report (${structure.id})`,
          description: `${named(analysis)} issues notes of ${money(structure.currency, structure.noteAmount)}, but no third-party reserve report in the evidence states a PDP value discounted at 10%. Pactlab never estimates reserves or their value: ask the seller for the report before the advance rate is relied on.`,
          severity: 'MEDIUM',
          confidence: 'HIGH',
          direction: 0,
          directionRationale: 'Missing evidence to close before the structure is relied on, not a price term.',
          evidenceIds: [structure.evidenceId],
        },
      ];
    }
    const basis = `notes of ${money(structure.currency, structure.noteAmount)} ÷ the reserve report's PDP value of ${money(advance.currency ?? structure.currency, advance.pdp)} (discounted at 10%)`;
    return [
      advance.above
        ? {
            key: `${structure.id}:above`,
            domain: 'FINANCIAL',
            title: `Advance rate above the pack threshold: ${percent(advance.rate)} of PDP value (${structure.id})`,
            description: `The advance rate of ${named(analysis)} is ${percent(advance.rate)}: ${basis}. That is above the ${percent(advance.limit)} the pack takes as the most the proved producing cash flows support — leverage the PDP collateral does not carry on its own.`,
            severity: advance.rate.gt(advance.limit.plus('0.10')) ? 'HIGH' : 'MEDIUM',
            confidence: 'HIGH',
            direction: -1,
            directionRationale: 'Notes sized beyond the proved producing value: a drag on the securitization leg (a smaller note, or a reserve against it), for the reviewer to price.',
            evidenceIds: cited([structure.evidenceId, ...advance.evidenceIds]),
            quotes: advance.quote ? [advance.quote] : [],
          }
        : {
            key: `${structure.id}:within`,
            domain: 'FINANCIAL',
            title: `Advance rate within the pack threshold: ${percent(advance.rate)} of PDP value (${structure.id})`,
            description: `The advance rate of ${named(analysis)} is ${percent(advance.rate)}: ${basis}, at or below the ${percent(advance.limit)} threshold.`,
            severity: 'INFO',
            confidence: 'HIGH',
            direction: 0,
            directionRationale: 'Informational: the stated leverage sits within what the proved producing value supports.',
            evidenceIds: cited([structure.evidenceId, ...advance.evidenceIds]),
            quotes: advance.quote ? [advance.quote] : [],
          },
    ];
  }),
};

/** 3. Coverage: the pool's trailing net cash flow against the structure's annual debt service. */
export const ENERGY_ABS_COVERAGE: PackRule = {
  id: 'energy-abs-coverage',
  version: '1',
  evidenceTypes: READS,
  detect: eachStructure((analysis) => {
    const { structure, coverage } = analysis;
    if (!coverage) {
      return [
        {
          key: `${structure.id}:no-debt-service`,
          domain: 'FINANCIAL',
          title: `Coverage not measurable: the term sheet states no annual debt service (${structure.id})`,
          description: `${named(analysis)} states no annual debt service, so its coverage cannot be tested against the pool's cash flows. Ask for the note terms' amortization schedule; Pactlab never computes debt service from a coupon alone.`,
          severity: 'MEDIUM',
          confidence: 'HIGH',
          direction: 0,
          directionRationale: 'Missing evidence to close, not a price term.',
          evidenceIds: [structure.evidenceId],
        },
      ];
    }
    if (!coverage.below || !coverage.dscr) return [];
    return [
      {
        key: `${structure.id}:${analysis.analysisDate ?? 'none'}`,
        domain: 'FINANCIAL',
        title: `Debt-service coverage below threshold: ${ratio2(coverage.dscr)}× (${structure.id})`,
        description: `In the twelve months to ${analysis.analysisDate}, ${poolText(analysis)} of ${named(analysis)} earned ${money(structure.currency, coverage.cashFlow)} at their net revenue interest, against annual debt service of ${money(structure.currency, coverage.debtService)}: coverage of ${ratio2(coverage.dscr)}×, below the ${ratio2(coverage.minimum)}× ${coverage.minimumSource === 'STATED' ? 'the structure states' : 'the pack takes as its minimum (the term sheet states none)'}. Before operating costs and taxes, so the true coverage is lower still.`,
        severity: coverage.dscr.lt(1) ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'Cash flows that do not cover the notes with the required margin: a drag on the securitization leg, for the reviewer to price.',
        evidenceIds: cited([structure.evidenceId, ...analysis.pooled.map((interest) => interest.evidenceId), ...analysis.productionIds]),
      },
    ];
  }),
};

/** 4. Concentration: the largest field, operator and basin against the structure's stated limits (or the pack's). */
export const ENERGY_ABS_CONCENTRATION: PackRule = {
  id: 'energy-abs-concentration',
  version: '1',
  evidenceTypes: READS,
  detect: eachStructure((analysis) => {
    const { structure } = analysis;
    const proposals: PackRuleProposal[] = [];
    for (const check of analysis.concentration) {
      if (!check.breach || !check.largest) continue;
      proposals.push({
        key: `${structure.id}:${check.dimension}:${check.largest.name}`,
        domain: 'FINANCIAL',
        title: `Concentration above the ${check.limitSource === 'STATED' ? 'structure’s' : 'pack’s'} limit: ${DIMENSION_LABEL[check.dimension]} ${check.largest.name} (${structure.id})`,
        description: `${check.largest.name} carries ${percent(check.largest.share)} of the trailing production of ${poolText(analysis)} in ${named(analysis)} (${check.largest.interestIds.length} interest${check.largest.interestIds.length === 1 ? '' : 's'}), above the single-${DIMENSION_LABEL[check.dimension]} limit of ${percent(check.limit)} ${check.limitSource === 'STATED' ? 'the term sheet states' : 'the pack applies where the term sheet is silent'}.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'A pool that breaches its own diversification limit: a drag on the securitization leg (a smaller eligible pool, or a cure), for the reviewer to price.',
        evidenceIds: cited([structure.evidenceId, ...analysis.pooled.filter((interest) => check.largest?.interestIds.includes(interest.id)).map((interest) => interest.evidenceId)]),
      });
    }
    const missing = analysis.concentration.filter((check) => check.missing.length > 0);
    if (analysis.silentLimits.length || missing.length) {
      const silent = analysis.silentLimits.map((dimension) => `${DIMENSION_LABEL[dimension]} (the pack's ${percent(new D(DEFAULT_LIMIT[dimension]))} applied)`).join(', ');
      const unknown = missing.map((check) => `the ${DIMENSION_LABEL[check.dimension]} of ${check.missing.length} pooled interest${check.missing.length === 1 ? '' : 's'}`).join(', ');
      proposals.push({
        key: `${structure.id}:gap:${analysis.silentLimits.join('+')}:${missing.map((check) => check.dimension).join('+')}`,
        domain: 'FINANCIAL',
        title: `Concentration limits not fully evidenced (${structure.id})`,
        description: `${silent ? `The term sheet of ${named(analysis)} sets no single-name concentration limit for: ${silent}.` : ''}${silent && unknown ? ' ' : ''}${unknown ? `The interest register does not record ${unknown}, so that concentration cannot be measured — add the field and basin columns to the register.` : ''} A gap to close with the arranger, not a finding about the pool.`,
        severity: 'LOW',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'Silence in the term sheet, or a missing attribute, is a gap to close before relying on the structure, not a price term.',
        evidenceIds: cited([structure.evidenceId, ...missing.flatMap((check) => analysis.pooled.filter((interest) => check.missing.includes(interest.id)).map((interest) => interest.evidenceId))]),
      });
    }
    return proposals;
  }),
};

/** 5. Hedge cover: hedged volume and tenor against the structure's requirement; no hedge evidence is a gap. */
export const ENERGY_ABS_HEDGE_COVER: PackRule = {
  id: 'energy-abs-hedge-cover',
  version: '1',
  evidenceTypes: READS,
  detect: eachStructure((analysis) => {
    const { structure, hedging } = analysis;
    const requirement = `${percent(hedging.requiredShare)} of production for ${hedging.requiredMonths} months ${hedging.source === 'STATED' ? '(the structure’s requirement)' : '(the pack’s default; the term sheet states none)'}`;
    if (hedging.hedges.length === 0) {
      return [
        {
          key: `${structure.id}:no-hedges`,
          domain: 'FINANCIAL',
          title: `No hedge evidence for the securitized volumes (${structure.id})`,
          description: `No hedge confirmation in the evidence covers ${named(analysis)}, which requires ${requirement}. Missing evidence: the hedge confirmations (or the ISDA schedule) for the securitized PDP volumes. Pactlab never assumes a hedge is in place.`,
          severity: 'MEDIUM',
          confidence: 'HIGH',
          direction: 0,
          directionRationale: 'Missing evidence to close before relying on the structure: the hedges may exist; until they are in the room, unhedged price risk is unmeasured.',
          evidenceIds: [structure.evidenceId],
        },
      ];
    }
    if (!hedging.shortCover && !hedging.shortTenor) return [];
    const parts = [
      ...(hedging.shortCover ? [`the next twelve months are ${hedging.cover ? percent(hedging.cover) : 'not'} hedged (${grouped(hedging.hedgedBoe)} of ${grouped(hedging.referenceBoe)} BOE, the pool's trailing year)`] : []),
      ...(hedging.shortTenor ? [`the hedges run ${hedging.tenorMonths} months from ${analysis.analysisDate}`] : []),
    ];
    return [
      {
        key: `${structure.id}:${hedging.shortCover ? 'cover' : ''}${hedging.shortTenor ? 'tenor' : ''}`,
        domain: 'FINANCIAL',
        title: `Hedge cover short of the requirement (${structure.id})`,
        description: `${named(analysis)} requires ${requirement}; ${parts.join(', and ')}. Unhedged or short-tenor cover leaves the securitized PDP cash flows open to commodity prices.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'Price risk on the cash flows behind the notes that the structure itself requires to be hedged: a drag on the securitization leg, for the reviewer to price.',
        evidenceIds: cited([structure.evidenceId, ...hedging.hedges.map((hedge) => hedge.evidenceId)]),
      },
    ];
  }),
};

export const ENERGY_ABS_RULES: readonly PackRule[] = [ENERGY_ABS_PDP_ELIGIBILITY, ENERGY_ABS_ADVANCE_RATE, ENERGY_ABS_COVERAGE, ENERGY_ABS_CONCENTRATION, ENERGY_ABS_HEDGE_COVER];

/**
 * 7. Feed-in from the core energy rules (cross-references, never duplicate findings): when the lens is on and one of
 * these fires on interests inside a securitized pool, its description names the securitization consequence. The rule's
 * id, version and keys are unchanged, so its fingerprints are too; off, the core rule runs exactly as before.
 */
const CONSEQUENCE: Readonly<Record<string, (structures: string) => string>> = {
  'energy-decline-mismatch': (structures) => ` Securitization: these interests back ${structures}; a decline steeper than the report assumes lowers the PDP cash flows the notes were sized on — pressure on debt-service coverage and on the notes' rating.`,
  'energy-aro-shortfall': (structures) => ` Securitization: the obligation sits on interests that back ${structures}; where the structure's waterfall pays plugging and abandonment costs ahead of debt service, the shortfall comes out of the noteholders' cash flows — check the waterfall's ARO seniority.`,
  'energy-reserve-report-missing': (structures) => ` Securitization: ${structures} rests on PDP collateral and an advance rate no reserve report in the room supports; until the report is here, neither can be measured.`,
};

export const ENERGY_ABS_FEED_INS: readonly string[] = Object.keys(CONSEQUENCE);

export function withSecuritizationConsequence(rule: PackRule): PackRule {
  const consequence = CONSEQUENCE[rule.id];
  if (!consequence) return rule;
  return {
    ...rule,
    evidenceTypes: [...new Set([...rule.evidenceTypes, ...ENERGY_ABS_EVIDENCE_TYPES])],
    detect: (context) => {
      const proposals = rule.detect(context);
      if (proposals.length === 0) return proposals;
      const rows = energyRows(context.evidence);
      const { structures } = absRows(context.evidence);
      if (structures.length === 0) return proposals;
      const byEvidence = new Map(rows.interests.map((interest) => [interest.evidenceId, interest.id]));
      return proposals.map((proposal) => {
        const affected = new Set([...proposal.evidenceIds.flatMap((id) => (byEvidence.has(id) ? [byEvidence.get(id) as string] : [])), ...rows.interests.filter((interest) => proposal.key.split(':').includes(interest.id)).map((interest) => interest.id)]);
        const portfolio = proposal.key.endsWith(':portfolio') || proposal.key === 'reserve-report';
        const touching = structures.filter((structure) => {
          const pool = new Set(pooledInterests(structure, rows).interests.map((interest) => interest.id));
          return portfolio ? pool.size > 0 : [...affected].some((id) => pool.has(id));
        });
        if (touching.length === 0) return proposal;
        const names = touching.map((structure) => `the ${structure.id} securitization`).join(' and ');
        return { ...proposal, description: `${proposal.description}${consequence(names)}`, evidenceIds: cited([...proposal.evidenceIds, ...touching.map((structure) => structure.evidenceId)]) };
      });
    },
  };
}

/** The core rules a lens decorates when it is on (lens id → rule ids). */
export const LENS_FEED_INS: Readonly<Record<string, { readonly ruleIds: readonly string[]; readonly wrap: (rule: PackRule) => PackRule }>> = {
  'energy.abs': { ruleIds: ENERGY_ABS_FEED_INS, wrap: withSecuritizationConsequence },
};

/** The rules a run uses, with each enabled lens's feed-ins applied to the core rules it decorates. */
export function withLensFeedIns<R extends PackRule>(rules: readonly R[], enabledLenses: readonly string[]): R[] {
  return rules.map((rule) => enabledLenses.reduce<R>((current, lensId) => {
    const feed = LENS_FEED_INS[lensId];
    return feed && feed.ruleIds.includes(current.id) ? (feed.wrap(current) as R) : current;
  }, rule));
}
