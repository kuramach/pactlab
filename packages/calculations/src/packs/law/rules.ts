import { D } from '../../metrics/decimal';
import type { KeyExpense } from '../../pnl/trend';
import { grouped, percent } from '../common';
import { billingCurrency } from '../ecommerce/channels';
import { packHistory, recentRunRule, type DriverSpec, type DriverYear, type PackHistorySpec } from '../history';
import { pnlTrendRules } from '../pnl-trend';
import { MAX_CITED, sentences, type PackRule, type PackRuleEvidence, type PackRulePage, type PackRuleProposal, type PackRuleQuote } from '../rule-types';
import { ownershipRegimes, regimeFor, regimeWords, STRUCTURE_ITEM, STRUCTURE_REGIME, STRUCTURE_RULES, structureItems, type StructureItem } from '../structure';
import {
  ageingByYear,
  billingRows,
  entityItems,
  FEE_ARRANGEMENTS,
  FEE_MIX_READ,
  LAW_AGEING_BAND,
  LAW_BILLING_MONTH,
  LAW_CONFLICT_HIT,
  LAW_ENTITY_ITEM,
  LAW_OFFICE,
  LAW_PANEL_RATE,
  LAW_PARTNER,
  LAW_TRUST_RECONCILIATION,
  offices,
  onSharedRegister,
  panelRates,
  partners,
  PRACTICE_KIND_LABELS,
  REGIME_LABELS,
  sharesBy,
  structureLeaks,
  sumOf,
  trailingWindow,
  trustGaps,
  unresolvedAdverse,
  type Partner,
} from './practice';

/**
 * Law firm pack rules (T-209, ADR 0081). Deterministic, decimal-only, drafts only: a named reviewer decides.
 * The pack reports documents, rows and arithmetic. It never says whether a structure complies with a state's rules,
 * whether a covenant is enforceable or whether a conflict can be waived: those are counsel's.
 */
type Decimal = InstanceType<typeof D>;
const fy = (year: string) => `FY${year}`;
const points = (value: Decimal) => `${value.times(100).abs().toFixed(1)} points`;
const quoteOf = (page: PackRulePage, quote: string): PackRuleQuote => ({ documentId: page.documentId, pageNumber: page.pageNumber, quote: quote.length > 400 ? quote.slice(0, 400) : quote });

/** Rows cited evenly across years, so a trend finding cites every year it states (Kumar, 2026-11-30). */
export function citeByYear(years: readonly { readonly evidenceIds: readonly string[] }[], cap = MAX_CITED): string[] {
  const per = Math.max(1, Math.floor(cap / Math.max(1, years.length)));
  return [...new Set(years.flatMap((year) => year.evidenceIds.slice(0, per)))].slice(0, cap);
}

// ---- 1. The two-entity structure ----

/**
 * One structure pattern (T-210c, ADR 0082): the structure register (`STRUCTURE_REGISTER`) read against counsel's
 * ownership regime register (`STRUCTURE_OWNERSHIP_REGIME`) by the shared rules `structure-across-the-line`,
 * `structure-fee-basis` and `structure-evidence-gaps`, listed by reference. What the law pack adds is the record below
 * (each side's kinds with their headcounts and annual amounts, the offices and their lawyers) and the MSA's term. A pact
 * that imported the law pack's own two-entity map before then keeps the legacy reads until the register is imported.
 */
const sideWords = (items: readonly StructureItem[]) => {
  const kinds = new Map<string, StructureItem[]>();
  for (const item of items) kinds.set(item.kind, [...(kinds.get(item.kind) ?? []), item]);
  return (
    [...kinds.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([kind, rows]) => {
        const people = rows.filter((row) => row.headcount).reduce((total, row) => total.plus(row.headcount ?? 0), new D(0));
        const amount = rows.filter((row) => row.annualAmount).reduce((total, row) => total.plus(row.annualAmount ?? 0), new D(0));
        const extra = [people.gt(0) ? `${people.toFixed(0)} people` : '', amount.gt(0) ? `${grouped(amount)} a year` : ''].filter(Boolean);
        return `${kind.replaceAll('_', ' ')} (${rows.length}${extra.length ? `; ${extra.join(', ')}` : ''})`;
      })
      .join(', ') || 'nothing imported'
  );
};

function sharedStructureRecord(evidence: readonly PackRuleEvidence[]): PackRuleProposal[] {
  const items = structureItems(evidence);
  const regimes = ownershipRegimes(evidence);
  const register = offices(evidence);
  const states = [...new Set([...items.map((item) => item.state), ...register.map((office) => office.state)].filter(Boolean).map((state) => state.toUpperCase()))].sort();
  const regimeOfState = (state: string) => {
    const regime = regimeFor(regimes, state);
    if (!regime) return `${state}: no regime on file`;
    return `${state}: lay ownership ${(regime.layOwnership ?? 'not stated').toLowerCase()}, fee splitting ${(regime.feeSplitting ?? 'not stated').toLowerCase()} (${regimeWords(regime)})`;
  };
  const unread = items.filter((item) => item.heldBy === null);
  const cited = [...regimes.values()].map((regime) => regime.id);
  return [
    {
      key: `register:${items.length}:${states.map((state) => `${state}-${regimeFor(regimes, state)?.layOwnership ?? 'NONE'}`).join(',')}`,
      domain: 'LEGAL',
      title: 'Two-entity structure: what sits with the MSO and what with the practice',
      description:
        `From the structure register. The management services organization (MSO) holds: ${sideWords(items.filter((item) => item.heldBy === 'MANAGEMENT'))}. ` +
        `The lawyer-owned practice holds: ${sideWords(items.filter((item) => item.heldBy === 'LICENSED'))}. ` +
        (unread.length ? `${unread.length} row${unread.length === 1 ? '' : 's'} name neither side and are not read: ${unread.map((item) => item.ref).join(', ')}. ` : '') +
        (register.length ? `Offices: ${register.map((office) => `${office.office} (${office.state}, ${office.lawyers.toFixed(0)} lawyers)`).join('; ')}. ` : '') +
        `Each state's ownership regime as counsel's register states it — ${states.map(regimeOfState).join('; ')}. ` +
        'Pactlab records where each item sits and what counsel says each state requires; whether the structure complies is for counsel.',
      severity: 'INFO',
      confidence: 'HIGH',
      direction: 0,
      directionRationale: 'A record of the structure for counsel and the reviewer; items and fees across the line are drafted on their own.',
      evidenceIds: [...cited, ...register.map((office) => office.row.id), ...items.map((item) => item.id)].slice(0, MAX_CITED),
    },
  ];
}

/** The structure as imported: what sits on each side of the MSO line, and the regime of every office's state. */
export const LAW_STRUCTURE_RECORD: PackRule = {
  id: 'law-structure-record',
  version: '1',
  evidenceTypes: [LAW_ENTITY_ITEM, LAW_OFFICE, STRUCTURE_ITEM, STRUCTURE_REGIME],
  detect: ({ evidence }) => {
    if (onSharedRegister(evidence)) return sharedStructureRecord(evidence);
    // Legacy (T-210c): a pact on the law pack's own two-entity map, read as it was until the register is imported.
    const items = entityItems(evidence);
    const register = offices(evidence);
    if (items.length === 0) return [];
    const side = (entity: 'MSO' | 'PC') => {
      const kinds = new Map<string, number>();
      for (const item of items.filter((entry) => entry.entity === entity)) kinds.set(item.kind, (kinds.get(item.kind) ?? 0) + 1);
      return [...kinds.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([kind, count]) => `${kind.replaceAll('_', ' ')} (${count})`).join(', ') || 'nothing imported';
    };
    const regimes = register.map((office) => `${office.office} (${office.state}): ${REGIME_LABELS[office.regime]}`).join('; ');
    return [
      {
        key: `structure:${items.length}:${register.map((office) => `${office.office}-${office.regime}`).join(',')}`,
        domain: 'LEGAL',
        title: 'Two-entity structure: what sits with the MSO and what with the practice',
        description:
          `From the imported two-entity map and office register. The management services organization (MSO) holds: ${side('MSO')}. ` +
          `The lawyer-owned practice holds: ${side('PC')}. ` +
          (register.length ? `Offices and the ownership regime of each state, as this pack records it: ${regimes}. ` : 'No office register is imported, so no office\'s regime is read. ') +
          'Pactlab records where each item sits; whether the structure complies with each state\'s rules is for counsel.',
        severity: 'INFO',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A record of the structure for counsel and the reviewer; leaks across the line are drafted on their own.',
        evidenceIds: [...register.map((office) => office.row.id), ...items.map((item) => item.row.id)].slice(0, MAX_CITED),
      },
    ];
  },
};

/**
 * Legacy (T-210c): a practice item — legal fees, lawyers, client trust money, client files — on the MSO's side where an
 * office is under the standard prohibition, read from the law pack's own map. On the structure register,
 * `structure-across-the-line` drafts this against counsel's regime instead, and this rule drafts nothing.
 */
export const LAW_STRUCTURE_LEAKAGE: PackRule = {
  id: 'law-structure-leakage',
  version: '1',
  evidenceTypes: [LAW_ENTITY_ITEM, LAW_OFFICE, STRUCTURE_ITEM],
  detect: ({ evidence }) =>
    (onSharedRegister(evidence) ? [] : structureLeaks(evidence)).map((leak): PackRuleProposal => {
      const where = leak.unknownOffice
        ? `${leak.item.office}, an office not on the office register (read as the standard prohibition until the register names its state)`
        : leak.offices.map((office) => `${office.office} (${office.state})`).join(', ');
      const amount = leak.item.annualAmount ? ` (${grouped(leak.item.annualAmount)} a year)` : leak.item.headcount ? ` (${leak.item.headcount.toFixed(0)} people)` : '';
      return {
        key: `${leak.item.item}:${leak.kind}`,
        domain: 'LEGAL',
        title: `Practice economics on the MSO's side: ${leak.item.item}`,
        description:
          `The two-entity map puts ${PRACTICE_KIND_LABELS[leak.kind]} — “${leak.item.item}”${amount} — with the MSO, for ${where}, where the state's rule as this pack records it keeps the practice, its fees and its client money with lawyers: ${REGIME_LABELS.STANDARD}. ` +
          'The structure the deal depends on is a line between the MSO and the lawyer-owned practice; this item sits on the wrong side of it. Counsel confirms the rule and the cure (moving the item to the practice before closing).',
        severity: leak.kind === 'legal_fees' || leak.kind === 'client_trust_account' ? 'CRITICAL' : 'HIGH',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'Restructuring before closing as a condition, with a special indemnity for the period it sat on the wrong side; the reviewer prices it.',
        pricedRisk: null,
        evidenceIds: [leak.item.row.id, ...leak.offices.map((office) => office.row.id)],
      };
    }),
};

const MSA_HEADING = /management services agreement/i;
const FEE_ON_FEES = /\b(?:management|service)s? fee\b[^.]*?\b(\d+(?:\.\d+)?)\s*(?:%|per ?cent)[^.]*?\b(legal fees|fees (?:billed|collected|received)|collections|collected fees|gross revenue|revenue|receipts)\b/i;
const TERMINATION = /\bterminat\w*\b[^.]*\b(?:without cause|for convenience|at any time)\b[^.]*?\b(\d+)\s*days\b|\b(\d+)\s*days\b[^.]*\bterminat\w*\b[^.]*\b(?:without cause|for convenience)\b/i;

/**
 * The management services agreement: the practice able to end it on short notice; and, for a pact still on the law
 * pack's own map (legacy, T-210c), a fee set as a share of legal fees. On the structure register the fee basis is the
 * register's, read against counsel's regime by `structure-fee-basis`, so one defect drafts once.
 */
export const LAW_MSA_TERMS: PackRule = {
  id: 'law-msa-terms',
  version: '1',
  evidenceTypes: [LAW_ENTITY_ITEM, LAW_OFFICE, STRUCTURE_ITEM],
  readsDocuments: true,
  detect: ({ evidence, pages }) => {
    const msa = new Set(pages.filter((page) => page.pageNumber === 1 && MSA_HEADING.test(page.text.split('\n').find((line) => line.trim()) ?? '')).map((page) => page.documentId));
    const msaPages = pages.filter((page) => msa.has(page.documentId));
    if (msaPages.length === 0) return [];
    const shared = onSharedRegister(evidence);
    const register = offices(evidence);
    const standard = register.filter((office) => office.regime === 'STANDARD');
    const feeItems = shared ? [] : entityItems(evidence).filter((item) => item.kind === 'management_fee');
    const agreements = structureItems(evidence).filter((item) => item.kind === 'services_agreement').map((item) => item.id);
    const out: PackRuleProposal[] = [];
    for (const page of msaPages) {
      for (const sentence of sentences(page.text)) {
        const fee = FEE_ON_FEES.exec(sentence);
        if (fee && !shared && (standard.length > 0 || register.length === 0)) {
          out.push({
            key: `fee:${page.documentId}`,
            domain: 'LEGAL',
            title: `MSA fee set as a share of the practice's fees (${fee[1]}%)`,
            description:
              `The management services agreement sets the MSO's fee as ${fee[1]}% of the practice's ${fee[2]}: “${sentence}” ` +
              (standard.length
                ? `Offices under the standard prohibition (${standard.map((office) => `${office.office}, ${office.state}`).join('; ')}) bar a nonlawyer from sharing legal fees, as this pack records the rule; a fee that moves with legal fees is where that line is usually tested. `
                : 'No office register is imported, so no state is read; the fee basis is shown for counsel. ') +
              'Counsel confirms whether the basis holds in each state (a fixed or cost-plus fee is the usual alternative).',
            severity: 'HIGH',
            confidence: 'HIGH',
            direction: -1,
            directionRationale: 'A fee basis restructured before closing, or an indemnity for fees already paid on it; the reviewer prices it.',
            pricedRisk: null,
            evidenceIds: [...feeItems.map((item) => item.row.id), ...standard.map((office) => office.row.id)].slice(0, MAX_CITED),
            quotes: [quoteOf(page, sentence)],
          });
        }
        const end = TERMINATION.exec(sentence);
        const days = Number(end?.[1] ?? end?.[2]);
        if (end && days <= 365) {
          out.push({
            key: `termination:${page.documentId}`,
            domain: 'LEGAL',
            title: `MSA terminable without cause on ${days} days' notice`,
            description: `The management services agreement can be ended without cause on ${days} days' notice: “${sentence}” The platform's economics run through this agreement; a practice that can walk away on short notice takes them with it.`,
            severity: 'HIGH',
            confidence: 'HIGH',
            direction: -1,
            directionRationale: 'A longer term and for-cause termination as a closing condition, or a haircut to the earnings the MSO can count on.',
            evidenceIds: shared ? agreements.slice(0, MAX_CITED) : feeItems.map((item) => item.row.id),
            quotes: [quoteOf(page, sentence)],
          });
        }
      }
    }
    return [...new Map(out.map((proposal) => [proposal.key, proposal])).values()];
  },
};

// ---- 2. Revenue quality: realization, collection, ageing, fee mix, carrier panels ----

export const LAW_DRIVERS = {
  fees: { key: 'fees', label: 'Fees billed', unit: 'MONEY', evidenceType: LAW_BILLING_MONTH, mode: 'SUM', numerator: ['billed'], formula: 'Σ fees billed in the year' },
  realization: { key: 'realization', label: 'Realization', unit: 'RATIO', evidenceType: LAW_BILLING_MONTH, mode: 'RATIO', numerator: ['billed'], denominator: ['standard_value'], formula: 'Σ fees billed ÷ Σ standard value of the time worked in the year' },
  collection: { key: 'collection', label: 'Collection', unit: 'RATIO', evidenceType: LAW_BILLING_MONTH, mode: 'RATIO', numerator: ['collected'], denominator: ['billed'], formula: 'Σ cash collected ÷ Σ fees billed in the year' },
} as const satisfies Record<string, DriverSpec>;

export const LAW_KEY_EXPENSES: readonly KeyExpense[] = [
  { key: 'lawyers', label: 'Lawyer and staff compensation', pattern: /\b(?:salar\w*|compensation|attorneys?|associates?|lawyers?|staff|payroll)\b/i },
  { key: 'contract_attorneys', label: 'Contract attorneys', pattern: /\bcontract (?:attorneys?|lawyers?)\b/i },
  { key: 'malpractice', label: 'Malpractice insurance', pattern: /\b(?:malpractice|professional liability)\b/i },
  { key: 'occupancy', label: 'Rent and occupancy', pattern: /\b(?:rent|occupancy|premises)\b/i },
];

export const LAW_HISTORY: PackHistorySpec = {
  drivers: [LAW_DRIVERS.fees, LAW_DRIVERS.realization, LAW_DRIVERS.collection],
  keyExpenses: LAW_KEY_EXPENSES,
  driverImport: 'LAW_MATTER_BILLING',
  driverLabel: 'Fees by client and originator',
  driverWhat: 'fee history (billed, standard value and collected by month)',
  keyDriver: 'realization',
};

/** Realization falling every year by this much or more, first year to last (2 points). */
export const REALIZATION_DECLINE_POINTS = '0.02';
/** Collection falling every year by this much or more, first year to last (3 points). */
export const COLLECTION_DECLINE_POINTS = '0.03';
/** Fewest consecutive years a trend needs: two moves in the same direction. */
const TREND_MIN_YEARS = 3;

/** The latest run of consecutive years with a value. */
function latestRun(years: readonly DriverYear[]): DriverYear[] {
  const run: DriverYear[] = [];
  for (const year of [...years].filter((entry) => entry.value !== null).reverse()) {
    const next = run[0];
    if (next && Number(next.year) !== Number(year.year) + 1) break;
    run.unshift(year);
  }
  return run;
}

const falling = (run: readonly DriverYear[]) => run.slice(1).every((year, index) => new D(year.value as string).lt(new D(run[index]?.value as string)));
const rising = (run: readonly DriverYear[]) => run.slice(1).every((year, index) => new D(year.value as string).gt(new D(run[index]?.value as string)));

/**
 * Realization falling every year across three or more years — and, when fees billed grew every one of those years,
 * the defect the headline hides: reported revenue growing while each hour of work bills for less. Every year's
 * figure is stated and its rows cited.
 */
export const LAW_REALIZATION_TREND: PackRule = {
  id: 'law-realization-trend',
  version: '1',
  evidenceTypes: [LAW_BILLING_MONTH],
  detect: ({ evidence }) => {
    const history = packHistory(LAW_HISTORY, evidence);
    const run = latestRun(history.drivers.get('realization') ?? []);
    if (run.length < TREND_MIN_YEARS || !falling(run)) return [];
    const first = new D(run[0]?.value as string);
    const last = new D(run.at(-1)?.value as string);
    if (first.minus(last).lt(REALIZATION_DECLINE_POINTS)) return [];
    const fees = (history.drivers.get('fees') ?? []).filter((year) => run.some((entry) => entry.year === year.year));
    const feesGrew = fees.length === run.length && rising(fees);
    const span = `${fy(run[0]?.year ?? '')}–${fy(run.at(-1)?.year ?? '')}`;
    const path = run.map((year) => `${fy(year.year)} ${percent(new D(year.value as string))}`).join(', ');
    const feePath = fees.map((year) => `${fy(year.year)} ${grouped(new D(year.value as string))}`).join(', ');
    return [
      {
        key: `realization:${run[0]?.year}-${run.at(-1)?.year}`,
        domain: 'FINANCIAL',
        title: feesGrew ? `Revenue growing while realization falls, ${span}` : `Realization falling every year, ${span}`,
        description:
          `From the imported fee history, by year (${LAW_DRIVERS.realization.formula}): ${path} — down ${points(first.minus(last))}, every year. ` +
          (feesGrew ? `Over the same years fees billed grew every year (${feePath}), so the headline hides it: each hour of work bills for less, and growth is coming from more hours or more lawyers, not from the rates clients and carriers accept. ` : '') +
          'Carry the latest year\'s realization, not the average, into the scenarios; ask the seller which clients and fee arrangements drive the write-downs.',
        severity: feesGrew ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'A haircut to the earnings the price rests on; the reviewer sizes it in the scenarios.',
        pricedRisk: null,
        evidenceIds: citeByYear(run),
      },
    ];
  },
};

/** Collection (cash ÷ fees billed) falling every year across three or more years. */
export const LAW_COLLECTION_TREND: PackRule = {
  id: 'law-collection-trend',
  version: '1',
  evidenceTypes: [LAW_BILLING_MONTH],
  detect: ({ evidence }) => {
    const run = latestRun(packHistory(LAW_HISTORY, evidence).drivers.get('collection') ?? []);
    if (run.length < TREND_MIN_YEARS || !falling(run)) return [];
    const first = new D(run[0]?.value as string);
    const last = new D(run.at(-1)?.value as string);
    if (first.minus(last).lt(COLLECTION_DECLINE_POINTS)) return [];
    const span = `${fy(run[0]?.year ?? '')}–${fy(run.at(-1)?.year ?? '')}`;
    return [
      {
        key: `collection:${run[0]?.year}-${run.at(-1)?.year}`,
        domain: 'FINANCIAL',
        title: `Collection falling every year, ${span}`,
        description: `From the imported fee history, by year (${LAW_DRIVERS.collection.formula}): ${run.map((year) => `${fy(year.year)} ${percent(new D(year.value as string))}`).join(', ')} — down ${points(first.minus(last))}. Billed fees are converting to cash more slowly each year; read it with the receivables ageing.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        pricedRisk: null,
        evidenceIds: citeByYear(run),
      },
    ];
  },
};

/** WIP or receivables over 90 days this many times the year before's or more. */
export const LAW_AGEING_DRIFT_FACTOR = '1.5';

/** Unbilled WIP or receivables over 90 days drifting up year on year, priced into working capital. */
export const LAW_AGEING_DRIFT: PackRule = {
  id: 'law-ageing-drift',
  version: '1',
  evidenceTypes: [LAW_AGEING_BAND, 'billing.invoice_line'],
  detect: ({ evidence }) => {
    const reports = ageingByYear(evidence);
    const currency = billingCurrency(evidence);
    const out: PackRuleProposal[] = [];
    for (const ledger of ['wip', 'ar'] as const) {
      const series = reports.filter((report) => report.ledger === ledger);
      for (let index = 1; index < series.length; index += 1) {
        const before = series[index - 1];
        const after = series[index];
        if (!before || !after || !before.over90.gt(0) || Number(after.asOf.slice(0, 4)) !== Number(before.asOf.slice(0, 4)) + 1) continue;
        const factor = after.over90.div(before.over90);
        if (factor.lt(LAW_AGEING_DRIFT_FACTOR)) continue;
        const increase = after.over90.minus(before.over90);
        const label = ledger === 'wip' ? 'Unbilled WIP' : 'Receivables';
        out.push({
          key: `${ledger}:${after.asOf}`,
          domain: 'FINANCIAL',
          title: `${label} over 90 days up ${factor.toFixed(1)}× in a year, ${fy(before.asOf.slice(0, 4))}–${fy(after.asOf.slice(0, 4))}`,
          description: `${label} older than 90 days: ${grouped(before.over90)} at ${before.asOf}, ${grouped(after.over90)} at ${after.asOf} (of ${grouped(after.total)}). Old work in progress and unpaid bills are where write-offs come from; the ${grouped(increase)} increase is priced into working capital.`,
          severity: factor.gte(2) ? 'HIGH' : 'MEDIUM',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: currency ? { type: 'PRICE_REDUCTION', currency, low: increase.div(2).toFixed(2), high: increase.toFixed(2), basis: `Half to all of the increase in ${label.toLowerCase()} over 90 days, ${before.asOf} to ${after.asOf}.` } : null,
          evidenceIds: [...before.rows, ...after.rows].map((row) => row.id).slice(0, MAX_CITED),
        });
      }
    }
    return out;
  },
};

/** The fee mix — hourly, contingency, flat and subscription — with the risk read each carries, over the trailing twelve months. */
export const LAW_FEE_MIX: PackRule = {
  id: 'law-fee-mix',
  version: '1',
  evidenceTypes: [LAW_BILLING_MONTH],
  detect: ({ evidence }) => {
    const window = trailingWindow(billingRows(evidence));
    if (!window?.complete) return [];
    const shares = sharesBy(window.rows, (row) => row.arrangement);
    const known = (FEE_ARRANGEMENTS as readonly string[]);
    const lines = shares.map((share) => `${share.key} ${percent(share.share)}${known.includes(share.key) ? ` — ${FEE_MIX_READ[share.key as (typeof FEE_ARRANGEMENTS)[number]]}` : ''}`);
    const contingency = shares.find((share) => share.key === 'contingency');
    return [
      {
        key: `mix:${window.months.at(-1)}`,
        domain: 'FINANCIAL',
        title: `Fee mix, twelve months to ${window.months.at(-1)}`,
        description:
          `Fees billed by arrangement over the twelve months to ${window.months.at(-1)}, from the imported fee export: ${lines.join('; ')}.` +
          (contingency && contingency.share.gte('0.25') ? ' With a quarter or more on contingency, read revenue over several years, not one.' : ''),
        severity: 'INFO',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'The split is a record for the scenarios; its risk read is stated, not priced.',
        evidenceIds: shares.flatMap((share) => share.rows.slice(0, 10).map((row) => row.row.id)).slice(0, MAX_CITED),
      },
    ];
  },
};

/** One insurance carrier's panel at this share of trailing fees or more. */
export const PANEL_CONCENTRATION_SHARE = '0.25';

/** For a defence firm, the carriers whose panels send the work: one at a quarter of fees or more. */
export const LAW_PANEL_CONCENTRATION: PackRule = {
  id: 'law-panel-concentration',
  version: '1',
  evidenceTypes: [LAW_BILLING_MONTH],
  detect: ({ evidence }) => {
    const window = trailingWindow(billingRows(evidence));
    if (!window?.complete) return [];
    const total = sumOf(window.rows, (row) => row.billed);
    const panel = sharesBy(window.rows.filter((row) => row.panel), (row) => row.client).map((share) => ({ ...share, share: total.gt(0) ? share.billed.div(total) : new D(0) }));
    const top = panel[0];
    if (!top || top.share.lt(PANEL_CONCENTRATION_SHARE)) return [];
    const panelShare = sumOf(panel, (share) => share.billed).div(total);
    return [
      {
        key: `${top.key}:${window.months.at(-1)}`,
        domain: 'COMMERCIAL',
        title: `One carrier panel is ${percent(top.share)} of fees: ${top.key}`,
        description: `${top.key} sends ${percent(top.share)} of fees billed in the twelve months to ${window.months.at(-1)} through its panel; panel work overall is ${percent(panelShare)}. A carrier can cut a panel, or its rates, at its guidelines' next review; read the panel's rate history with it.`,
        severity: top.share.gte('0.35') ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'A concentration sensitivity in the scenarios; the reviewer sizes it.',
        pricedRisk: null,
        evidenceIds: top.rows.slice(0, MAX_CITED).map((row) => row.row.id),
      },
    ];
  },
};

/** A carrier's partner rate cut, or held flat for three years or more. */
export const LAW_PANEL_RATES: PackRule = {
  id: 'law-panel-rates',
  version: '1',
  evidenceTypes: [LAW_PANEL_RATE],
  detect: ({ evidence }) => {
    const out: PackRuleProposal[] = [];
    for (const series of panelRates(evidence).filter((entry) => entry.timekeeper === 'partner')) {
      const path = series.years.map((year) => `${year.year} ${year.rate.toFixed(2)}`).join(', ');
      const cut = series.years.findIndex((year, index) => index > 0 && year.rate.lt(series.years[index - 1]?.rate ?? year.rate));
      if (cut > 0) {
        out.push({
          key: `${series.carrier}:cut:${series.years[cut]?.year}`,
          domain: 'COMMERCIAL',
          title: `Panel rate cut by ${series.carrier}, ${series.years[cut]?.year}`,
          description: `${series.carrier}'s panel partner rate, from the imported rate history: ${path}. It was cut in ${series.years[cut]?.year}.`,
          severity: 'MEDIUM',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: null,
          evidenceIds: series.years.map((year) => year.row.id),
        });
        continue;
      }
      let flat = 1;
      for (let index = series.years.length - 1; index > 0 && series.years[index]?.rate.eq(series.years[index - 1]?.rate ?? -1); index -= 1) flat += 1;
      if (flat >= 3) {
        const held = series.years.slice(-flat);
        out.push({
          key: `${series.carrier}:flat:${held[0]?.year}-${held.at(-1)?.year}`,
          domain: 'COMMERCIAL',
          title: `Panel rate held flat by ${series.carrier}, ${held[0]?.year}–${held.at(-1)?.year}`,
          description: `${series.carrier}'s panel partner rate, from the imported rate history: ${path}. Unchanged for ${flat} years: in real terms it is falling, and growth on this panel comes from volume, not rate.`,
          severity: 'LOW',
          confidence: 'HIGH',
          direction: 0,
          directionRationale: 'A watch item for the growth assumption; the reviewer decides whether to haircut it.',
          evidenceIds: series.years.map((year) => year.row.id),
        });
      }
    }
    return out;
  },
};

// ---- 3. Rainmakers: origination and what retains them ----

/** The top two originators together at this share of originations or more. */
export const ORIGINATION_TOP_TWO_SHARE = '0.5';
/** An originator at this share or more is a rainmaker whose retention is read. */
export const LAW_RAINMAKER_SHARE = '0.15';
/** An age at which retention is read with succession in view. */
export const SUCCESSION_AGE = 60;

const ageOf = (partner: Partner | undefined) => (partner?.age ? `age ${partner.age.toFixed(0)}` : 'age not on the register');
const tenureOf = (partner: Partner | undefined) => (partner?.tenure ? `${partner.tenure.toFixed(0)} years at the firm` : 'tenure not on the register');

/** The top two originating partners carrying half the originations or more. */
export const LAW_ORIGINATION_CONCENTRATION: PackRule = {
  id: 'law-origination-concentration',
  version: '1',
  evidenceTypes: [LAW_BILLING_MONTH, LAW_PARTNER],
  detect: ({ evidence }) => {
    const window = trailingWindow(billingRows(evidence));
    if (!window?.complete) return [];
    const shares = sharesBy(window.rows, (row) => row.originator);
    const [first, second] = shares;
    if (!first || !second) return [];
    const combined = first.share.plus(second.share);
    if (combined.lt(ORIGINATION_TOP_TWO_SHARE)) return [];
    const register = new Map(partners(evidence).map((partner) => [partner.ref, partner]));
    const describe = (share: (typeof shares)[number]) => `${share.key} ${percent(share.share)} (${ageOf(register.get(share.key))}, ${tenureOf(register.get(share.key))})`;
    const both = [first, second].map((share) => register.get(share.key)).filter((partner): partner is Partner => Boolean(partner));
    return [
      {
        key: `${first.key}+${second.key}:${window.months.at(-1)}`,
        domain: 'PEOPLE',
        title: `Two originators carry ${percent(combined)} of the work`,
        description:
          `Fees by originating partner over the twelve months to ${window.months.at(-1)}, from the imported fee export: ${describe(first)}, ${describe(second)}. ` +
          (both.length === 2 && both.every((partner) => partner.age?.gte(SUCCESSION_AGE)) ? `Both are ${SUCCESSION_AGE} or over, so succession, not only retention, is in view. ` : '') +
          'Clients follow the lawyer who brought them; read what retains each of them before the price assumes the book stays.',
        severity: combined.gte('0.6') ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'A concentration sensitivity and a retention structure (equity, guarantees, earn-outs), sized by the reviewer.',
        pricedRisk: null,
        evidenceIds: [...first.rows.slice(0, 15), ...second.rows.slice(0, 15)].map((row) => row.row.id).concat(both.map((partner) => partner.row.id)),
      },
    ];
  },
};

/**
 * What retains each rainmaker. Restrictive covenants are largely unenforceable against lawyers — most states adopt a
 * version of ABA Model Rule 5.6, which bars agreements restricting a lawyer's right to practise after leaving — so a
 * retention case that rests on a non-compete alone, or on nothing, is a structural finding, never a comfort. Equity
 * in the MSO or a compensation guarantee is what the register can show instead.
 */
export const LAW_RAINMAKER_RETENTION: PackRule = {
  id: 'law-rainmaker-retention',
  version: '1',
  evidenceTypes: [LAW_BILLING_MONTH, LAW_PARTNER],
  detect: ({ evidence }) => {
    const register = new Map(partners(evidence).map((partner) => [partner.ref, partner]));
    if (register.size === 0) return [];
    const window = trailingWindow(billingRows(evidence));
    if (!window?.complete) return [];
    const shares = sharesBy(window.rows, (row) => row.originator);
    const rainmakers = shares.filter((share, index) => index < 2 || share.share.gte(LAW_RAINMAKER_SHARE));
    const out: PackRuleProposal[] = [];
    for (const share of rainmakers) {
      const partner = register.get(share.key);
      if (!partner || partner.msoEquity || partner.guaranteeYears.gt(0)) continue;
      const older = partner.age?.gte(SUCCESSION_AGE) ?? false;
      out.push({
        key: `${share.key}:${partner.nonCompete ? 'covenant' : 'nothing'}`,
        domain: 'PEOPLE',
        title: partner.nonCompete ? `Retention of ${share.key} rests on a non-compete` : `Nothing on the register retains ${share.key}`,
        description:
          `${share.key} originates ${percent(share.share)} of fees (twelve months to ${window.months.at(-1)}; ${ageOf(partner)}, ${tenureOf(partner)}). The partner register shows no MSO equity and no compensation guarantee` +
          (partner.nonCompete
            ? '; what binds them is a non-compete. Covenants that restrict a lawyer from practising after leaving are largely unenforceable — most states adopt a version of ABA Model Rule 5.6 — so this is not retention: the book can leave with the lawyer.'
            : ', and no covenant either.') +
          (older ? ` At ${partner.age?.toFixed(0)}, succession is in view as well.` : '') +
          ' Retention that holds is economic: equity in the MSO, a guarantee, or an earn-out tied to the book staying.',
        severity: older ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        directionRationale: 'A retention structure as a closing condition, or a holdback or earn-out tied to the book; the reviewer prices it.',
        pricedRisk: null,
        evidenceIds: [partner.row.id, ...share.rows.slice(0, 20).map((row) => row.row.id)],
      });
    }
    return out;
  },
};

// ---- 4. Conflicts ----

/** An open matter in which the target acts against a client of the platform, not cleared and with no waiver on file. */
export const LAW_CONFLICTS_CHECK: PackRule = {
  id: 'law-conflicts',
  version: '1',
  evidenceTypes: [LAW_CONFLICT_HIT],
  detect: ({ evidence }) =>
    unresolvedAdverse(evidence).map((row) => ({
      key: row.canonical['hit_id'] ?? row.id,
      domain: 'LEGAL',
      title: `Open matter adverse to a platform client: ${row.canonical['target_client'] ?? ''} against ${row.canonical['platform_client'] ?? ''}`,
      description: `The conflicts check of ${row.canonical['checked_on'] ?? ''} (hit ${row.canonical['hit_id'] ?? ''}) records an open matter in which the target acts for ${row.canonical['target_client'] ?? ''} adverse to ${row.canonical['platform_client'] ?? ''}, an existing client of the platform, marked ${row.canonical['resolution'] ?? 'unresolved'}. It has to be resolved — informed consent from both clients, or one matter declined — before the firms combine; whether consent is available is for counsel.`,
      severity: 'HIGH',
      confidence: 'HIGH',
      direction: -1,
      directionRationale: 'Resolution as a closing condition; revenue from a matter that must be declined comes off the scenarios.',
      pricedRisk: null,
      evidenceIds: [row.id],
    })),
};

// ---- 5. Compliance: trust accounts, malpractice cover, bar records ----

/** A trust account month with no reconciliation, or balances that do not agree three ways: a noted gap, never a clean pass. */
export const LAW_TRUST_RECONCILIATION_CHECK: PackRule = {
  id: 'law-trust-reconciliation',
  version: '1',
  evidenceTypes: [LAW_TRUST_RECONCILIATION],
  detect: ({ evidence }) =>
    trustGaps(evidence).map((gap) => {
      const count = gap.missing.length + gap.unreconciled.length;
      const parts = [
        gap.missing.length ? `no record for ${gap.missing.join(', ')}` : '',
        ...gap.unreconciled.map((entry) => `${entry.month}: ${entry.differences}`),
      ].filter(Boolean);
      const cited = gap.unreconciled.length ? gap.unreconciled.map((entry) => entry.row.id) : gap.rows.map((row) => row.id);
      return {
        key: `${gap.account}:${[...gap.missing, ...gap.unreconciled.map((entry) => entry.month)].join(',')}`,
        domain: 'REGULATORY',
        title: `Trust account reconciliation gap: ${gap.account}, ${count} month${count === 1 ? '' : 's'}`,
        description: `The imported trust reconciliations for ${gap.account} run ${gap.from} to ${gap.to}. Not a clean pass: ${parts.join('; ')}. A three-way reconciliation — bank, trust book and client ledgers agreeing, each month — is what shows client money is intact; ask the seller for the missing reconciliations before signing.`,
        severity: 'HIGH',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A noted gap the seller closes before signing; a shortfall it uncovers is priced on its own.',
        evidenceIds: cited.slice(0, MAX_CITED),
      } satisfies PackRuleProposal;
    }),
};

const POLICY_HEADING = /\b(?:professional liability|malpractice)\b/i;
const CLAIMS_MADE = /\bclaims[- ]made\b/i;
const TAIL = /\b(?:extended reporting period|tail (?:coverage|policy|endorsement)|reporting endorsement)\b/i;

/** A claims-made malpractice policy with no extended reporting period (tail) on file. */
export const LAW_MALPRACTICE_COVERAGE: PackRule = {
  id: 'law-malpractice-coverage',
  version: '1',
  evidenceTypes: [LAW_PARTNER],
  readsDocuments: true,
  detect: ({ pages }) => {
    const policies = new Set(pages.filter((page) => page.pageNumber === 1 && POLICY_HEADING.test(page.text.split('\n').find((line) => line.trim()) ?? '') && /\bpolicy\b/i.test(page.text)).map((page) => page.documentId));
    const out: PackRuleProposal[] = [];
    for (const documentId of policies) {
      const policyPages = pages.filter((page) => page.documentId === documentId);
      const claimsMade = policyPages.flatMap((page) => sentences(page.text).filter((sentence) => CLAIMS_MADE.test(sentence)).map((sentence) => ({ page, sentence })))[0];
      const tail = policyPages.some((page) => sentences(page.text).some((sentence) => TAIL.test(sentence) && !/\bno\b|\bnot\b/i.test(sentence)));
      if (!claimsMade || tail) continue;
      out.push({
        key: `tail:${documentId}`,
        domain: 'REGULATORY',
        title: 'Claims-made malpractice policy with no tail on file',
        description: `The firm's professional liability policy is written on a claims-made basis: “${claimsMade.sentence}” No extended reporting period (tail) is described in it. Claims for work done before closing that are made after the policy ends are covered only by a tail; confirm one is bought, and by whom, before closing.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'Tail coverage as a closing condition; its premium is a cost the reviewer adds if the seller will not bear it.',
        evidenceIds: [],
        quotes: [quoteOf(claimsMade.page, claimsMade.sentence)],
      });
    }
    return out;
  },
};

/** A partner not in active standing with the bar, or with public discipline on record. */
export const LAW_BAR_STANDING: PackRule = {
  id: 'law-bar-standing',
  version: '1',
  evidenceTypes: [LAW_PARTNER],
  detect: ({ evidence }) =>
    partners(evidence)
      .filter((partner) => partner.barStatus !== 'active' || (partner.discipline && !/^(?:none|n\/a|-)?$/i.test(partner.discipline)))
      .map((partner): PackRuleProposal => {
        const suspended = partner.barStatus === 'suspended';
        const discipline = partner.discipline && !/^(?:none|n\/a|-)?$/i.test(partner.discipline) ? partner.discipline : null;
        return {
          key: `${partner.ref}:${partner.barStatus}:${discipline ?? ''}`,
          domain: 'REGULATORY',
          title: suspended ? `Partner ${partner.ref} suspended by the bar` : discipline ? `Public discipline on record: ${partner.ref}` : `Partner ${partner.ref} not in active bar standing`,
          description: `The partner register records ${partner.ref} as ${partner.barStatus}${discipline ? `, with public discipline: ${discipline}` : ''}. Confirm against the bar's own record and ask the seller what it concerned; a suspended lawyer cannot practise, or own a practice.`,
          severity: suspended ? 'HIGH' : 'LOW',
          confidence: 'HIGH',
          direction: suspended ? -1 : 0,
          directionRationale: suspended ? 'The partner\'s book and role restructured before closing; the reviewer prices it.' : 'Put to the seller and counsel; it moves value only when they say it does.',
          ...(suspended ? { pricedRisk: null } : {}),
          evidenceIds: [partner.row.id],
        };
      }),
};

// ---- The P&L across every year ----

export const [LAW_PNL_TREND, LAW_PNL_MARGIN_DRIFT, LAW_PNL_EXPENSE_OUTPACING] = pnlTrendRules('law', LAW_KEY_EXPENSES) as [PackRule, PackRule, PackRule];

export const LAW_RULES: readonly PackRule[] = [
  LAW_STRUCTURE_RECORD,
  ...STRUCTURE_RULES,
  LAW_STRUCTURE_LEAKAGE,
  LAW_MSA_TERMS,
  LAW_REALIZATION_TREND,
  LAW_COLLECTION_TREND,
  LAW_AGEING_DRIFT,
  LAW_FEE_MIX,
  LAW_PANEL_CONCENTRATION,
  LAW_PANEL_RATES,
  LAW_ORIGINATION_CONCENTRATION,
  LAW_RAINMAKER_RETENTION,
  LAW_CONFLICTS_CHECK,
  LAW_TRUST_RECONCILIATION_CHECK,
  LAW_MALPRACTICE_COVERAGE,
  LAW_BAR_STANDING,
  LAW_PNL_TREND,
  LAW_PNL_MARGIN_DRIFT,
  LAW_PNL_EXPENSE_OUTPACING,
  // The recent run against the long run (T-185): quiet until ten years or more are read.
  recentRunRule('law', LAW_HISTORY),
];

