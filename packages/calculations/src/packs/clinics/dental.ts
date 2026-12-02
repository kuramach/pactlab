import { D, parseDecimal } from '../../metrics/decimal';
import { grouped, monthName, percent } from '../common';
import { lastDayOfMonth } from '../fintech/payments';
import { driverTrendRule, packHistory, withHistory, type DriverSpec, type DriverYear, type PackHistoryResult, type PackHistorySpec } from '../history';
import type { PackMetric, PackMetricsInput } from '../metrics-types';
import { trendOf } from '../pnl-trend';
import { MAX_CITED, type PackRule, type PackRuleEvidence, type PackRuleProposal } from '../rule-types';
import { STRUCTURE_RULES, structureSides } from '../structure';
import { CLINICS_KEY_EXPENSES } from './practice';

/**
 * The dental practice variant of the small clinics pack (T-210), switched on per pact by the DENTAL module. The
 * clinics pack's imports, P&L trend and history run as they are; this adds what a dental practice — often sold
 * into a DSO — is diligenced on: gross production by provider (owner dentist, associates, hygiene), per clinical
 * day and per operatory; the PPO economics (collections against gross production, the write-off rate, payer mix
 * and fee-schedule concentration); the patient base (active patients, hygiene recall and reappointment, new
 * patients); associate concentration and what retains them; lab and supply costs against production; each
 * dentist's malpractice cover and board standing; and the two-entity structure (`../structure`). Deterministic and
 * decimal-only; providers appear only as pseudonymous references and never reach a model (rule 7). Changing a
 * rule is a new DENTAL_VERSION.
 */
export const DENTAL_VERSION = 'dental-1';
const PRODUCTION = 'dental.production_month';
const COLLECTIONS = 'dental.collections_month';
const PATIENTS = 'dental.patient_month';
const ASSOCIATE = 'dental.associate';
const COMPLIANCE = 'dental.dentist_compliance';
export const DENTAL_EVIDENCE = { PRODUCTION, COLLECTIONS, PATIENTS, ASSOCIATE, COMPLIANCE } as const;

type Decimal = InstanceType<typeof D>;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const text = (row: PackRuleEvidence, field: string) => (row.canonical[field] ?? '').trim();
const num = (row: PackRuleEvidence, field: string) => parseDecimal((row.canonical[field] ?? '').replaceAll(',', '').trim()) ?? new D(0);
const role = (row: PackRuleEvidence) => text(row, 'provider_role').toLowerCase();
const sum = (rows: readonly PackRuleEvidence[], field: string) => rows.reduce((total, row) => total.plus(num(row, field)), new D(0));
const share = (part: Decimal, whole: Decimal) => (whole.gt(0) ? part.div(whole) : null);
const pct = (value: Decimal | null) => (value === null ? 'n/a' : percent(value));
const monthOf = (row: PackRuleEvidence) => text(row, 'month').slice(0, 7);
const fy = (year: string) => `FY${year}`;

// ------------------------------------------------------------------ windows

export interface TrailingWindow {
  readonly from: string;
  readonly to: string;
  /** Months in the twelve to `to` with no row: a window with any is shown as incomplete, never scaled up. */
  readonly missing: readonly string[];
  readonly rows: readonly PackRuleEvidence[];
}

const previousMonths = (to: string, count: number) =>
  Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1 - (count - 1 - index), 1));
    return date.toISOString().slice(0, 7);
  });

/** The twelve months to the latest month of an export, with the months it is missing. */
export function trailingWindow(evidence: readonly PackRuleEvidence[], evidenceType: string): TrailingWindow | null {
  const rows = evidence.filter((row) => row.evidenceType === evidenceType && MONTH.test(monthOf(row)));
  const to = rows.map(monthOf).sort().at(-1);
  if (!to) return null;
  const months = previousMonths(to, 12);
  const present = new Set(rows.map(monthOf));
  return { from: months[0] as string, to, missing: months.filter((month) => !present.has(month)), rows: rows.filter((row) => months.includes(monthOf(row))) };
}

const complete = (window: TrailingWindow | null) => (window && window.missing.length === 0 ? window : null);

/** The analysis date: the last day of the latest month in the production, collections or patient-base exports. */
export function dentalAnalysisDate(evidence: readonly PackRuleEvidence[]): string | null {
  const types = new Set([PRODUCTION, COLLECTIONS, PATIENTS]);
  const latest = evidence.filter((row) => types.has(row.evidenceType)).map(monthOf).filter((month) => MONTH.test(month)).sort().at(-1);
  return latest ? lastDayOfMonth(latest) : null;
}

/** Σ a field by calendar year, complete years only (all twelve months present). */
function yearSums(evidence: readonly PackRuleEvidence[], evidenceType: string, field: string): Map<string, { value: Decimal; months: Map<string, PackRuleEvidence[]> }> {
  const byMonth = new Map<string, PackRuleEvidence[]>();
  for (const row of evidence) if (row.evidenceType === evidenceType && MONTH.test(monthOf(row))) byMonth.set(monthOf(row), [...(byMonth.get(monthOf(row)) ?? []), row]);
  const out = new Map<string, { value: Decimal; months: Map<string, PackRuleEvidence[]> }>();
  for (const year of [...new Set([...byMonth.keys()].map((month) => month.slice(0, 4)))].sort()) {
    const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
    if (!months.every((month) => byMonth.has(month))) continue;
    const inYear = new Map(months.map((month) => [month, byMonth.get(month) ?? []] as const));
    out.set(year, { value: sum([...inYear.values()].flat(), field), months: inYear });
  }
  return out;
}

// ------------------------------------------------------------------ drivers (history)

const where = (field: string, ...values: string[]) => ({ field, values });

export const DENTAL_DRIVERS = {
  production: { key: 'gross_production', label: 'Gross production', unit: 'MONEY', evidenceType: PRODUCTION, mode: 'SUM', numerator: ['gross_production'], formula: 'Σ gross production at full fee, every provider' },
  collectionRatio: { key: 'collection_ratio', label: 'Collections ÷ gross production', unit: 'RATIO', evidenceType: COLLECTIONS, mode: 'RATIO', numerator: ['collected'], denominator: ['gross_production'], formula: 'Σ collected ÷ Σ gross production, every payer' },
  writeOffRate: { key: 'write_off_rate', label: 'Write-off and adjustment rate', unit: 'RATIO', evidenceType: COLLECTIONS, mode: 'RATIO', numerator: ['adjustments'], denominator: ['gross_production'], formula: 'Σ adjustments and write-offs ÷ Σ gross production, every payer' },
  ppoShare: { key: 'ppo_share', label: 'PPO share of collections', unit: 'RATIO', evidenceType: COLLECTIONS, mode: 'RATIO', numerator: ['collected'], denominator: ['collected'], numeratorWhere: where('payer_class', 'ppo'), formula: 'PPO plans’ collections ÷ all collections' },
  medicaidShare: { key: 'medicaid_share', label: 'Medicaid share of collections', unit: 'RATIO', evidenceType: COLLECTIONS, mode: 'RATIO', numerator: ['collected'], denominator: ['collected'], numeratorWhere: where('payer_class', 'medicaid'), formula: 'Medicaid collections ÷ all collections' },
  ownerShare: { key: 'owner_production_share', label: 'Owner dentist share of production', unit: 'RATIO', evidenceType: PRODUCTION, mode: 'RATIO', numerator: ['gross_production'], denominator: ['gross_production'], numeratorWhere: where('provider_role', 'owner'), formula: 'Owner dentists’ gross production ÷ all gross production' },
  associateShare: { key: 'associate_production_share', label: 'Associate share of production', unit: 'RATIO', evidenceType: PRODUCTION, mode: 'RATIO', numerator: ['gross_production'], denominator: ['gross_production'], numeratorWhere: where('provider_role', 'associate'), formula: 'Associate dentists’ gross production ÷ all gross production' },
  hygieneShare: { key: 'hygiene_production_share', label: 'Hygiene share of production', unit: 'RATIO', evidenceType: PRODUCTION, mode: 'RATIO', numerator: ['gross_production'], denominator: ['gross_production'], numeratorWhere: where('provider_role', 'hygienist'), formula: 'Hygienists’ gross production ÷ all gross production' },
  perDay: { key: 'production_per_day', label: 'Production per clinical day', unit: 'MONEY', evidenceType: PRODUCTION, mode: 'RATIO', numerator: ['gross_production'], denominator: ['clinical_days'], scale: 2, formula: 'Σ gross production ÷ Σ provider clinical days' },
  activePatients: { key: 'active_patients', label: 'Active patients (seen within 18 months)', unit: 'COUNT', evidenceType: PATIENTS, mode: 'LAST', numerator: ['active_patients'], formula: 'Active patients at December, every site' },
  newPatients: { key: 'new_patients', label: 'New patients', unit: 'COUNT', evidenceType: PATIENTS, mode: 'SUM', numerator: ['new_patients'], formula: 'Σ first visits, every site' },
  recallRate: { key: 'recall_rate', label: 'Hygiene recall rate', unit: 'RATIO', evidenceType: PATIENTS, mode: 'RATIO', numerator: ['recall_kept'], denominator: ['recall_due'], formula: 'Σ recalls kept ÷ Σ recalls due' },
  reappointmentRate: { key: 'reappointment_rate', label: 'Hygiene reappointment rate', unit: 'RATIO', evidenceType: PATIENTS, mode: 'RATIO', numerator: ['reappointed'], denominator: ['hygiene_visits'], formula: 'Σ hygiene patients leaving with their next visit booked ÷ Σ hygiene visits' },
} as const satisfies Record<string, DriverSpec>;

/** Production per operatory by year: Σ gross production ÷ the operatories in use, averaged over the year's months. */
const PER_OPERATORY: DriverSpec = {
  key: 'production_per_operatory',
  label: 'Production per operatory',
  unit: 'MONEY',
  evidenceType: PRODUCTION,
  mode: 'SUM',
  numerator: [],
  formula: 'Σ gross production ÷ the average operatories in use across the year’s months, every site',
  compute: (evidence) => {
    const production = yearSums(evidence, PRODUCTION, 'gross_production');
    const operatories = yearSums(evidence, PATIENTS, 'operatories');
    return [...production.entries()].flatMap(([year, made]): DriverYear[] => {
      const rooms = operatories.get(year);
      if (!rooms || !rooms.value.gt(0)) return [];
      const average = rooms.value.div(12);
      return [{ year, value: made.value.div(average).toFixed(2), evidenceIds: [...made.months.values(), ...rooms.months.values()].flat().map((row) => row.id) }];
    });
  },
};

/** Lab fees and dental supplies (the P&L's lines) ÷ gross production, by year. */
const CLINICAL_COST_KEYS = ['lab', 'supplies'] as const;
const CLINICAL_COST_SHARE: DriverSpec = {
  key: 'clinical_cost_share',
  label: 'Lab fees and supplies ÷ gross production',
  unit: 'RATIO',
  evidenceType: PRODUCTION,
  mode: 'SUM',
  numerator: [],
  formula: '(The P&L’s laboratory fee and dental supply lines) ÷ Σ gross production, by year',
  compute: (evidence) => {
    const production = yearSums(evidence, PRODUCTION, 'gross_production');
    return trendOf(evidence, CLINICS_KEY_EXPENSES).years.flatMap((year): DriverYear[] => {
      const made = production.get(year.year);
      const costs = year.ratios.filter((entry) => (CLINICAL_COST_KEYS as readonly string[]).includes(entry.key));
      if (!made || !made.value.gt(0) || costs.length === 0) return [];
      const cost = costs.reduce((total, entry) => total.plus(entry.amount), new D(0));
      return [{ year: year.year, value: cost.div(made.value).toFixed(4), evidenceIds: [...costs.flatMap((entry) => entry.evidenceIds), ...[...made.months.values()].flat().map((row) => row.id)] }];
    });
  },
};

/** The dental imports, asked of the seller for missing years. */
const DENTAL_IMPORTS = ['DENTAL_PRODUCTION', 'DENTAL_COLLECTIONS', 'DENTAL_PATIENT_BASE'] as const;

/** Five years of history for a dental practice: the clinics P&L (with its key expenses) and the dental drivers. */
export const DENTAL_HISTORY: PackHistorySpec = {
  drivers: [...Object.values(DENTAL_DRIVERS), PER_OPERATORY, CLINICAL_COST_SHARE],
  keyExpenses: CLINICS_KEY_EXPENSES,
  driverImport: DENTAL_IMPORTS,
  driverLabel: 'Production, collections and patient base',
  driverWhat: 'production, collections and patient-base history',
  keyDriver: DENTAL_DRIVERS.collectionRatio.key,
};

// ------------------------------------------------------------------ trend rules

/** The write-off and adjustment rate rising every year by this many points or more, first to last (2 points). */
export const WRITE_OFF_CLIMB_POINTS = '0.02';
/** The hygiene recall rate falling every year by this many points or more (3 points). */
export const RECALL_DECLINE_POINTS = '0.03';
/** Active patients falling every year by this share or more (5%). */
export const ACTIVE_PATIENTS_DECLINE_SHARE = '0.05';

export const DENTAL_WRITE_OFF_TREND = driverTrendRule(
  {
    id: 'dental-writeoff-trend',
    driver: DENTAL_DRIVERS.writeOffRate,
    adverse: 'UP',
    threshold: WRITE_OFF_CLIMB_POINTS,
    domain: 'FINANCIAL',
    advice:
      'Gross production at full fee is growing faster than what the practice collects: more of it is written down to PPO fee schedules each year. Value the practice on collections, not production; check which plans’ schedules drive the write-offs and whether fees were raised without the plans paying them.',
  },
  DENTAL_HISTORY,
);

export const DENTAL_RECALL_TREND = driverTrendRule(
  {
    id: 'dental-recall-trend',
    driver: DENTAL_DRIVERS.recallRate,
    adverse: 'DOWN',
    threshold: RECALL_DECLINE_POINTS,
    domain: 'COMMERCIAL',
    advice: 'Fewer hygiene patients come back when due each year: the recall base that feeds restorative production is eroding. Check hygiene capacity, recall systems and patient attrition before projecting production forward.',
  },
  DENTAL_HISTORY,
);

export const DENTAL_ACTIVE_PATIENTS_TREND = driverTrendRule(
  {
    id: 'dental-active-patients-trend',
    driver: DENTAL_DRIVERS.activePatients,
    adverse: 'DOWN',
    threshold: ACTIVE_PATIENTS_DECLINE_SHARE,
    domain: 'COMMERCIAL',
    advice: 'The patient base the practice draws on is shrinking year on year; production growth is coming from fees or mix, not patients. Compare new patients per month with attrition before carrying growth forward.',
  },
  DENTAL_HISTORY,
);

// ------------------------------------------------------------------ PPO fee-schedule concentration

/** One PPO plan carrying this share of collections or more, trailing twelve months, is a finding (35%). */
export const FEE_SCHEDULE_CONCENTRATION_SHARE = '0.35';

export interface PayerShare {
  readonly payer: string;
  readonly payerClass: string;
  readonly collected: Decimal;
  readonly production: Decimal;
  readonly adjustments: Decimal;
  readonly share: Decimal | null;
  readonly writeOffRate: Decimal | null;
  readonly rows: readonly PackRuleEvidence[];
}

/** Collections by payer over the trailing twelve months, largest first. */
export function payerShares(window: TrailingWindow): { total: Decimal; payers: PayerShare[] } {
  const total = sum(window.rows, 'collected');
  const names = [...new Set(window.rows.map((row) => text(row, 'payer')))].filter(Boolean);
  const payers = names.map((payer) => {
    const rows = window.rows.filter((row) => text(row, 'payer') === payer);
    const production = sum(rows, 'gross_production');
    const adjustments = sum(rows, 'adjustments');
    return { payer, payerClass: text(rows[0] as PackRuleEvidence, 'payer_class').toLowerCase(), collected: sum(rows, 'collected'), production, adjustments, share: share(sum(rows, 'collected'), total), writeOffRate: share(adjustments, production), rows };
  });
  return { total, payers: payers.sort((a, b) => b.collected.comparedTo(a.collected) || a.payer.localeCompare(b.payer)) };
}

export const DENTAL_FEE_SCHEDULE_CONCENTRATION: PackRule = {
  id: 'dental-fee-schedule-concentration',
  version: '1',
  evidenceTypes: [COLLECTIONS],
  detect: ({ evidence }) => {
    const window = complete(trailingWindow(evidence, COLLECTIONS));
    if (!window) return [];
    const { payers } = payerShares(window);
    const top = payers.find((payer) => payer.payerClass === 'ppo');
    if (!top?.share || top.share.lt(FEE_SCHEDULE_CONCENTRATION_SHARE)) return [];
    const practice = share(sum(window.rows, 'adjustments'), sum(window.rows, 'gross_production'));
    return [
      {
        key: `${top.payer}:${window.from}:${window.to}`,
        domain: 'COMMERCIAL',
        title: `${pct(top.share)} of collections depend on one PPO fee schedule: ${top.payer}`,
        description:
          `Recomputed from the collections export, ${monthName(window.from)} to ${monthName(window.to)}: ${top.payer} paid ${grouped(top.collected)} of ${grouped(sum(window.rows, 'collected'))} collected (${pct(top.share)}), ` +
          `writing off ${pct(top.writeOffRate)} of the production billed to it against ${pct(practice)} across the practice. ` +
          'A cut to that one plan’s fee schedule, or the practice leaving its network, moves collections directly. Read the plan agreement’s term and fee-change clause; price the dependence as a haircut on collections, or make a renewed agreement a closing condition.',
        severity: top.share.gte('0.5') ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        pricedRisk: null,
        directionRationale: 'Collections that depend on one plan’s fee schedule: a haircut on the collections the scenarios assume.',
        evidenceIds: top.rows.map((row) => row.id).slice(0, MAX_CITED),
      },
    ];
  },
};

// ------------------------------------------------------------------ associates

/** One associate producing this share of the practice or more, with no retention instrument in force, is a structural finding (30%). */
export const ASSOCIATE_SHARE_THRESHOLD = '0.3';
/** An instrument that ends within this many months of the analysis date does not retain them past closing. */
export const ASSOCIATE_INSTRUMENT_WINDOW_MONTHS = 12;

export interface ProviderShare {
  readonly providerRef: string;
  readonly role: string;
  readonly production: Decimal;
  readonly share: Decimal | null;
  readonly rows: readonly PackRuleEvidence[];
}

/** Gross production by provider over the trailing twelve months, largest first. */
export function providerShares(window: TrailingWindow): { total: Decimal; providers: ProviderShare[] } {
  const total = sum(window.rows, 'gross_production');
  const refs = [...new Set(window.rows.map((row) => text(row, 'provider_ref')))].filter(Boolean);
  const providers = refs.map((providerRef) => {
    const rows = window.rows.filter((row) => text(row, 'provider_ref') === providerRef);
    return { providerRef, role: role(rows[0] as PackRuleEvidence), production: sum(rows, 'gross_production'), share: share(sum(rows, 'gross_production'), total), rows };
  });
  return { total, providers: providers.sort((a, b) => b.production.comparedTo(a.production) || a.providerRef.localeCompare(b.providerRef)) };
}

const addMonths = (date: string, months: number) => {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCMonth(at.getUTCMonth() + months);
  return at.toISOString().slice(0, 10);
};
const tenureYears = (started: string, asOf: string) => new D(Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${started}T00:00:00Z`)).div(365.25 * 86_400_000).toFixed(1);

export interface Retention {
  readonly row: PackRuleEvidence | null;
  readonly instruments: readonly string[];
  readonly endsOn: string | null;
  readonly startedOn: string | null;
  /** IN_FORCE: an instrument that runs past the window; ENDING: all end within it; NONE: none recorded; NO_RECORD: not in the register. */
  readonly state: 'IN_FORCE' | 'ENDING' | 'NONE' | 'NO_RECORD';
}

/** What the associate register records as retaining a provider, read at the analysis date. */
export function retentionOf(evidence: readonly PackRuleEvidence[], providerRef: string, asOf: string): Retention {
  const row = evidence.find((entry) => entry.evidenceType === ASSOCIATE && text(entry, 'provider_ref') === providerRef) ?? null;
  if (!row) return { row: null, instruments: [], endsOn: null, startedOn: null, state: 'NO_RECORD' };
  const instruments = text(row, 'retention_instrument').toLowerCase().split(/[;,]/).map((value) => value.trim().replaceAll(/[^a-z0-9]+/g, '_')).filter((value) => value && value !== 'none');
  const ends = text(row, 'instrument_ends_on');
  const endsOn = /^\d{4}-\d{2}-\d{2}/.test(ends) ? ends.slice(0, 10) : null;
  const started = text(row, 'started_on');
  const startedOn = /^\d{4}-\d{2}-\d{2}/.test(started) ? started.slice(0, 10) : null;
  const state = instruments.length === 0 ? 'NONE' : endsOn && endsOn <= addMonths(asOf, ASSOCIATE_INSTRUMENT_WINDOW_MONTHS) ? 'ENDING' : 'IN_FORCE';
  return { row, instruments, endsOn, startedOn, state };
}

const RETENTION_TEXT = {
  NONE: 'the associate register records no retention instrument: no employment term, equity, earnout or retention agreement',
  NO_RECORD: 'the associate register has no row for them, so nothing on file retains them',
  ENDING: 'every retention instrument the register records ends within twelve months of the analysis date',
} as const;

export const DENTAL_ASSOCIATE_CONCENTRATION: PackRule = {
  id: 'dental-associate-concentration',
  version: '1',
  evidenceTypes: [PRODUCTION, ASSOCIATE],
  detect: ({ evidence }) => {
    const window = complete(trailingWindow(evidence, PRODUCTION));
    const asOf = dentalAnalysisDate(evidence);
    if (!window || !asOf) return [];
    const { total, providers } = providerShares(window);
    return providers
      .filter((provider) => provider.role === 'associate' && provider.share?.gte(ASSOCIATE_SHARE_THRESHOLD))
      .flatMap((provider): PackRuleProposal[] => {
        const retention = retentionOf(evidence, provider.providerRef, asOf);
        if (retention.state === 'IN_FORCE') return [];
        const tenure = retention.startedOn ? `, with the practice ${tenureYears(retention.startedOn, asOf)} years (since ${retention.startedOn})` : '';
        const ending = retention.state === 'ENDING' ? ` (${retention.instruments.join(', ').replaceAll('_', ' ')}, ending ${retention.endsOn})` : '';
        return [
          {
            key: `${provider.providerRef}:${window.from}:${window.to}:${retention.state}`,
            domain: 'PEOPLE',
            title: `One associate produces ${pct(provider.share)} of the practice, with no retention instrument in force: ${provider.providerRef}`,
            description:
              `Recomputed from the production export, ${monthName(window.from)} to ${monthName(window.to)}: associate ${provider.providerRef}${tenure} produced ${grouped(provider.production)} of ${grouped(total)} (${pct(provider.share)}). ` +
              `${RETENTION_TEXT[retention.state]}${ending}. ` +
              'A structural finding, not a ranking: if the associate leaves, that production leaves with them, and with it the earnings a DSO multiple is paid on. Make a retention instrument (an employment term, equity or an earnout) a closing condition, or price the risk.',
            severity: provider.share?.gte('0.4') ? 'HIGH' : 'MEDIUM',
            confidence: 'HIGH',
            direction: -1,
            pricedRisk: null,
            directionRationale: 'Production that can walk out with one associate: a retention instrument as a closing condition, or a haircut the reviewer sets.',
            evidenceIds: [...provider.rows.map((row) => row.id), ...(retention.row ? [retention.row.id] : [])].slice(0, MAX_CITED),
          },
        ];
      });
  },
};

// ------------------------------------------------------------------ compliance

/** Dentists (owners and associates) in the trailing production or the associate register. */
function dentists(evidence: readonly PackRuleEvidence[]): string[] {
  const window = trailingWindow(evidence, PRODUCTION);
  const refs = [
    ...(window?.rows ?? []).filter((row) => ['owner', 'associate'].includes(role(row))).map((row) => text(row, 'provider_ref')),
    ...evidence.filter((row) => row.evidenceType === ASSOCIATE && ['owner', 'associate'].includes(role(row))).map((row) => text(row, 'provider_ref')),
  ];
  return [...new Set(refs.filter(Boolean))].sort();
}

/**
 * `dental-compliance`: each dentist's malpractice cover and state dental board standing, as the compliance register
 * records them at the analysis date. No cover, or cover that has ended, is a −1 (HIGH); a public board action or
 * a pending one is a −1 the reviewer reads; a dentist with no record is a gap to close. The board's action is
 * read as recorded, never assessed.
 */
export const DENTAL_COMPLIANCE_RULE: PackRule = {
  id: 'dental-compliance',
  version: '1',
  evidenceTypes: [PRODUCTION, ASSOCIATE, COMPLIANCE],
  detect: ({ evidence }) => {
    const asOf = dentalAnalysisDate(evidence);
    const refs = dentists(evidence);
    if (!asOf || refs.length === 0) return [];
    const records = new Map(evidence.filter((row) => row.evidenceType === COMPLIANCE).map((row) => [text(row, 'provider_ref'), row] as const));
    const out: PackRuleProposal[] = [];
    const missing = refs.filter((ref) => !records.has(ref));
    if (missing.length && records.size > 0) {
      out.push({
        key: `no-record:${missing.join(',')}`,
        domain: 'REGULATORY',
        title: `No malpractice or board record for ${missing.length} dentist${missing.length === 1 ? '' : 's'}`,
        description: `${missing.join(', ')} produce${missing.length === 1 ? 's' : ''} in the practice but the compliance register has no row for ${missing.length === 1 ? 'them' : 'any of them'}. Ask for each one’s malpractice certificate and state dental board lookup.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A gap to close with the certificate and the board lookup, neither priced nor relied on.',
        evidenceIds: evidence.filter((row) => row.evidenceType === ASSOCIATE && missing.includes(text(row, 'provider_ref'))).map((row) => row.id).slice(0, MAX_CITED),
      });
    }
    for (const ref of refs) {
      const row = records.get(ref);
      if (!row) continue;
      const cover = text(row, 'malpractice_cover').toLowerCase();
      const ends = text(row, 'malpractice_ends_on').slice(0, 10);
      if (cover !== 'yes' || (/^\d{4}-\d{2}-\d{2}$/.test(ends) && ends < asOf)) {
        out.push({
          key: `${ref}:no-cover:${ends || cover}`,
          domain: 'REGULATORY',
          title: `${ref} has no malpractice cover in force at ${asOf}`,
          description: `The compliance register records malpractice cover for ${ref} (${text(row, 'state')}) as “${text(row, 'malpractice_cover') || 'not stated'}”${ends ? `, the policy period ending ${ends}` : ''}. Claims arising from treatment in an uncovered period fall on the practice. Make evidence of continuous cover, or tail cover, a closing condition, or price an indemnity.`,
          severity: 'HIGH',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: null,
          directionRationale: 'Uninsured professional liability: an indemnity or escrow the reviewer prices, or cover as a closing condition.',
          evidenceIds: [row.id],
        });
      }
      const actions = text(row, 'board_actions').toLowerCase().replaceAll(/[^a-z]+/g, '_');
      if (actions === 'public_action' || actions === 'pending') {
        out.push({
          key: `${ref}:board:${actions}`,
          domain: 'REGULATORY',
          title: `${ref}: ${actions === 'pending' ? 'a pending' : 'a public'} state dental board action`,
          description: `The ${text(row, 'state')} dental board’s public lookup${text(row, 'board_checked_on') ? `, read on ${text(row, 'board_checked_on')}` : ''}, records ${actions === 'pending' ? 'a pending action' : 'a public action'} for ${ref}. Read the board’s order before closing; what it means for the dentist’s practice is for counsel, not Pactlab.`,
          severity: 'MEDIUM',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: null,
          directionRationale: 'Licence and reputational risk on a producing dentist: a closing condition or an indemnity the reviewer sets.',
          evidenceIds: [row.id],
        });
      }
    }
    return out;
  },
};

export const DENTAL_RULES: readonly PackRule[] = [
  DENTAL_WRITE_OFF_TREND,
  DENTAL_FEE_SCHEDULE_CONCENTRATION,
  DENTAL_ASSOCIATE_CONCENTRATION,
  DENTAL_RECALL_TREND,
  DENTAL_ACTIVE_PATIENTS_TREND,
  DENTAL_COMPLIANCE_RULE,
  ...STRUCTURE_RULES,
];

// ------------------------------------------------------------------ metrics

const ratio = (value: Decimal) => value.toFixed(4);

/**
 * The dental figures (T-210), shown after the clinics figures when the DENTAL module is on: production by provider
 * role, per clinical day and per operatory; the PPO economics; the patient base and hygiene; the largest associate;
 * lab and supply costs against production; and what each side of the two-entity structure holds. Each names its
 * formula and rows, carries its History strip, and names the import that fills it when it is missing.
 */
export function dentalMetrics(input: PackMetricsInput, history: PackHistoryResult): PackMetric[] {
  const { evidence } = input;
  const production = complete(trailingWindow(evidence, PRODUCTION));
  const collections = complete(trailingWindow(evidence, COLLECTIONS));
  const patients = complete(trailingWindow(evidence, PATIENTS));
  const missing = (what: string, needs: readonly string[]) => ({ value: null, unavailableReason: `Import the ${what}.`, needs });
  const needProduction = missing('dental production by provider (twelve complete months)', ['DENTAL_PRODUCTION']);
  const needCollections = missing('dental collections by payer (twelve complete months)', ['DENTAL_COLLECTIONS']);
  const needPatients = missing('patient base and hygiene recall (twelve complete months)', ['DENTAL_PATIENT_BASE']);
  const span = (window: TrailingWindow | null) => (window ? `the twelve months to ${monthName(window.to)}` : 'twelve complete months');
  const strip = (metric: PackMetric, key: string) => withHistory(metric, history, key);

  const made = production ? sum(production.rows, 'gross_production') : null;
  const byRole = (value: string) => (production && made ? share(sum(production.rows.filter((row) => role(row) === value), 'gross_production'), made) : null);
  const days = production ? sum(production.rows, 'clinical_days') : null;
  const latestRooms = patients ? sum(patients.rows.filter((row) => monthOf(row) === patients.to), 'operatories') : null;
  const avgRooms = patients ? sum(patients.rows, 'operatories').div(12) : null;
  const largestAssociate = production ? (providerShares(production).providers.find((provider) => provider.role === 'associate') ?? null) : null;

  const collected = collections ? sum(collections.rows, 'collected') : null;
  const billed = collections ? sum(collections.rows, 'gross_production') : null;
  const payers = collections ? payerShares(collections) : null;
  const classShare = (value: string) => (payers && collected ? share(payers.payers.filter((payer) => payer.payerClass === value).reduce((total, payer) => total.plus(payer.collected), new D(0)), collected) : null);
  const topPlan = payers?.payers.find((payer) => payer.payerClass === 'ppo') ?? null;

  const activeLatest = patients ? sum(patients.rows.filter((row) => monthOf(row) === patients.to), 'active_patients') : null;
  const recallDue = patients ? sum(patients.rows, 'recall_due') : null;
  const hygieneVisits = patients ? sum(patients.rows, 'hygiene_visits') : null;
  const costYear = (history.allDrivers.get('clinical_cost_share') ?? []).filter((year) => year.value !== null).at(-1) ?? null;
  const sides = structureSides(evidence);

  const productionFigure = (key: string, label: string, value: Decimal | null, formula: string, driver?: string): PackMetric => {
    const metric: PackMetric = { key, label, unit: 'RATIO', formula, sourceCount: production?.rows.length ?? 0, ...(value ? { value: ratio(value) } : needProduction) };
    return driver ? strip(metric, driver) : metric;
  };
  const collectionsFigure = (key: string, label: string, value: Decimal | null, formula: string, driver?: string): PackMetric => {
    const metric: PackMetric = { key, label, unit: 'RATIO', formula, sourceCount: collections?.rows.length ?? 0, ...(value ? { value: ratio(value) } : needCollections) };
    return driver ? strip(metric, driver) : metric;
  };

  return [
    strip({ key: 'dental_gross_production', label: 'Gross production, trailing', unit: 'MONEY', formula: `Σ gross production at full fee in ${span(production)}, every provider`, sourceCount: production?.rows.length ?? 0, ...(made ? { value: made.toFixed(2) } : needProduction) }, 'gross_production'),
    productionFigure('dental_owner_share', 'Owner dentist share of production', byRole('owner'), 'Owner dentists’ gross production ÷ all gross production, trailing twelve months', 'owner_production_share'),
    productionFigure('dental_associate_share', 'Associate share of production', byRole('associate'), 'Associate dentists’ gross production ÷ all gross production, trailing twelve months', 'associate_production_share'),
    productionFigure('dental_hygiene_share', 'Hygiene share of production', byRole('hygienist'), 'Hygienists’ gross production ÷ all gross production, trailing twelve months', 'hygiene_production_share'),
    productionFigure(
      'dental_largest_associate_share',
      largestAssociate ? `Largest associate’s share of production (${largestAssociate.providerRef})` : 'Largest associate’s share of production',
      largestAssociate?.share ?? null,
      'The largest single associate’s gross production ÷ all gross production, trailing twelve months (pseudonymous; a retention risk, never a ranking)',
    ),
    strip({ key: 'dental_production_per_day', label: 'Production per clinical day', unit: 'MONEY', formula: 'Trailing gross production ÷ trailing provider clinical days', sourceCount: production?.rows.length ?? 0, ...(made && days?.gt(0) ? { value: made.div(days).toFixed(2) } : missing('dental production by provider with clinical days (twelve complete months)', ['DENTAL_PRODUCTION'])) }, 'production_per_day'),
    strip(
      {
        key: 'dental_production_per_operatory',
        label: latestRooms?.gt(0) ? `Production per operatory (${latestRooms.toFixed(0)} operatories)` : 'Production per operatory',
        unit: 'MONEY',
        formula: 'Trailing gross production ÷ the average operatories in use over the same months, every site',
        sourceCount: (production?.rows.length ?? 0) + (patients?.rows.length ?? 0),
        ...(made && avgRooms?.gt(0) ? { value: made.div(avgRooms).toFixed(2) } : missing('production and the patient base with operatories (twelve complete months)', ['DENTAL_PRODUCTION', 'DENTAL_PATIENT_BASE'])),
      },
      'production_per_operatory',
    ),
    collectionsFigure('dental_collection_ratio', 'Collections ÷ gross production', collected && billed ? share(collected, billed) : null, 'Trailing collected ÷ trailing gross production, every payer', 'collection_ratio'),
    collectionsFigure('dental_write_off_rate', 'Write-off and adjustment rate', billed && collections ? share(sum(collections.rows, 'adjustments'), billed) : null, 'Trailing adjustments and write-offs ÷ trailing gross production', 'write_off_rate'),
    collectionsFigure('dental_ppo_share', 'PPO share of collections', classShare('ppo'), 'PPO plans’ collections ÷ all collections, trailing', 'ppo_share'),
    collectionsFigure('dental_fee_for_service_share', 'Fee-for-service share of collections', classShare('fee_for_service'), 'Fee-for-service collections ÷ all collections, trailing'),
    collectionsFigure('dental_medicaid_share', 'Medicaid share of collections', classShare('medicaid'), 'Medicaid collections ÷ all collections, trailing', 'medicaid_share'),
    collectionsFigure(
      'dental_top_fee_schedule_share',
      topPlan ? `Largest PPO fee schedule’s share of collections (${topPlan.payer})` : 'Largest PPO fee schedule’s share of collections',
      topPlan?.share ?? null,
      'The largest PPO plan’s collections ÷ all collections, trailing twelve months',
    ),
    strip({ key: 'dental_active_patients', label: 'Active patients (seen within 18 months)', unit: 'COUNT', formula: `Active patients at the end of ${patients ? monthName(patients.to) : 'the latest month'}, every site`, sourceCount: patients?.rows.length ?? 0, ...(activeLatest?.gt(0) ? { value: activeLatest.toFixed(0) } : needPatients) }, 'active_patients'),
    strip({ key: 'dental_new_patients_per_month', label: 'New patients per month', unit: 'COUNT', formula: 'Σ first visits over the trailing twelve months ÷ 12', sourceCount: patients?.rows.length ?? 0, ...(patients ? { value: sum(patients.rows, 'new_patients').div(12).toFixed(1) } : needPatients) }, 'new_patients'),
    strip({ key: 'dental_recall_rate', label: 'Hygiene recall rate', unit: 'RATIO', formula: 'Trailing recalls kept ÷ recalls due', sourceCount: patients?.rows.length ?? 0, ...(patients && recallDue?.gt(0) ? { value: ratio(sum(patients.rows, 'recall_kept').div(recallDue)) } : needPatients) }, 'recall_rate'),
    strip({ key: 'dental_reappointment_rate', label: 'Hygiene reappointment rate', unit: 'RATIO', formula: 'Trailing hygiene patients leaving with their next visit booked ÷ hygiene visits', sourceCount: patients?.rows.length ?? 0, ...(patients && hygieneVisits?.gt(0) ? { value: ratio(sum(patients.rows, 'reappointed').div(hygieneVisits)) } : needPatients) }, 'reappointment_rate'),
    strip(
      {
        key: 'dental_clinical_cost_share',
        label: costYear ? `Lab fees and supplies ÷ gross production (${fy(costYear.year)})` : 'Lab fees and supplies ÷ gross production',
        unit: 'RATIO',
        formula: 'The P&L’s laboratory fee and dental supply lines ÷ gross production, latest complete fiscal year',
        sourceCount: costYear?.evidenceIds.length ?? 0,
        ...(costYear?.value ? { value: costYear.value } : missing('P&L by year and twelve months of production for the same year', ['FINANCIAL_PNL', 'DENTAL_PRODUCTION'])),
      },
      'clinical_cost_share',
    ),
    { key: 'structure_management_items', label: 'Items the services company holds', unit: 'COUNT', formula: 'Rows of the structure register held by the services company (DSO or MSO)', sourceCount: sides.management.length, ...(sides.management.length + sides.licensed.length > 0 ? { value: String(sides.management.length) } : missing('structure register', ['STRUCTURE_REGISTER'])) },
    { key: 'structure_licensed_items', label: 'Items the licensed practice holds', unit: 'COUNT', formula: 'Rows of the structure register held by the dentist-owned practice', sourceCount: sides.licensed.length, ...(sides.management.length + sides.licensed.length > 0 ? { value: String(sides.licensed.length) } : missing('structure register', ['STRUCTURE_REGISTER'])) },
  ];
}

/** The history a dental pact reads: the clinics history (the P&L and the healthcare drivers) with the dental drivers beside it. */
export function dentalReportHistory(base: PackHistorySpec): PackHistorySpec {
  return {
    ...base,
    drivers: [...base.drivers, ...DENTAL_HISTORY.drivers],
    driverImport: [...[base.driverImport].flat(), ...DENTAL_IMPORTS],
    driverLabel: `${DENTAL_HISTORY.driverLabel}, remittances`,
    driverWhat: `${DENTAL_HISTORY.driverWhat} and remittance history`,
    keyDriver: DENTAL_HISTORY.keyDriver,
  };
}

export const dentalHistory = (input: PackMetricsInput, base: PackHistorySpec) => packHistory(dentalReportHistory(base), input.evidence, input);
