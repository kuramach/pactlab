import { D, parseDecimal } from '../../metrics/decimal';
import { addMonths, monthOf } from '../../metrics/months';
import { grouped, INVOICE_LINE, latestMonthRevenue, monthName, percent } from '../common';
import { MAX_CITED, type PackRule, type PackRuleEvidence } from '../rule-types';
import { monthlyRevenue } from './rules';

/**
 * The pricing-model lens of the Software & SaaS pack (T-219, lens `software.pricing-model`, ADR 0083): how much of
 * the ARR is per seat, and what happens to it when a customer's seat count falls while its price rises. It reads the
 * pricing model of each billing line as the invoice or contract states it (imported; the mapping confirmed by a
 * person) and seat counts from billing or licence exports. The pack never classifies a contract's pricing model
 * itself: a line with no tag is untagged, never inferred. Decimal only; each finding a DRAFT a person decides.
 */
export const SAAS_PRICING_VERSION = 'saas-pricing-1';

export const SAAS_PRICING_EVIDENCE = {
  TAG: 'software.pricing_tag',
  SEATS: 'software.seat_count',
} as const;
export const SAAS_PRICING_EVIDENCE_TYPES = Object.values(SAAS_PRICING_EVIDENCE);

/** The pricing models a tag may state, in display order. */
export const PRICING_MODELS = ['per_seat', 'usage', 'outcome', 'platform_flat'] as const;
export type PricingModel = (typeof PRICING_MODELS)[number];
export const PRICING_MODEL_LABELS: Readonly<Record<PricingModel, string>> = {
  per_seat: 'Per seat',
  usage: 'Usage',
  outcome: 'Outcome',
  platform_flat: 'Platform fee',
};
const isModel = (value: string): value is PricingModel => (PRICING_MODELS as readonly string[]).includes(value);

/** The lens's thresholds, versioned with the pack: no number lives in a rule body. */
export const SAAS_PRICING_THRESHOLDS = {
  /** A period's composed ARR may differ from its billed ARR by this share before the split is unsupported. */
  reconciliationTolerance: '0.005',
  /** Per-seat ARR at or above this share of the latest month's billed ARR is stated as exposure (informational). */
  perSeatExposureShare: '0.5',
  /** Contracted seats falling by this share or more, first period to last, is erosion. */
  seatErosionShare: '0.15',
  /** ARR within this share below its first-period level still counts as flat. */
  arrFlatTolerance: '0.02',
  /** The customers the revenue-concentration check ranks highest in the latest month: the set seat erosion reads. */
  topCustomers: 5,
} as const;

export const SAAS_PRICING_CONVENTIONS = [
  'ARR by pricing model is read per month from the billing lines, each spread over its service period as the billed-ARR check spreads it (an annual line counts a twelfth in each month), × 12.',
  'A tag’s amount is the part of its line billed under that model; a blank amount is the whole line. A line with no tag is untagged, and an unrecognised model is reported as untagged: neither is ever inferred.',
  'The split reconciles when, in each month that has tags, the tagged and untagged ARR together are within 0.5% of the billed ARR the billed-ARR check reads.',
  'Seat erosion: the largest customers in the latest month (as the revenue-concentration check ranks them), with per-seat ARR, whose contracted seats fell 15% or more from their first imported period to their last while their ARR held within 2% or rose — price per seat (monthly revenue ÷ contracted seats) making up the difference.',
];

type Decimal = InstanceType<typeof D>;
const INTERVAL_MONTHS: Readonly<Record<string, number>> = { month: 1, quarter: 3, year: 12 };
const text = (row: PackRuleEvidence, name: string) => (row.canonical[name] ?? '').trim();
const nameOf = (row: PackRuleEvidence) => row.canonical['customer_name'] ?? row.canonical['customer_id'] ?? 'Unnamed';
const cited = (rows: readonly PackRuleEvidence[]) => [...new Set(rows.map((row) => row.id))].slice(0, MAX_CITED);
const money = (currency: string, value: Decimal) => `${currency} ${grouped(value)}`;
const zeroes = (): Record<PricingModel, Decimal> => ({ per_seat: new D(0), usage: new D(0), outcome: new D(0), platform_flat: new D(0) });

interface LineSpread {
  readonly row: PackRuleEvidence;
  readonly customer: string;
  readonly amount: Decimal;
  readonly span: Decimal;
  readonly months: readonly string[];
}

/** A billing line's months and amount, spread as `monthlyRevenue` spreads it. Null when it cannot be spread. */
function spread(row: PackRuleEvidence, latest: string): LineSpread | null {
  const amount = parseDecimal(row.canonical['amount']);
  const unit = INTERVAL_MONTHS[row.canonical['interval'] ?? 'month'];
  const count = parseDecimal(row.canonical['interval_count'] ?? '1') ?? new D(1);
  const start = row.canonical['period_start'] ?? '';
  if (!amount || !unit || !count.gt(0) || !/^\d{4}-\d{2}/.test(start)) return null;
  const span = count.times(unit);
  const first = monthOf(start);
  const months: string[] = [];
  for (let index = 0; span.gt(index); index += 1) {
    const month = addMonths(first, index);
    if (month <= latest) months.push(month);
  }
  return { row, customer: nameOf(row), amount, span, months };
}

export interface PricingPeriod {
  readonly month: string;
  readonly billedArr: string;
  readonly byModel: Readonly<Record<PricingModel, string>>;
  readonly untaggedArr: string;
  readonly composedArr: string;
  /** Composed less billed. */
  readonly difference: string;
  /** Whether any line billed in the month carries a tag. */
  readonly tagged: boolean;
  readonly reconciles: boolean;
}

export interface MismatchedLine {
  readonly lineId: string;
  readonly customer: string;
  readonly lineAmount: string;
  readonly taggedAmount: string;
  readonly months: readonly string[];
  readonly rows: readonly PackRuleEvidence[];
}

export interface SeatTrend {
  readonly customer: string;
  readonly status: 'ERODING' | 'HOLDING' | 'NOT_PER_SEAT' | 'NO_SEATS';
  readonly perSeatShare: string | null;
  readonly firstPeriod: string | null;
  readonly lastPeriod: string | null;
  readonly seatsFirst: string | null;
  readonly seatsLast: string | null;
  readonly activeFirst: string | null;
  readonly activeLast: string | null;
  readonly seatChange: string | null;
  readonly arrFirst: string | null;
  readonly arrLast: string | null;
  readonly arrChange: string | null;
  readonly pricePerSeatFirst: string | null;
  readonly pricePerSeatLast: string | null;
  readonly rows: readonly PackRuleEvidence[];
}

export interface PricingModelAnalysis {
  readonly version: string;
  readonly currency: string;
  readonly latest: string;
  readonly periods: readonly PricingPeriod[];
  /** Shares of the latest month's billed ARR, by model and untagged. */
  readonly latestShares: Readonly<Record<PricingModel | 'untagged', string>>;
  readonly untaggedLines: number;
  readonly unmatchedTags: readonly PackRuleEvidence[];
  readonly unrecognisedTags: readonly PackRuleEvidence[];
  readonly mismatchedLines: readonly MismatchedLine[];
  readonly seatTrends: readonly SeatTrend[];
  /** The latest month's per-seat tag rows, for citing the exposure. */
  readonly latestPerSeatRows: readonly PackRuleEvidence[];
  readonly thresholds: typeof SAAS_PRICING_THRESHOLDS;
  readonly conventions: readonly string[];
}

/**
 * The pricing-model decomposition and seat trends over the billing import, the tags and the seat counts. Null when
 * there is no billing to decompose (no lines, or lines in more than one currency) or no tag at all.
 */
export function pricingModelAnalysis(evidence: readonly PackRuleEvidence[]): PricingModelAnalysis | null {
  const revenue = monthlyRevenue(evidence);
  const tags = evidence.filter((row) => row.evidenceType === SAAS_PRICING_EVIDENCE.TAG && text(row, 'line_id'));
  if (!revenue || tags.length === 0) return null;
  const { currency, latest } = revenue;
  const lines = evidence.filter((row) => row.evidenceType === INVOICE_LINE).flatMap((row) => spread(row, latest) ?? []);
  const lineIds = new Set(lines.map((line) => text(line.row, 'line_id')));
  const tagsOf = new Map<string, PackRuleEvidence[]>();
  for (const tag of tags) tagsOf.set(text(tag, 'line_id'), [...(tagsOf.get(text(tag, 'line_id')) ?? []), tag]);

  const models = new Map<string, Record<PricingModel, Decimal>>();
  const untagged = new Map<string, Decimal>();
  const taggedMonths = new Set<string>();
  const customerModels = new Map<string, Map<string, Record<PricingModel, Decimal>>>();
  const perSeatRows = new Map<string, PackRuleEvidence[]>();
  const mismatched: MismatchedLine[] = [];
  const unrecognised: PackRuleEvidence[] = [];
  let untaggedLines = 0;
  for (const line of lines) {
    const lineTags = tagsOf.get(text(line.row, 'line_id')) ?? [];
    if (lineTags.length === 0) untaggedLines += 1;
    let taggedTotal = new D(0);
    for (const tag of lineTags) {
      const model = text(tag, 'pricing_model').toLowerCase();
      const amount = parseDecimal(tag.canonical['amount']) ?? line.amount;
      taggedTotal = taggedTotal.plus(amount);
      if (!isModel(model)) unrecognised.push(tag);
      for (const month of line.months) {
        taggedMonths.add(month);
        const share = amount.div(line.span);
        if (!isModel(model)) {
          untagged.set(month, (untagged.get(month) ?? new D(0)).plus(share));
          continue;
        }
        const bucket = models.get(month) ?? zeroes();
        bucket[model] = bucket[model].plus(share);
        models.set(month, bucket);
        const byCustomer = customerModels.get(month) ?? new Map<string, Record<PricingModel, Decimal>>();
        const own = byCustomer.get(line.customer) ?? zeroes();
        own[model] = own[model].plus(share);
        byCustomer.set(line.customer, own);
        customerModels.set(month, byCustomer);
        if (model === 'per_seat' && month === latest) perSeatRows.set(line.customer, [...(perSeatRows.get(line.customer) ?? []), tag, line.row]);
      }
    }
    if (lineTags.length === 0) for (const month of line.months) untagged.set(month, (untagged.get(month) ?? new D(0)).plus(line.amount.div(line.span)));
    else if (!taggedTotal.eq(line.amount) && line.months.length > 0)
      mismatched.push({ lineId: text(line.row, 'line_id'), customer: line.customer, lineAmount: line.amount.toFixed(2), taggedAmount: taggedTotal.toFixed(2), months: line.months, rows: [...lineTags, line.row] });
  }

  const tolerance = new D(SAAS_PRICING_THRESHOLDS.reconciliationTolerance);
  const periods: PricingPeriod[] = revenue.months.map((month) => {
    const billed = revenue.total(month).times(12);
    const bucket = models.get(month) ?? zeroes();
    const loose = (untagged.get(month) ?? new D(0)).times(12);
    const byModel = Object.fromEntries(PRICING_MODELS.map((model) => [model, bucket[model].times(12)])) as Record<PricingModel, Decimal>;
    const composed = PRICING_MODELS.reduce((sum, model) => sum.plus(byModel[model]), loose);
    const difference = composed.minus(billed);
    const tagged = taggedMonths.has(month);
    return {
      month,
      billedArr: billed.toFixed(2),
      byModel: Object.fromEntries(PRICING_MODELS.map((model) => [model, byModel[model].toFixed(2)])) as Record<PricingModel, string>,
      untaggedArr: loose.toFixed(2),
      composedArr: composed.toFixed(2),
      difference: difference.toFixed(2),
      tagged,
      reconciles: !tagged || difference.abs().lte(billed.times(tolerance)),
    };
  });
  const last = periods.at(-1);
  const billedLatest = new D(last?.billedArr ?? 0);
  const shareOf = (value: string) => (billedLatest.gt(0) ? new D(value).div(billedLatest).toFixed(4) : '0.0000');
  const latestShares = {
    ...(Object.fromEntries(PRICING_MODELS.map((model) => [model, shareOf(last?.byModel[model] ?? '0')])) as Record<PricingModel, string>),
    untagged: shareOf(last?.untaggedArr ?? '0'),
  };

  return {
    version: SAAS_PRICING_VERSION,
    currency,
    latest,
    periods,
    latestShares,
    untaggedLines,
    unmatchedTags: tags.filter((tag) => !lineIds.has(text(tag, 'line_id'))),
    unrecognisedTags: unrecognised,
    mismatchedLines: mismatched,
    seatTrends: seatTrends(evidence, revenue, customerModels),
    latestPerSeatRows: [...perSeatRows.values()].flat(),
    thresholds: SAAS_PRICING_THRESHOLDS,
    conventions: SAAS_PRICING_CONVENTIONS,
  };
}

type Revenue = NonNullable<ReturnType<typeof monthlyRevenue>>;

/** Seat trends for the top customers the revenue-concentration check ranks, keyed to the billing import's identities. */
function seatTrends(evidence: readonly PackRuleEvidence[], revenue: Revenue, customerModels: ReadonlyMap<string, ReadonlyMap<string, Record<PricingModel, Decimal>>>): SeatTrend[] {
  const ranked = latestMonthRevenue(evidence)?.ranked ?? [];
  const top = ranked.slice(0, SAAS_PRICING_THRESHOLDS.topCustomers).map(([name]) => name);
  const idsOf = new Map<string, Set<string>>();
  for (const row of evidence.filter((entry) => entry.evidenceType === INVOICE_LINE)) {
    const id = text(row, 'customer_id');
    if (id) idsOf.set(nameOf(row), (idsOf.get(nameOf(row)) ?? new Set()).add(id));
  }
  const seats = evidence.filter((row) => row.evidenceType === SAAS_PRICING_EVIDENCE.SEATS && /^\d{4}-\d{2}$/.test(text(row, 'period').slice(0, 7)) && parseDecimal(row.canonical['seats_contracted']));
  const erosion = new D(SAAS_PRICING_THRESHOLDS.seatErosionShare);
  const flat = new D(1).minus(SAAS_PRICING_THRESHOLDS.arrFlatTolerance);
  return top.map((customer): SeatTrend => {
    const own = customerModels.get(revenue.latest)?.get(customer) ?? zeroes();
    const total = revenue.at(revenue.latest).get(customer)?.mrr ?? new D(0);
    const perSeatShare = total.gt(0) ? own.per_seat.div(total).toFixed(4) : null;
    const ids = idsOf.get(customer) ?? new Set<string>();
    const rows = seats
      .filter((row) => ids.has(text(row, 'customer_id')) || text(row, 'customer_id') === customer || text(row, 'customer_name') === customer)
      .sort((a, b) => text(a, 'period').localeCompare(text(b, 'period')));
    const empty = { perSeatShare, firstPeriod: null, lastPeriod: null, seatsFirst: null, seatsLast: null, activeFirst: null, activeLast: null, seatChange: null, arrFirst: null, arrLast: null, arrChange: null, pricePerSeatFirst: null, pricePerSeatLast: null, rows: [] };
    const first = rows[0];
    const lastRow = rows.at(-1);
    if (!first || !lastRow || first === lastRow) return { customer, status: 'NO_SEATS', ...empty };
    const [from, to] = [text(first, 'period').slice(0, 7), text(lastRow, 'period').slice(0, 7)];
    const seatsFirst = parseDecimal(first.canonical['seats_contracted']) ?? new D(0);
    const seatsLast = parseDecimal(lastRow.canonical['seats_contracted']) ?? new D(0);
    const mrrFirst = revenue.at(from).get(customer)?.mrr ?? new D(0);
    const mrrLast = revenue.at(to).get(customer)?.mrr ?? new D(0);
    const seatChange = seatsFirst.gt(0) ? seatsLast.minus(seatsFirst).div(seatsFirst) : null;
    const arrChange = mrrFirst.gt(0) ? mrrLast.minus(mrrFirst).div(mrrFirst) : null;
    const perSeat = own.per_seat.gt(0);
    const eroding = perSeat && seatChange !== null && seatChange.lte(erosion.neg()) && mrrFirst.gt(0) && mrrLast.gte(mrrFirst.times(flat));
    const active = (row: PackRuleEvidence) => parseDecimal(row.canonical['seats_active'])?.toFixed(0) ?? null;
    const billingRows = [...(revenue.at(from).get(customer)?.rows ?? []), ...(revenue.at(to).get(customer)?.rows ?? [])];
    return {
      customer,
      status: eroding ? 'ERODING' : perSeat ? 'HOLDING' : 'NOT_PER_SEAT',
      perSeatShare,
      firstPeriod: from,
      lastPeriod: to,
      seatsFirst: seatsFirst.toFixed(0),
      seatsLast: seatsLast.toFixed(0),
      activeFirst: active(first),
      activeLast: active(lastRow),
      seatChange: seatChange?.toFixed(4) ?? null,
      arrFirst: mrrFirst.times(12).toFixed(2),
      arrLast: mrrLast.times(12).toFixed(2),
      arrChange: arrChange?.toFixed(4) ?? null,
      pricePerSeatFirst: seatsFirst.gt(0) ? mrrFirst.div(seatsFirst).toFixed(2) : null,
      pricePerSeatLast: seatsLast.gt(0) ? mrrLast.div(seatsLast).toFixed(2) : null,
      rows: [first, lastRow, ...billingRows],
    };
  });
}

const READS = [INVOICE_LINE, ...SAAS_PRICING_EVIDENCE_TYPES];

/** 1. Reconciliation: the stated ARR composition must add up to billed ARR in every month that has tags. */
export const SAAS_PRICING_RECONCILIATION: PackRule = {
  id: 'saas-pricing-reconciliation',
  version: '1',
  evidenceTypes: READS,
  detect: ({ evidence }) => {
    const analysis = pricingModelAnalysis(evidence);
    if (!analysis) return [];
    const off = analysis.periods.filter((period) => !period.reconciles);
    const [first] = off;
    const lastOff = off.at(-1);
    if (!first || !lastOff) return [];
    const { currency } = analysis;
    const worst = off.reduce((max, period) => D.max(max, new D(period.difference).abs().div(new D(period.billedArr).gt(0) ? period.billedArr : 1)), new D(0));
    const lines = analysis.mismatchedLines.filter((line) => line.months.some((month) => off.some((period) => period.month === month)));
    const periodText = off
      .slice(0, 6)
      .map((period) => {
        const difference = new D(period.difference);
        return `${monthName(period.month)}: the tags compose ${money(currency, new D(period.composedArr))} of ARR against ${money(currency, new D(period.billedArr))} billed (${money(currency, difference.abs())} ${difference.gt(0) ? 'over' : 'short'})`;
      })
      .join('; ');
    const lineText = lines
      .slice(0, 5)
      .map((line) => `line ${line.lineId} (${line.customer}) is tagged ${money(currency, new D(line.taggedAmount))} against its ${money(currency, new D(line.lineAmount))}`)
      .join('; ');
    return [
      {
        key: `reconciliation:${first.month}..${lastOff.month}`,
        domain: 'FINANCIAL',
        title: 'Stated ARR composition does not reconcile to billed ARR',
        description:
          `The pricing-model tags do not add up to the billed ARR the billed-ARR check reads in ${off.length === 1 ? monthName(first.month) : `${off.length} months, ${monthName(first.month)} to ${monthName(lastOff.month)}`}. ${periodText}.` +
          (lineText ? ` Lines whose tags do not sum to the line: ${lineText}.` : '') +
          ' The stated ARR composition is unsupported by the billing evidence until the tags are corrected against their invoices or contracts.',
        severity: worst.gte('0.05') ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'An ARR composition that does not reconcile to billing cannot carry a per-model multiple or a durability assumption; the reviewer prices the gap or asks for corrected tags.',
        evidenceIds: cited(lines.flatMap((line) => line.rows)),
      },
    ];
  },
};

/** 2. Exposure: per-seat ARR at or above the pack's share of the latest month, stated with the computed share (informational). */
export const SAAS_PRICING_EXPOSURE: PackRule = {
  id: 'saas-pricing-exposure',
  version: '1',
  evidenceTypes: READS,
  detect: ({ evidence }) => {
    const analysis = pricingModelAnalysis(evidence);
    const last = analysis?.periods.at(-1);
    if (!analysis || !last || !last.tagged) return [];
    const share = new D(analysis.latestShares.per_seat);
    if (share.lt(SAAS_PRICING_THRESHOLDS.perSeatExposureShare)) return [];
    const { currency } = analysis;
    const others = PRICING_MODELS.filter((model) => model !== 'per_seat' && new D(analysis.latestShares[model]).gt(0))
      .map((model) => `${PRICING_MODEL_LABELS[model].toLowerCase()} ${percent(new D(analysis.latestShares[model]))}`)
      .join(', ');
    const untagged = new D(analysis.latestShares.untagged);
    return [
      {
        key: `exposure:${analysis.latest}`,
        domain: 'COMMERCIAL',
        title: 'Per-seat share of ARR',
        description:
          `Per-seat pricing carries ${percent(share)} of ARR at ${monthName(analysis.latest)}: ${money(currency, new D(last.byModel.per_seat))} of ${money(currency, new D(last.billedArr))} billed ARR.` +
          (others ? ` The rest: ${others}.` : '') +
          (untagged.gt(0) ? ` ${percent(untagged)} is untagged: no invoice or contract states its pricing model, and none is inferred.` : '') +
          ' Per-seat ARR moves with the customer’s headcount and agent mix; this is exposure, not a finding of erosion.',
        severity: 'LOW',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'Exposure stated with its computed share; a drag needs the seat-erosion evidence.',
        evidenceIds: cited(analysis.latestPerSeatRows),
      },
    ];
  },
};

/** 3. Seat erosion: at a top customer, contracted seats falling beyond the pack's threshold while ARR holds on price. */
export const SAAS_SEAT_EROSION: PackRule = {
  id: 'saas-seat-erosion',
  version: '1',
  evidenceTypes: READS,
  detect: ({ evidence }) => {
    const analysis = pricingModelAnalysis(evidence);
    if (!analysis) return [];
    const { currency } = analysis;
    return analysis.seatTrends
      .filter((trend) => trend.status === 'ERODING')
      .map((trend) => {
        const [seatChange, arrChange] = [new D(trend.seatChange ?? 0), new D(trend.arrChange ?? 0)];
        const active = trend.activeFirst && trend.activeLast ? ` (active seats ${trend.activeFirst} → ${trend.activeLast})` : '';
        return {
          key: `seat-erosion:${trend.customer}:${trend.firstPeriod}..${trend.lastPeriod}`,
          domain: 'COMMERCIAL' as const,
          title: `ARR held up by price on a shrinking seat base: ${trend.customer}`,
          description:
            `${trend.customer}, a top customer by ${monthName(analysis.latest)} revenue, went from ${trend.seatsFirst} contracted seats in ${monthName(trend.firstPeriod ?? '')} to ${trend.seatsLast} in ${monthName(trend.lastPeriod ?? '')} (${percent(seatChange)})${active}, ` +
            `while its ARR went from ${money(currency, new D(trend.arrFirst ?? 0))} to ${money(currency, new D(trend.arrLast ?? 0))} (${arrChange.gte(0) ? '+' : ''}${percent(arrChange)}): ` +
            `price per seat rose from ${currency} ${new D(trend.pricePerSeatFirst ?? 0).toFixed(2)} to ${currency} ${new D(trend.pricePerSeatLast ?? 0).toFixed(2)} a month. ` +
            'The ARR holds because of price, not seats; a further fall in seats, or a customer that resists the next rise, takes it down.',
          severity: seatChange.lte('-0.3') ? ('HIGH' as const) : ('MEDIUM' as const),
          confidence: 'HIGH' as const,
          direction: -1 as const,
          directionRationale: 'Per-seat ARR held by price rises on a shrinking seat base is less durable than its level suggests; the reviewer prices it into the retention and growth assumptions.',
          evidenceIds: cited(trend.rows),
        };
      });
  },
};

export const SAAS_PRICING_RULES: readonly PackRule[] = [SAAS_PRICING_RECONCILIATION, SAAS_PRICING_EXPOSURE, SAAS_SEAT_EROSION];
