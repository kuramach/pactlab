import { D } from '../../metrics/decimal';
import { MAX_CITED, type PackRule, type PackRuleEvidence, type PackRuleProposal } from '../rule-types';
import { grouped, pct } from './shared';

/**
 * The build-to-rent lens of the multifamily pack (T-241, lens `multifamily.build-to-rent`, ADR 0084): a community of
 * detached homes or townhomes on platted lots, possibly phased, forward-sold or still leasing up. It reads the
 * community home by home — the register, per-home expense lines, the pro forma by phase and the forward purchase or
 * builder JV terms, each imported through a mapping a person confirms — and tests the pro forma's value and costs and
 * the takeout's assumptions against them. Deterministic, decimal-only; each finding a DRAFT a person decides. The pack
 * never values the builder's credit beyond what the documents state.
 */
export const MULTIFAMILY_BTR_VERSION = 'multifamily-btr-1';

export const MULTIFAMILY_BTR_EVIDENCE = {
  HOME: 'multifamily.btr_home',
  EXPENSE: 'multifamily.btr_expense',
  COMMITMENT: 'multifamily.forward_commitment',
  PRO_FORMA: 'multifamily.btr_proforma',
} as const;
export const MULTIFAMILY_BTR_EVIDENCE_TYPES = Object.values(MULTIFAMILY_BTR_EVIDENCE);

/**
 * The lens's thresholds, versioned with the pack beside the multifamily history thresholds (`history-rules.ts`).
 * A figure the pro forma or the commitment states (an assumed occupancy, an absorption rate) replaces its default.
 */
export const MULTIFAMILY_BTR_THRESHOLDS = {
  /** Value on unstabilised phases at or above this share of the pro forma's total is a finding. */
  unstabilisedMateriality: '0.05',
  /** …and HIGH at or above this share. */
  unstabilisedHigh: '0.25',
  /** The occupancy a stabilised phase value assumes when the pro forma states none. */
  defaultStabilisedOccupancy: '0.95',
  /** A phase counts as stabilised when every home is built and leased within this many points of the assumed occupancy. */
  stabilisedOccupancyTolerance: '0.03',
  /** Homes leased below the takeout schedule's count by more than this share of it is absorption trailing. */
  absorptionTolerance: '0.10',
  /** The pro forma's per-home operating cost below the history's by this share or more is understated. */
  expenseTolerance: '0.15',
  /** The expense history read: the latest months, at most this many… */
  expenseWindowMonths: 12,
  /** …and at least this many before anything is compared. */
  minExpenseMonths: 3,
} as const;

export const MULTIFAMILY_BTR_CONVENTIONS = [
  'The register date is the latest as-of date in the home register; a home is built when its status is complete, and leased when its lease status is leased and its lease has started by the register date.',
  'A phase valued at stabilised occupancy is stabilised when every home the pro forma counts is built and the leased share is within the stated tolerance of the occupancy the value assumes (the pro forma’s, else the pack’s default).',
  'Absorption: homes leased ÷ homes delivered per phase, by month from the register’s lease starts and delivery dates, against the takeout schedule: the assumed homes a month × whole months since the phase’s first delivery, never more than the homes delivered.',
  'Per-home cost: the expense lines of the latest months (twelve at most), annualised over the home-months of homes delivered in those months, against the pro forma’s per-home operating cost weighted by its homes.',
  'Forward commitments are the agreements’ terms as imported; a takeout is conditional while its conditions are not stated as met or its phase’s homes are not all built.',
];

type Decimal = InstanceType<typeof D>;

const text = (row: PackRuleEvidence, name: string) => (row.canonical[name] ?? '').trim();
const code = (row: PackRuleEvidence, name: string) => text(row, name).toLowerCase().replace(/[\s-]+/g, '_');
const decimal = (row: PackRuleEvidence, name: string): Decimal | null => {
  const value = text(row, name).replaceAll(',', '');
  return /^-?\d+(\.\d+)?$/.test(value) ? new D(value) : null;
};
const dateOf = (row: PackRuleEvidence, name: string) => (/^\d{4}-\d{2}-\d{2}/.test(text(row, name)) ? text(row, name).slice(0, 10) : null);
const share = (row: PackRuleEvidence, name: string) => decimal(row, name)?.div(100) ?? null;
const cited = (ids: readonly string[]) => [...new Set(ids)].slice(0, MAX_CITED);
const byPhase = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
/** Whole calendar months from one date's month to another's. */
const monthsFrom = (from: string, to: string) => Math.max(0, (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)));

export interface BtrHome {
  readonly id: string;
  readonly evidenceId: string;
  readonly phase: string;
  readonly buildStatus: string;
  readonly deliveredOn: string | null;
  readonly leaseStatus: string;
  readonly rent: Decimal | null;
  readonly leaseStart: string | null;
  readonly leaseEnd: string | null;
  readonly asOf: string | null;
}

export interface BtrProForma {
  readonly phase: string;
  readonly evidenceId: string;
  readonly homes: Decimal;
  readonly valueBasis: string;
  readonly stabilisedOccupancy: Decimal | null;
  readonly value: Decimal;
  readonly opexPerHome: Decimal;
  readonly turnPerHome: Decimal | null;
  readonly scatteredPerHome: Decimal | null;
}

export interface ForwardCommitment {
  readonly id: string;
  readonly evidenceId: string;
  readonly kind: string | null;
  readonly builder: string;
  readonly forwardBuyer: string | null;
  readonly phase: string;
  readonly homes: Decimal;
  readonly scheduledDelivery: string | null;
  readonly takeoutPrice: Decimal | null;
  readonly priceBasis: string | null;
  readonly takeoutOccupancy: Decimal | null;
  readonly absorptionPerMonth: Decimal | null;
  readonly completionGuarantee: string | null;
  readonly conditions: string | null;
  readonly conditionsMet: string | null;
}

export interface BtrExpense {
  readonly id: string;
  readonly evidenceId: string;
  readonly month: string;
  readonly homeId: string | null;
  readonly category: string;
  readonly amount: Decimal;
}

export interface BtrRows {
  readonly homes: BtrHome[];
  readonly proForma: BtrProForma[];
  readonly commitments: ForwardCommitment[];
  readonly expenses: BtrExpense[];
  /** The latest as-of date in the home register; null without one. */
  readonly asOf: string | null;
}

/** The register, pro forma, commitments and expense lines as imported; malformed rows (no id, no phase, no amount) are left out, never guessed. */
export function btrRows(evidence: readonly PackRuleEvidence[]): BtrRows {
  const homes: BtrHome[] = [];
  const proForma: BtrProForma[] = [];
  const commitments: ForwardCommitment[] = [];
  const expenses: BtrExpense[] = [];
  for (const row of evidence) {
    if (row.evidenceType === MULTIFAMILY_BTR_EVIDENCE.HOME && text(row, 'home_id') && text(row, 'phase')) {
      homes.push({
        id: text(row, 'home_id'),
        evidenceId: row.id,
        phase: text(row, 'phase'),
        buildStatus: code(row, 'build_status'),
        deliveredOn: dateOf(row, 'delivered_on'),
        leaseStatus: code(row, 'lease_status'),
        rent: decimal(row, 'monthly_rent'),
        leaseStart: dateOf(row, 'lease_start'),
        leaseEnd: dateOf(row, 'lease_end'),
        asOf: dateOf(row, 'as_of'),
      });
    } else if (row.evidenceType === MULTIFAMILY_BTR_EVIDENCE.PRO_FORMA && text(row, 'phase') && decimal(row, 'phase_value') && decimal(row, 'homes')) {
      proForma.push({
        phase: text(row, 'phase'),
        evidenceId: row.id,
        homes: decimal(row, 'homes') as Decimal,
        valueBasis: code(row, 'value_basis'),
        stabilisedOccupancy: share(row, 'stabilised_occupancy_pct'),
        value: decimal(row, 'phase_value') as Decimal,
        opexPerHome: decimal(row, 'opex_per_home') ?? new D(0),
        turnPerHome: decimal(row, 'turn_cost_per_home'),
        scatteredPerHome: decimal(row, 'scattered_maintenance_per_home'),
      });
    } else if (row.evidenceType === MULTIFAMILY_BTR_EVIDENCE.COMMITMENT && text(row, 'commitment_id') && text(row, 'phase') && text(row, 'builder')) {
      commitments.push({
        id: text(row, 'commitment_id'),
        evidenceId: row.id,
        kind: code(row, 'kind') || null,
        builder: text(row, 'builder'),
        forwardBuyer: text(row, 'forward_buyer') || null,
        phase: text(row, 'phase'),
        homes: decimal(row, 'homes') ?? new D(0),
        scheduledDelivery: dateOf(row, 'scheduled_delivery'),
        takeoutPrice: decimal(row, 'takeout_price'),
        priceBasis: text(row, 'price_basis') || null,
        takeoutOccupancy: share(row, 'takeout_occupancy_pct'),
        absorptionPerMonth: decimal(row, 'takeout_absorption_per_month'),
        completionGuarantee: text(row, 'completion_guarantee') || null,
        conditions: text(row, 'conditions') || null,
        conditionsMet: code(row, 'conditions_met') || null,
      });
    } else if (row.evidenceType === MULTIFAMILY_BTR_EVIDENCE.EXPENSE && text(row, 'line_id') && dateOf(row, 'month') && decimal(row, 'amount')) {
      expenses.push({
        id: text(row, 'line_id'),
        evidenceId: row.id,
        month: (dateOf(row, 'month') as string).slice(0, 7),
        homeId: text(row, 'home_id') || null,
        category: code(row, 'category'),
        amount: decimal(row, 'amount') as Decimal,
      });
    }
  }
  const asOf = homes.reduce<string | null>((latest, home) => (home.asOf && (!latest || home.asOf > latest) ? home.asOf : latest), null);
  return {
    homes: homes.sort((a, b) => byPhase(a.phase, b.phase) || byPhase(a.id, b.id)),
    proForma: proForma.sort((a, b) => byPhase(a.phase, b.phase)),
    commitments: commitments.sort((a, b) => byPhase(a.phase, b.phase) || a.id.localeCompare(b.id)),
    expenses: expenses.sort((a, b) => a.month.localeCompare(b.month) || a.id.localeCompare(b.id)),
    asOf,
  };
}

const built = (home: BtrHome) => home.buildStatus === 'complete';
const deliveredBy = (home: BtrHome, date: string) => built(home) && (!home.deliveredOn || home.deliveredOn <= date);
const leasedBy = (home: BtrHome, date: string) => home.leaseStatus === 'leased' && deliveredBy(home, date) && (!home.leaseStart || home.leaseStart <= date);

export interface PhaseStatus {
  readonly phase: string;
  /** Homes the pro forma counts (the register's when it names more). */
  readonly homes: number;
  readonly built: number;
  readonly underConstruction: number;
  readonly platted: number;
  readonly leased: number;
  readonly assumedOccupancy: Decimal;
  readonly stabilised: boolean;
  readonly proForma: BtrProForma;
  readonly homeRows: readonly BtrHome[];
}

/** Each phase the pro forma values at stabilised occupancy, read against the register at its date. */
export function stabilisation(rows: BtrRows): PhaseStatus[] {
  const asOf = rows.asOf;
  if (!asOf) return [];
  const tolerance = new D(MULTIFAMILY_BTR_THRESHOLDS.stabilisedOccupancyTolerance);
  return rows.proForma
    .filter((phase) => phase.valueBasis === 'stabilised')
    .map((phase) => {
      const homeRows = rows.homes.filter((home) => home.phase === phase.phase);
      const homes = Math.max(Number(phase.homes.toFixed(0)), homeRows.length);
      const builtCount = homeRows.filter((home) => deliveredBy(home, asOf)).length;
      const leased = homeRows.filter((home) => leasedBy(home, asOf)).length;
      const assumedOccupancy = phase.stabilisedOccupancy ?? new D(MULTIFAMILY_BTR_THRESHOLDS.defaultStabilisedOccupancy);
      const occupancy = homes ? new D(leased).div(homes) : new D(0);
      return {
        phase: phase.phase,
        homes,
        built: builtCount,
        underConstruction: homeRows.filter((home) => home.buildStatus === 'under_construction').length,
        platted: homes - builtCount - homeRows.filter((home) => home.buildStatus === 'under_construction').length,
        leased,
        assumedOccupancy,
        stabilised: homes > 0 && builtCount >= homes && occupancy.gte(assumedOccupancy.minus(tolerance)),
        proForma: phase,
        homeRows,
      };
    });
}

const describePhase = (status: PhaseStatus) =>
  status.built < status.homes
    ? `${status.phase} — ${status.built} of ${status.homes} homes built (${[status.underConstruction ? `${status.underConstruction} under construction` : '', status.platted ? `${status.platted} platted only` : ''].filter(Boolean).join(', ')}), ${status.leased} leased`
    : `${status.phase} — all ${status.homes} homes built, ${status.leased} leased (${pct(new D(status.leased).div(status.homes))}) against the ${pct(status.assumedOccupancy)} the value assumes`;

/** Valuation that assumes stabilised occupancy on phases not yet built or leased: the unstabilised share of value stated. */
export const MULTIFAMILY_BTR_UNSTABILISED_VALUE: PackRule = {
  id: 'multifamily-btr-unstabilised-value',
  version: '1',
  evidenceTypes: [MULTIFAMILY_BTR_EVIDENCE.HOME, MULTIFAMILY_BTR_EVIDENCE.PRO_FORMA],
  detect: ({ evidence }) => {
    const rows = btrRows(evidence);
    if (rows.homes.length === 0 || rows.proForma.length === 0 || !rows.asOf) return [];
    const total = rows.proForma.reduce((sum, phase) => sum.plus(phase.value), new D(0));
    const unstabilised = stabilisation(rows).filter((status) => !status.stabilised);
    if (!total.gt(0) || unstabilised.length === 0) return [];
    const value = unstabilised.reduce((sum, status) => sum.plus(status.proForma.value), new D(0));
    const ratio = value.div(total);
    if (ratio.lt(MULTIFAMILY_BTR_THRESHOLDS.unstabilisedMateriality)) return [];
    const phases = unstabilised.map((status) => status.phase);
    return [
      {
        key: `unstabilised:${phases.join('|')}`,
        domain: 'FINANCIAL',
        title: `Build-to-rent: stabilised value on unbuilt or unleased phases (${pct(ratio)} of value)`,
        description: `At the register date (${rows.asOf}) the pro forma values ${plural(unstabilised.length, 'phase')} at stabilised occupancy that ${unstabilised.length === 1 ? 'is' : 'are'} not stabilised: ${unstabilised.map(describePhase).join('; ')}. Their value, ${grouped(value)} of the pro forma's ${grouped(total)} in the deal's currency, is ${pct(ratio)} of the total: value not yet earned by built, leased homes. The check drafts at ${pct(new D(MULTIFAMILY_BTR_THRESHOLDS.unstabilisedMateriality))} of value; value those phases as is, or on the evidence of their lease-up.`,
        severity: ratio.gte(MULTIFAMILY_BTR_THRESHOLDS.unstabilisedHigh) ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        evidenceIds: cited([
          ...unstabilised.map((status) => status.proForma.evidenceId),
          ...unstabilised.flatMap((status) => status.homeRows.filter((home) => !leasedBy(home, rows.asOf as string)).map((home) => home.evidenceId)),
        ]),
      },
    ];
  },
};

export interface AbsorptionPeriod {
  readonly month: string;
  readonly delivered: number;
  readonly leased: number;
  readonly scheduled: number;
}

export interface PhaseAbsorption {
  readonly phase: string;
  readonly commitment: ForwardCommitment;
  readonly firstDelivery: string;
  readonly months: number;
  readonly delivered: number;
  readonly leased: number;
  /** Homes the takeout schedule has leased by the register date. */
  readonly scheduled: number;
  readonly trailing: boolean;
  readonly periods: readonly AbsorptionPeriod[];
  readonly homeRows: readonly BtrHome[];
}

/** Absorption per delivered phase against the takeout's schedule, month by month from the register. */
export function absorption(rows: BtrRows): PhaseAbsorption[] {
  const asOf = rows.asOf;
  if (!asOf) return [];
  const tolerance = new D(1).minus(MULTIFAMILY_BTR_THRESHOLDS.absorptionTolerance);
  const phases = [...new Set(rows.homes.map((home) => home.phase))].sort(byPhase);
  return phases.flatMap((phase) => {
    const commitment = rows.commitments.find((row) => row.phase === phase && row.absorptionPerMonth?.gt(0));
    const homeRows = rows.homes.filter((home) => home.phase === phase);
    const deliveries = homeRows.filter((home) => deliveredBy(home, asOf) && home.deliveredOn).map((home) => home.deliveredOn as string).sort();
    const firstDelivery = deliveries[0];
    if (!commitment?.absorptionPerMonth || !firstDelivery) return [];
    const rate = commitment.absorptionPerMonth;
    const scheduledBy = (date: string, delivered: number) => Math.min(delivered, Number(rate.times(monthsFrom(firstDelivery, date)).toFixed(0, D.ROUND_DOWN)));
    const periods: AbsorptionPeriod[] = [];
    for (let step = 0; step <= monthsFrom(firstDelivery, asOf); step += 1) {
      const end = monthEnd(Number(firstDelivery.slice(0, 4)), Number(firstDelivery.slice(5, 7)) + step);
      const date = end > asOf ? asOf : end;
      const delivered = homeRows.filter((home) => deliveredBy(home, date)).length;
      periods.push({ month: date.slice(0, 7), delivered, leased: homeRows.filter((home) => leasedBy(home, date)).length, scheduled: scheduledBy(date, delivered) });
    }
    const delivered = homeRows.filter((home) => deliveredBy(home, asOf)).length;
    const leased = homeRows.filter((home) => leasedBy(home, asOf)).length;
    const scheduled = scheduledBy(asOf, delivered);
    const months = monthsFrom(firstDelivery, asOf);
    return [{ phase, commitment, firstDelivery, months, delivered, leased, scheduled, trailing: months > 0 && new D(leased).lt(tolerance.times(scheduled)), periods, homeRows }];
  });
}

const RECENT_PERIODS = 12;

/** Absorption trailing the schedule the takeout price rests on, per delivered phase. */
export const MULTIFAMILY_BTR_ABSORPTION: PackRule = {
  id: 'multifamily-btr-absorption',
  version: '1',
  evidenceTypes: [MULTIFAMILY_BTR_EVIDENCE.HOME, MULTIFAMILY_BTR_EVIDENCE.COMMITMENT],
  detect: ({ evidence }) => {
    const rows = btrRows(evidence);
    const trailing = absorption(rows).filter((phase) => phase.trailing);
    if (trailing.length === 0) return [];
    const phases = trailing.map((phase) => phase.phase);
    const detail = trailing
      .map(
        (phase) =>
          `${phase.phase}: ${phase.leased} of ${phase.delivered} delivered homes leased (${pct(new D(phase.leased).div(phase.delivered))}) ${plural(phase.months, 'month')} after its first delivery on ${phase.firstDelivery}; the takeout under ${phase.commitment.id} assumes ${phase.commitment.absorptionPerMonth?.toString()} a month, ${phase.scheduled} by now${phase.commitment.takeoutOccupancy ? ` toward the ${pct(phase.commitment.takeoutOccupancy)} occupancy its price assumes` : ''}. Leased against the schedule by month: ${phase.periods
            .slice(-RECENT_PERIODS)
            .map((period) => `${period.month} ${period.leased} of ${period.scheduled}`)
            .join(', ')}`,
      )
      .join('. ');
    return [
      {
        key: `absorption:${phases.join('|')}`,
        domain: 'OPERATIONAL',
        title: `Build-to-rent: absorption trailing the takeout schedule (${phases.join(', ')})`,
        description: `${detail}. Leasing trails the schedule by more than ${pct(new D(MULTIFAMILY_BTR_THRESHOLDS.absorptionTolerance))}: the takeout price and the timing it rests on assume homes leased faster than the register shows.`,
        severity: 'HIGH',
        confidence: 'HIGH',
        direction: -1,
        evidenceIds: cited([
          ...trailing.map((phase) => phase.commitment.evidenceId),
          ...trailing.flatMap((phase) => phase.homeRows.filter((home) => deliveredBy(home, rows.asOf as string) && !leasedBy(home, rows.asOf as string)).map((home) => home.evidenceId)),
        ]),
      },
    ];
  },
};

export interface ExpenseRealism {
  readonly months: readonly string[];
  readonly homeMonths: number;
  readonly actualPerHome: Decimal;
  readonly byCategory: ReadonlyMap<string, Decimal>;
  readonly proFormaPerHome: Decimal;
  readonly proFormaPerHomeLines: boolean;
  readonly understated: boolean;
  readonly linesMissing: boolean;
  readonly lines: readonly BtrExpense[];
}

/** Per-home operating cost from the expense history against the pro forma's, annualised over delivered home-months. */
export function expenseRealism(rows: BtrRows): ExpenseRealism | null {
  const months = [...new Set(rows.expenses.map((line) => line.month))].sort().slice(-MULTIFAMILY_BTR_THRESHOLDS.expenseWindowMonths);
  const pfHomes = rows.proForma.reduce((sum, phase) => sum.plus(phase.homes), new D(0));
  if (months.length < MULTIFAMILY_BTR_THRESHOLDS.minExpenseMonths || !pfHomes.gt(0)) return null;
  const homeMonths = months.reduce((sum, month) => sum + rows.homes.filter((home) => deliveredBy(home, monthEnd(Number(month.slice(0, 4)), Number(month.slice(5, 7))))).length, 0);
  if (homeMonths === 0) return null;
  const lines = rows.expenses.filter((line) => months.includes(line.month));
  const annualised = (value: Decimal) => value.times(12).div(homeMonths);
  const byCategory = new Map<string, Decimal>();
  for (const line of lines) byCategory.set(line.category, (byCategory.get(line.category) ?? new D(0)).plus(line.amount));
  for (const [category, value] of byCategory) byCategory.set(category, annualised(value));
  const actualPerHome = annualised(lines.reduce((sum, line) => sum.plus(line.amount), new D(0)));
  const weighted = (pick: (phase: BtrProForma) => Decimal) => rows.proForma.reduce((sum, phase) => sum.plus(pick(phase).times(phase.homes)), new D(0)).div(pfHomes);
  const proFormaPerHome = weighted((phase) => phase.opexPerHome);
  const proFormaPerHomeLines = rows.proForma.some((phase) => phase.turnPerHome?.gt(0) || phase.scatteredPerHome?.gt(0));
  const perHomeActual = (byCategory.get('turn') ?? new D(0)).plus(byCategory.get('scattered_maintenance') ?? new D(0));
  const understated = proFormaPerHome.lt(actualPerHome.times(new D(1).minus(MULTIFAMILY_BTR_THRESHOLDS.expenseTolerance)));
  const linesMissing = !proFormaPerHomeLines && perHomeActual.gt(0);
  return { months, homeMonths, actualPerHome, byCategory, proFormaPerHome, proFormaPerHomeLines, understated, linesMissing, lines };
}

const CATEGORY_LABEL: Readonly<Record<string, string>> = {
  turn: 'turns',
  scattered_maintenance: 'scattered-site maintenance',
  hoa: 'HOA dues',
  repairs: 'repairs',
  utilities: 'utilities',
  management: 'management',
  other: 'other',
};

/** A BTR community underwritten at apartment-style per-unit costs: both per-home figures stated. */
export const MULTIFAMILY_BTR_EXPENSE_REALISM: PackRule = {
  id: 'multifamily-btr-expense-realism',
  version: '1',
  evidenceTypes: [MULTIFAMILY_BTR_EVIDENCE.EXPENSE, MULTIFAMILY_BTR_EVIDENCE.PRO_FORMA, MULTIFAMILY_BTR_EVIDENCE.HOME],
  detect: ({ evidence }) => {
    const rows = btrRows(evidence);
    const realism = expenseRealism(rows);
    if (!realism || (!realism.understated && !realism.linesMissing)) return [];
    const categories = [...realism.byCategory.entries()]
      .sort((a, b) => b[1].comparedTo(a[1]))
      .map(([category, value]) => `${CATEGORY_LABEL[category] ?? category} ${grouped(value)}`)
      .join(', ');
    const gap = realism.actualPerHome.gt(0) ? new D(1).minus(realism.proFormaPerHome.div(realism.actualPerHome)) : new D(0);
    return [
      {
        key: `expenses:${realism.months[0]}:${realism.months[realism.months.length - 1]}`,
        domain: 'FINANCIAL',
        title: 'Build-to-rent: pro forma per-home costs below the history',
        description: `The expense lines for ${realism.months[0]} to ${realism.months[realism.months.length - 1]} (${plural(realism.months.length, 'month')}, ${realism.homeMonths} home-months of delivered homes) run ${grouped(realism.actualPerHome)} a home a year in the deal's currency (${categories}). The pro forma underwrites ${grouped(realism.proFormaPerHome)} a home a year${realism.understated ? `, ${pct(gap)} below the history` : ''}${realism.linesMissing ? ', with no per-home turn or scattered-site maintenance line: apartment-style per-unit costs for homes on scattered lots' : ''}. Underwrite the costs per home from the history.`,
        severity: realism.understated && gap.gte('0.25') ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        evidenceIds: cited([...rows.proForma.map((phase) => phase.evidenceId), ...realism.lines.map((line) => line.evidenceId)]),
      },
    ];
  },
};

/** One builder delivering every phase: surfaced, never priced. */
export const MULTIFAMILY_BTR_BUILDER_CONCENTRATION: PackRule = {
  id: 'multifamily-btr-builder-concentration',
  version: '1',
  evidenceTypes: [MULTIFAMILY_BTR_EVIDENCE.COMMITMENT],
  detect: ({ evidence }) => {
    const { commitments } = btrRows(evidence);
    const phases = [...new Set(commitments.map((row) => row.phase))].sort(byPhase);
    const builders = [...new Set(commitments.map((row) => row.builder))];
    if (phases.length < 2 || builders.length !== 1) return [];
    const builder = builders[0] as string;
    const guarantees = [...new Set(commitments.map((row) => row.completionGuarantee).filter((value): value is string => Boolean(value)))];
    return [
      {
        key: `single-builder:${builder}`,
        domain: 'COMMERCIAL',
        title: `Build-to-rent: one builder delivers every phase (${builder})`,
        description: `${builder} delivers all ${plural(phases.length, 'phase')} (${phases.join(', ')}) under ${commitments.map((row) => row.id).join(', ')}. Completion guarantees as the agreements state them: ${guarantees.length ? guarantees.join('; ') : 'none stated'}. Delivery of every remaining home rests on this one builder.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'Builder concentration is surfaced against the completion guarantees as written; the pack never values the builder’s credit beyond what the documents state.',
        evidenceIds: cited(commitments.map((row) => row.evidenceId)),
      },
    ];
  },
};

const CONDITIONS_STATE: Readonly<Record<string, string>> = { yes: 'met', partial: 'partly met', no: 'not met' };

/** A takeout conditional on delivery milestones not yet met: priced as certain (−1), surfaced (0), or its conditions unevidenced (0, a gap). */
export const MULTIFAMILY_BTR_FORWARD_TAKEOUT: PackRule = {
  id: 'multifamily-btr-forward-takeout',
  version: '1',
  evidenceTypes: [MULTIFAMILY_BTR_EVIDENCE.COMMITMENT, MULTIFAMILY_BTR_EVIDENCE.HOME, MULTIFAMILY_BTR_EVIDENCE.PRO_FORMA],
  detect: ({ evidence }) => {
    const rows = btrRows(evidence);
    const asOf = rows.asOf;
    return rows.commitments.flatMap<PackRuleProposal>((commitment) => {
      const homes = rows.homes.filter((home) => home.phase === commitment.phase);
      const homesCount = Math.max(Number(commitment.homes.toFixed(0)), homes.length);
      const builtCount = asOf ? homes.filter((home) => deliveredBy(home, asOf)).length : 0;
      const proForma = rows.proForma.find((phase) => phase.phase === commitment.phase);
      if (!commitment.conditions) {
        return [
          {
            key: `conditions-unevidenced:${commitment.id}`,
            domain: 'LEGAL',
            title: `Build-to-rent: the takeout's conditions are not in the evidence (${commitment.id})`,
            description: `The forward commitment ${commitment.id} (${commitment.phase}${commitment.forwardBuyer ? `, ${commitment.forwardBuyer}` : ''}) states no conditions to the takeout. Missing evidence: the forward purchase agreement's conditions to closing, or its statement that there are none.`,
            severity: 'MEDIUM',
            confidence: 'HIGH',
            direction: 0,
            directionRationale: 'A gap: the conditions to the takeout are named missing evidence, never assumed satisfied and never a price term until the agreement says what they are.',
            evidenceIds: [commitment.evidenceId],
          },
        ];
      }
      const unmet = commitment.conditionsMet !== 'yes' || builtCount < homesCount;
      if (!unmet) return [];
      const status = `${builtCount} of ${homesCount} homes in ${commitment.phase} built at the register date${asOf ? ` (${asOf})` : ''}; the conditions are recorded as ${CONDITIONS_STATE[commitment.conditionsMet ?? ''] ?? 'not stated as met'}`;
      const terms = `${commitment.forwardBuyer ?? 'The forward buyer'} takes out ${commitment.phase}${commitment.takeoutPrice ? ` at ${grouped(commitment.takeoutPrice)} in the deal's currency` : ''}${commitment.scheduledDelivery ? `, delivery scheduled for ${commitment.scheduledDelivery}` : ''}, subject to: ${commitment.conditions}`;
      if (proForma?.valueBasis === 'forward_sale') {
        return [
          {
            key: `takeout-as-certain:${commitment.id}`,
            domain: 'FINANCIAL',
            title: `Build-to-rent: a conditional forward sale priced as certain (${commitment.id})`,
            description: `${terms}. ${status}. The pro forma values ${commitment.phase} at ${grouped(proForma.value)} on the forward sale, as if the takeout were certain. Value the phase on its own until the conditions are met, or price the risk they are not.`,
            severity: 'HIGH',
            confidence: 'HIGH',
            direction: -1,
            evidenceIds: cited([commitment.evidenceId, proForma.evidenceId, ...homes.filter((home) => !asOf || !deliveredBy(home, asOf)).map((home) => home.evidenceId)]),
          },
        ];
      }
      return [
        {
          key: `conditional-takeout:${commitment.id}`,
          domain: 'COMMERCIAL',
          title: `Build-to-rent: the takeout is conditional on milestones not yet met (${commitment.id})`,
          description: `${terms}. ${status}.`,
          severity: 'MEDIUM',
          confidence: 'HIGH',
          direction: 0,
          directionRationale: 'Surfaced: the pro forma does not value the phase on the takeout, so the conditional forward sale is a timing and certainty point, not a price term.',
          evidenceIds: cited([commitment.evidenceId, ...homes.filter((home) => !asOf || !deliveredBy(home, asOf)).map((home) => home.evidenceId)]),
        },
      ];
    });
  },
};

export const MULTIFAMILY_BTR_RULES: readonly PackRule[] = [
  MULTIFAMILY_BTR_UNSTABILISED_VALUE,
  MULTIFAMILY_BTR_ABSORPTION,
  MULTIFAMILY_BTR_EXPENSE_REALISM,
  MULTIFAMILY_BTR_BUILDER_CONCENTRATION,
  MULTIFAMILY_BTR_FORWARD_TAKEOUT,
];
