import type Decimal from 'decimal.js';
import { D, parseDecimal } from '../metrics/decimal';
import { FORENSIC_THRESHOLDS } from './checks';
import type { PeriodFigure } from './triangulation';
import { FORENSICS_VERSION, type ForensicCheck, type ForensicResult } from './types';

/**
 * Multifamily forensics over a property-management pull (T-201, ADR 0078 addendum): is the system of
 * record itself genuine? Deterministic, decimal-only for money, conventions and thresholds stated with
 * every result. A FLAG is a draft a person decides; a result never names a tenant (rule 7): it counts
 * units and leases, and cites the restricted records through the pact's lineage.
 */

/** Named thresholds. They change only with a version bump. */
export const PROPERTY_FORENSIC_THRESHOLDS = {
  /** A property added to the system this close to the pull, holding leases that started before it was added. */
  PROPERTY_RECENT_DAYS: 90,
  LEASES_BEFORE_PROPERTY_DAYS: 30,
  /** Leases entered this long after they started, in a batch of at least this many inside one window. */
  BACKDATE_DAYS: 60,
  BACKDATE_BATCH_MIN: 5,
  BACKDATE_WINDOW_DAYS: 14,
  /** An occupied unit on a lease this old with no payment in the last months. */
  NO_PAYMENT_MONTHS: 3,
  NO_PAYMENT_MIN_LEASE_DAYS: 60,
  /** Rent rises in the last window against the average of the same-length windows over the year before. */
  RENT_BUMP_WINDOW_DAYS: 90,
  RENT_BUMP_PRIOR_DAYS: 365,
  RENT_BUMP_MULTIPLE: '2',
  RENT_BUMP_MIN_SHARE: '0.2',
  /** The rent roll's monthly rent against the T-12's latest rental income; occupancy against the history. */
  RENT_ROLL_TOLERANCE: FORENSIC_THRESHOLDS.TRIANGULATION_TOLERANCE,
  OCCUPANCY_TOLERANCE_POINTS: '0.03',
} as const;

const T = PROPERTY_FORENSIC_THRESHOLDS;
const DAY_MS = 86_400_000;
const time = (iso: string) => Date.parse(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
const days = (a: number, b: number) => (b - a) / DAY_MS;
const pct = (value: Decimal) => value.times(100).toDecimalPlaces(1, D.ROUND_HALF_EVEN).toFixed(1);
const money = (value: string | null | undefined): Decimal => parseDecimal(value ?? '') ?? new D(0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function result(check: ForensicCheck, fields: Omit<ForensicResult, 'check' | 'version'>): ForensicResult {
  return { check, version: FORENSICS_VERSION, ...fields };
}

export interface PmProperty {
  readonly evidenceId: string;
  readonly ref: string;
  /** When the property was added to the system, ISO 8601, or null where the provider does not say. */
  readonly createdAt: string | null;
}
export interface PmLease {
  readonly evidenceId: string;
  readonly leaseRef: string;
  readonly unitRef: string | null;
  readonly propertyRef: string | null;
  readonly status: string | null;
  /** YYYY-MM-DD. */
  readonly start: string;
  /** When the lease was entered in the system, ISO 8601, or null. */
  readonly createdAt: string | null;
  readonly rent: string;
  readonly previousRent: string | null;
  readonly rentChangedOn: string | null;
}
export interface PmUnit {
  readonly evidenceId: string;
  readonly unitRef: string;
  readonly status: 'occupied' | 'vacant';
  readonly leaseRef: string | null;
  readonly inPlaceRent: string;
}
export interface PmLedgerEntry {
  readonly evidenceId: string;
  readonly leaseRef: string | null;
  readonly unitRef: string | null;
  readonly kind: string;
  /** YYYY-MM-DD. */
  readonly date: string;
  readonly amount: string;
}

/** a. A property added to the system shortly before the pull, already holding leases that started earlier. */
export function propertyAddedLateCheck(properties: readonly PmProperty[], leases: readonly PmLease[], pulledAt: Date): ForensicResult {
  const thresholds = { PROPERTY_RECENT_DAYS: String(T.PROPERTY_RECENT_DAYS), LEASES_BEFORE_PROPERTY_DAYS: String(T.LEASES_BEFORE_PROPERTY_DAYS) };
  const dated = properties.filter((p) => p.createdAt);
  if (dated.length === 0)
    return result('PROPERTY_ADDED_LATE', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'property-added-late', period: null, title: 'When properties were added is not available', detail: 'The system did not state when each property was added, so this cannot be checked.', figures: {}, thresholds, evidenceIds: [] });
  const flagged = dated.flatMap((p) => {
    const added = time(p.createdAt as string);
    if (days(added, pulledAt.getTime()) > T.PROPERTY_RECENT_DAYS) return [];
    const earlier = leases.filter((l) => l.propertyRef === p.ref && days(time(l.start), added) > T.LEASES_BEFORE_PROPERTY_DAYS);
    return earlier.length > 0 ? [{ property: p, earlier }] : [];
  });
  if (flagged.length === 0)
    return result('PROPERTY_ADDED_LATE', { outcome: 'PASS', direction: 0, key: 'property-added-late', period: null, title: 'No property was added just before the pull with earlier leases', detail: `${plural(dated.length, 'property', 'properties')} checked.`, figures: { properties: String(dated.length) }, thresholds, evidenceIds: [] });
  const leaseCount = flagged.reduce((n, f) => n + f.earlier.length, 0);
  const earliest = flagged.flatMap((f) => f.earlier.map((l) => l.start)).sort()[0] as string;
  const added = flagged.map((f) => (f.property.createdAt as string).slice(0, 10)).sort();
  return result('PROPERTY_ADDED_LATE', {
    outcome: 'FLAG',
    direction: -1,
    key: 'property-added-late',
    period: added.join(', '),
    title: `${plural(flagged.length, 'property', 'properties')} added to the system shortly before the sale`,
    detail: `${plural(flagged.length, 'property', 'properties')} entered the system on ${added.join(', ')}, within ${T.PROPERTY_RECENT_DAYS} days of the pull, already holding ${plural(leaseCount, 'lease')} that started as early as ${earliest}. A migration from another system does this honestly too: ask the seller for the prior system's records of these units.`,
    figures: { properties: String(flagged.length), leases: String(leaseCount), earliestLeaseStart: earliest },
    thresholds,
    evidenceIds: [...flagged.map((f) => f.property.evidenceId), ...flagged.flatMap((f) => f.earlier.map((l) => l.evidenceId))].slice(0, 25),
  });
}

/** b. Leases bulk-created long after their start dates: the largest batch inside one window. */
export function leaseBackdatingCheck(leases: readonly PmLease[]): ForensicResult {
  const thresholds = { BACKDATE_DAYS: String(T.BACKDATE_DAYS), BACKDATE_BATCH_MIN: String(T.BACKDATE_BATCH_MIN), BACKDATE_WINDOW_DAYS: String(T.BACKDATE_WINDOW_DAYS) };
  const dated = leases.filter((l) => l.createdAt);
  if (dated.length === 0)
    return result('LEASE_BACKDATING', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'lease-backdating', period: null, title: 'When leases were entered is not available', detail: 'The system did not state when each lease was entered.', figures: {}, thresholds, evidenceIds: [] });
  const late = dated.filter((l) => days(time(l.start), time(l.createdAt as string)) > T.BACKDATE_DAYS).sort((a, b) => time(a.createdAt as string) - time(b.createdAt as string));
  let best: PmLease[] = [];
  for (let i = 0, j = 0; i < late.length; i += 1) {
    while (days(time((late[j] as PmLease).createdAt as string), time((late[i] as PmLease).createdAt as string)) > T.BACKDATE_WINDOW_DAYS) j += 1;
    if (i - j + 1 > best.length) best = late.slice(j, i + 1);
  }
  if (best.length < T.BACKDATE_BATCH_MIN)
    return result('LEASE_BACKDATING', { outcome: 'PASS', direction: 0, key: 'lease-backdating', period: null, title: 'No batch of backdated leases', detail: `${plural(dated.length, 'lease')} checked; ${late.length} entered more than ${T.BACKDATE_DAYS} days after starting, never ${T.BACKDATE_BATCH_MIN} or more inside ${T.BACKDATE_WINDOW_DAYS} days.`, figures: { leases: String(dated.length), late: String(late.length) }, thresholds, evidenceIds: [] });
  const from = (best[0]?.createdAt as string).slice(0, 10);
  const to = (best.at(-1)?.createdAt as string).slice(0, 10);
  const starts = best.map((l) => l.start).sort();
  return result('LEASE_BACKDATING', {
    outcome: 'FLAG',
    direction: -1,
    key: 'lease-backdating',
    period: `${from} to ${to}`,
    title: `${plural(best.length, 'lease')} bulk-created with backdated start dates`,
    detail: `${plural(best.length, 'lease')} were entered between ${from} and ${to} with start dates from ${starts[0]} to ${starts.at(-1)}, each more than ${T.BACKDATE_DAYS} days before it was entered. Ask the seller for the signed leases and the move-in records behind them.`,
    figures: { leases: String(best.length), enteredFrom: from, enteredTo: to, earliestStart: starts[0] as string },
    thresholds,
    evidenceIds: best.map((l) => l.evidenceId).slice(0, 25),
  });
}

/** c. Units the system marks occupied, on an established lease, with no payment in the last months. */
export function occupiedNoPaymentsCheck(units: readonly PmUnit[], leases: readonly PmLease[], ledger: readonly PmLedgerEntry[], pulledAt: Date): ForensicResult {
  const thresholds = { NO_PAYMENT_MONTHS: String(T.NO_PAYMENT_MONTHS), NO_PAYMENT_MIN_LEASE_DAYS: String(T.NO_PAYMENT_MIN_LEASE_DAYS) };
  const pull = new Date(Date.UTC(pulledAt.getUTCFullYear(), pulledAt.getUTCMonth(), 1));
  const since = new Date(Date.UTC(pull.getUTCFullYear(), pull.getUTCMonth() - (T.NO_PAYMENT_MONTHS - 1), 1)).toISOString().slice(0, 10);
  const leaseOf = new Map(leases.map((l) => [l.leaseRef, l]));
  const paid = new Set(ledger.filter((e) => e.kind === 'PAYMENT' && e.date >= since && money(e.amount).gt(0)).map((e) => e.leaseRef ?? `unit:${e.unitRef}`));
  const occupied = units.filter((u) => u.status === 'occupied' && u.leaseRef);
  const established = occupied.filter((u) => {
    const lease = leaseOf.get(u.leaseRef as string);
    return lease && days(time(lease.start), pulledAt.getTime()) >= T.NO_PAYMENT_MIN_LEASE_DAYS;
  });
  if (ledger.length === 0 || established.length === 0)
    return result('OCCUPIED_NO_PAYMENTS', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'occupied-no-payments', period: null, title: 'No tenant ledger to compare', detail: 'The pull holds no ledger entries or no established occupied units.', figures: {}, thresholds, evidenceIds: [] });
  const silent = established.filter((u) => !paid.has(u.leaseRef as string) && !paid.has(`unit:${u.unitRef}`));
  const period = `${since.slice(0, 7)} to ${pulledAt.toISOString().slice(0, 7)}`;
  if (silent.length === 0)
    return result('OCCUPIED_NO_PAYMENTS', { outcome: 'PASS', direction: 0, key: 'occupied-no-payments', period, title: 'Every occupied unit recorded a payment', detail: `${plural(established.length, 'occupied unit')} checked over ${period}.`, figures: { occupied: String(established.length) }, thresholds, evidenceIds: [] });
  const rent = silent.reduce((sum, u) => sum.plus(money(u.inPlaceRent)), new D(0));
  return result('OCCUPIED_NO_PAYMENTS', {
    outcome: 'FLAG',
    direction: -1,
    key: 'occupied-no-payments',
    period,
    title: `${plural(silent.length, 'occupied unit')} with no payment in ${T.NO_PAYMENT_MONTHS} months`,
    detail: `The system marks ${plural(silent.length, 'unit')} occupied, on leases at least ${T.NO_PAYMENT_MIN_LEASE_DAYS} days old, with no payment in its tenant ledger over ${period}: ${rent.toFixed(2)} a month of in-place rent. Ask the seller whether these units are let, and to whom rent is paid.`,
    figures: { units: String(silent.length), occupied: String(established.length), monthlyRent: rent.toFixed(2) },
    thresholds,
    evidenceIds: silent.map((u) => u.evidenceId).slice(0, 25),
  });
}

/** d. Rent rises clustered just before the pull, against the same-length windows of the year before. */
export function rentBumpClusterCheck(leases: readonly PmLease[], pulledAt: Date): ForensicResult {
  const thresholds = { RENT_BUMP_WINDOW_DAYS: String(T.RENT_BUMP_WINDOW_DAYS), RENT_BUMP_PRIOR_DAYS: String(T.RENT_BUMP_PRIOR_DAYS), RENT_BUMP_MULTIPLE: T.RENT_BUMP_MULTIPLE, RENT_BUMP_MIN_SHARE: T.RENT_BUMP_MIN_SHARE };
  const active = leases.filter((l) => (l.status ?? 'ACTIVE') === 'ACTIVE');
  if (active.length === 0 || active.every((l) => !l.rentChangedOn))
    return result('RENT_BUMP_CLUSTER', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'rent-bump-cluster', period: null, title: 'No rent changes to compare', detail: 'The system states no rent changes on its active leases.', figures: {}, thresholds, evidenceIds: [] });
  const ago = (l: PmLease) => days(time(l.rentChangedOn as string), pulledAt.getTime());
  const rose = (l: PmLease) => l.rentChangedOn && l.previousRent && money(l.rent).gt(money(l.previousRent));
  const recent = active.filter((l) => rose(l) && ago(l) >= 0 && ago(l) <= T.RENT_BUMP_WINDOW_DAYS);
  const prior = active.filter((l) => rose(l) && ago(l) > T.RENT_BUMP_WINDOW_DAYS && ago(l) <= T.RENT_BUMP_PRIOR_DAYS);
  const windows = new D(T.RENT_BUMP_PRIOR_DAYS - T.RENT_BUMP_WINDOW_DAYS).dividedBy(T.RENT_BUMP_WINDOW_DAYS);
  const recentShare = new D(recent.length).dividedBy(active.length);
  const priorShare = new D(prior.length).dividedBy(active.length).dividedBy(windows);
  const from = new Date(pulledAt.getTime() - T.RENT_BUMP_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  const period = `${from} to ${pulledAt.toISOString().slice(0, 10)}`;
  const flagged = recentShare.gte(T.RENT_BUMP_MIN_SHARE) && recentShare.gte(priorShare.times(T.RENT_BUMP_MULTIPLE));
  const figures = { leases: String(active.length), recent: String(recent.length), recentShare: recentShare.toDecimalPlaces(4).toFixed(), priorWindowShare: priorShare.toDecimalPlaces(4).toFixed() };
  if (!flagged)
    return result('RENT_BUMP_CLUSTER', { outcome: 'PASS', direction: 0, key: 'rent-bump-cluster', period, title: 'Rent rises are spread through the year', detail: `${pct(recentShare)}% of active leases rose in the last ${T.RENT_BUMP_WINDOW_DAYS} days against ${pct(priorShare)}% in an average window of the year before.`, figures, thresholds, evidenceIds: [] });
  const average = recent.reduce((sum, l) => sum.plus(money(l.rent).dividedBy(money(l.previousRent)).minus(1)), new D(0)).dividedBy(recent.length);
  return result('RENT_BUMP_CLUSTER', {
    outcome: 'FLAG',
    direction: -1,
    key: 'rent-bump-cluster',
    period,
    title: `Rent rises clustered just before the sale: ${pct(recentShare)}% of leases in ${T.RENT_BUMP_WINDOW_DAYS} days`,
    detail: `${plural(recent.length, 'active lease')} (${pct(recentShare)}%) had their rent raised in the last ${T.RENT_BUMP_WINDOW_DAYS} days, by ${pct(average)}% on average, against ${pct(priorShare)}% in an average ${T.RENT_BUMP_WINDOW_DAYS}-day window over the year before. In-place rents the market has not yet tested: confirm the new rents are being paid before relying on them.`,
    figures: { ...figures, averageRise: average.toDecimalPlaces(4).toFixed() },
    thresholds,
    evidenceIds: recent.map((l) => l.evidenceId).slice(0, 25),
  });
}

/** e. Concessions in the signed lease files against the system: needs the lease files read (follow-up). */
export function concessionMismatchCheck(): ForensicResult {
  return result('CONCESSION_MISMATCH', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'concession-mismatch', period: null, title: 'Lease-file concessions not compared yet', detail: 'Comparing the system’s concessions with the signed lease files needs the multifamily lease files read; until then nothing is drafted.', figures: {}, thresholds: {}, evidenceIds: [] });
}

/** Every multifamily forensic check over one pull. */
export function propertyForensics(input: { readonly properties: readonly PmProperty[]; readonly leases: readonly PmLease[]; readonly units: readonly PmUnit[]; readonly ledger: readonly PmLedgerEntry[]; readonly pulledAt: Date }): ForensicResult[] {
  return [
    propertyAddedLateCheck(input.properties, input.leases, input.pulledAt),
    leaseBackdatingCheck(input.leases),
    occupiedNoPaymentsCheck(input.units, input.leases, input.ledger, input.pulledAt),
    rentBumpClusterCheck(input.leases, input.pulledAt),
    concessionMismatchCheck(),
  ];
}

// ---------------------------------------------------------------- cross-checks

/** Rent collected by calendar month from the tenant ledger, for triangulation against deposits. */
export function rentCollectedByMonth(ledger: readonly PmLedgerEntry[]): PeriodFigure[] {
  const months = new Map<string, { amount: Decimal; ids: string[] }>();
  for (const e of ledger) {
    if (e.kind !== 'PAYMENT') continue;
    const m = e.date.slice(0, 7);
    const entry = months.get(m) ?? { amount: new D(0), ids: [] };
    entry.amount = entry.amount.plus(money(e.amount));
    if (entry.ids.length < 3) entry.ids.push(e.evidenceId);
    months.set(m, entry);
  }
  return [...months].sort(([a], [b]) => (a < b ? -1 : 1)).map(([period, v]) => ({ period, amount: v.amount.toFixed(2), evidenceIds: v.ids }));
}

/** Deposits by calendar month from an independent books or bank source. */
export function depositsByMonth(deposits: readonly { readonly evidenceId: string; readonly date: string; readonly amount: string }[]): PeriodFigure[] {
  return rentCollectedByMonth(deposits.map((d) => ({ evidenceId: d.evidenceId, leaseRef: null, unitRef: null, kind: 'PAYMENT', date: d.date, amount: d.amount })));
}

/** The system's rent roll (Σ in-place rent of occupied units) against the T-12's latest month of rental income. */
export function rentRollVsT12Check(units: readonly PmUnit[], t12: readonly { readonly evidenceId: string; readonly month: string; readonly rentalIncome: string }[]): ForensicResult {
  const thresholds = { RENT_ROLL_TOLERANCE: T.RENT_ROLL_TOLERANCE };
  const latest = [...t12].sort((a, b) => (a.month < b.month ? 1 : -1))[0];
  if (!latest || units.length === 0)
    return result('RENT_ROLL_VS_T12', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'rent-roll-vs-t12', period: null, title: 'No T-12 to compare the rent roll with', detail: 'Import the T-12 operating statement to compare it with the system’s rent roll.', figures: {}, thresholds, evidenceIds: [] });
  const roll = units.filter((u) => u.status === 'occupied').reduce((sum, u) => sum.plus(money(u.inPlaceRent)), new D(0));
  const income = money(latest.rentalIncome);
  const larger = D.max(roll.abs(), income.abs());
  const share = larger.isZero() ? new D(0) : roll.minus(income).abs().dividedBy(larger);
  const figures = { rentRollMonthly: roll.toFixed(2), t12RentalIncome: income.toFixed(2), month: latest.month, differenceShare: share.toDecimalPlaces(4).toFixed() };
  const within = share.lte(T.RENT_ROLL_TOLERANCE);
  return result('RENT_ROLL_VS_T12', {
    outcome: within ? 'PASS' : 'FLAG',
    direction: within ? 0 : -1,
    key: 'rent-roll-vs-t12',
    period: latest.month,
    title: within ? `Rent roll reconciles to the T-12 within ${pct(share)}%` : `Rent roll doesn't match the T-12: ${pct(share)}% apart`,
    detail: `The system's rent roll bills ${roll.toFixed(2)} a month in place; the T-12 shows ${income.toFixed(2)} of rental income in ${latest.month} (${pct(share)}% apart; tolerance ${pct(new D(T.RENT_ROLL_TOLERANCE))}%).${within ? '' : ' Ask the seller to reconcile them: vacancy, concessions and arrears explain some difference, a rent roll ahead of collections explains more.'}`,
    figures,
    thresholds,
    evidenceIds: within ? [] : [latest.evidenceId, ...units.filter((u) => u.status === 'occupied').slice(0, 20).map((u) => u.evidenceId)],
  });
}

/** Occupancy in the system against the latest month of the imported occupancy history. */
export function occupancyVsHistoryCheck(units: readonly PmUnit[], history: readonly { readonly evidenceId: string; readonly period: string; readonly units: string; readonly occupiedUnits: string }[]): ForensicResult {
  const thresholds = { OCCUPANCY_TOLERANCE_POINTS: T.OCCUPANCY_TOLERANCE_POINTS };
  const monthly = history.filter((h) => /^\d{4}-\d{2}$/.test(h.period)).sort((a, b) => (a.period < b.period ? 1 : -1));
  const latest = monthly[0];
  if (!latest || units.length === 0)
    return result('OCCUPANCY_VS_HISTORY', { outcome: 'NOT_AVAILABLE', direction: 0, key: 'occupancy-vs-history', period: null, title: 'No occupancy history to compare', detail: 'Import the occupancy history by month to compare it with the system.', figures: {}, thresholds, evidenceIds: [] });
  const system = new D(units.filter((u) => u.status === 'occupied').length).dividedBy(units.length);
  const total = money(latest.units);
  const stated = total.isZero() ? new D(0) : money(latest.occupiedUnits).dividedBy(total);
  const gap = system.minus(stated).abs();
  const within = gap.lte(T.OCCUPANCY_TOLERANCE_POINTS);
  return result('OCCUPANCY_VS_HISTORY', {
    outcome: within ? 'PASS' : 'FLAG',
    direction: within ? 0 : -1,
    key: 'occupancy-vs-history',
    period: latest.period,
    title: within ? 'Occupancy in the system matches the history' : `Occupancy in the system is ${pct(gap)} points from the history`,
    detail: `The system shows ${pct(system)}% occupied; the occupancy history states ${pct(stated)}% for ${latest.period} (tolerance ${pct(new D(T.OCCUPANCY_TOLERANCE_POINTS))} points).`,
    figures: { systemOccupancy: system.toDecimalPlaces(4).toFixed(), historyOccupancy: stated.toDecimalPlaces(4).toFixed(), period: latest.period },
    thresholds,
    evidenceIds: within ? [] : [latest.evidenceId],
  });
}
