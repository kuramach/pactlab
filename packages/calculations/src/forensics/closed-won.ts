import { D, parseDecimal } from '../metrics/decimal';
import { FORENSIC_THRESHOLDS, normalizeEntityName } from './checks';
import { FORENSICS_VERSION } from './types';
import { quarterOf, triangulate, type PeriodFigure, type TriangulationOutcome } from './triangulation';

/**
 * CRM closed-won against the ledger's first invoices (T-200g, ADR 0078 §3d): a customer the CRM says was
 * won should be invoiced for it, in the quarter it was won or the next one. Deterministic; decimal only.
 *
 * Conventions, stated with every result:
 * - **New business only.** Each customer counts once, in the quarter it was first won: the won amount of
 *   every deal it closed in that quarter. A later expansion or renewal has no first invoice to meet.
 * - **The first invoice** is the customer's earliest non-voided invoice in the ledger (every invoice on that
 *   date). It meets the win when it falls in the won quarter or up to `CLOSED_WON_LAG_QUARTERS` after; an
 *   invoice before the win, or later than that, is not the deal's, and the customer adds nothing to the
 *   ledger side.
 * - **The same customer** is matched by name after `normalizeEntityName` (case, punctuation, legal suffixes).
 *   A deal or invoice without a customer name is left out and counted.
 * - **A quarter is compared only once its window has closed** (the lag quarter ended before `asOf`), so a
 *   deal won last month is never a mismatch for want of an invoice yet.
 * - **One currency.** When the two sides state different currencies the comparison is NOT_AVAILABLE; no
 *   rate is applied here.
 * - Names are used to match only; the result carries quarters, figures and evidence ids, never a name.
 */
export const CLOSED_WON_LAG_QUARTERS = 1;

export interface CrmWonDeal {
  readonly evidenceId: string;
  /** The account name as the CRM states it; null when the deal has no account. */
  readonly customerName: string | null;
  /** The close date, YYYY-MM-DD. */
  readonly closeDate: string;
  /** Decimal string in the CRM's currency. */
  readonly amount: string;
  /** ISO 4217 code where the CRM states one. */
  readonly currency?: string | null;
}

export interface FirstInvoiceCandidate {
  readonly evidenceId: string;
  readonly customerName: string | null;
  readonly txnDate: string;
  readonly amount: string;
  readonly currency?: string | null;
  readonly voided: boolean;
}

export interface ClosedWonInput {
  readonly crm: { readonly system: string; readonly sourceKey: string; readonly deals: readonly CrmWonDeal[] };
  readonly ledger: { readonly system: string; readonly sourceKey: string; readonly invoices: readonly FirstInvoiceCandidate[] };
  /** Usually the pull time: quarters whose lag window has not closed by then are not compared. */
  readonly asOf: Date;
  readonly tolerance?: string;
}

const MAX_EVIDENCE_PER_PERIOD = 10;

/** The quarter `n` after `quarter` (`2025-Q4` + 1 is `2026-Q1`). */
export function addQuarters(quarter: string, n: number): string {
  const index = Number(quarter.slice(0, 4)) * 4 + (Number(quarter.slice(6)) - 1) + n;
  return `${Math.floor(index / 4)}-Q${(index % 4) + 1}`;
}

/** The first day after a quarter ends, YYYY-MM-DD. */
function dayAfter(quarter: string): string {
  const next = addQuarters(quarter, 1);
  return `${next.slice(0, 4)}-${String((Number(next.slice(6)) - 1) * 3 + 1).padStart(2, '0')}-01`;
}

/** Both sides by won quarter, ready for `triangulate`, with what was left out. */
export function closedWonSides(input: ClosedWonInput): {
  readonly crm: PeriodFigure[];
  readonly ledger: PeriodFigure[];
  readonly customers: number;
  readonly unnamed: number;
  readonly openQuarters: number;
} {
  const asOf = input.asOf.toISOString().slice(0, 10);
  let unnamed = 0;
  // Each customer's first won quarter and the deals won in it.
  const won = new Map<string, { quarter: string; amount: InstanceType<typeof D>; evidenceIds: string[] }>();
  const deals = [...input.crm.deals].sort((a, b) => (a.closeDate < b.closeDate ? -1 : a.closeDate > b.closeDate ? 1 : a.evidenceId < b.evidenceId ? -1 : 1));
  for (const deal of deals) {
    const name = deal.customerName ? normalizeEntityName(deal.customerName) : '';
    const amount = parseDecimal(deal.amount);
    if (!name) {
      unnamed += 1;
      continue;
    }
    if (!amount || !/^\d{4}-\d{2}-\d{2}$/.test(deal.closeDate)) continue;
    const quarter = quarterOf(deal.closeDate);
    const entry = won.get(name);
    if (!entry) won.set(name, { quarter, amount, evidenceIds: [deal.evidenceId] });
    else if (entry.quarter === quarter) won.set(name, { quarter, amount: entry.amount.plus(amount), evidenceIds: [...entry.evidenceIds, deal.evidenceId] });
  }
  // Each customer's first invoice date and every invoice on it.
  const first = new Map<string, { date: string; amount: InstanceType<typeof D>; evidenceIds: string[] }>();
  for (const invoice of input.ledger.invoices) {
    if (invoice.voided) continue;
    const name = invoice.customerName ? normalizeEntityName(invoice.customerName) : '';
    const amount = parseDecimal(invoice.amount);
    if (!name) {
      unnamed += 1;
      continue;
    }
    if (!amount || !/^\d{4}-\d{2}-\d{2}$/.test(invoice.txnDate)) continue;
    const entry = first.get(name);
    if (!entry || invoice.txnDate < entry.date) first.set(name, { date: invoice.txnDate, amount, evidenceIds: [invoice.evidenceId] });
    else if (invoice.txnDate === entry.date) first.set(name, { date: entry.date, amount: entry.amount.plus(amount), evidenceIds: [...entry.evidenceIds, invoice.evidenceId] });
  }
  const crm = new Map<string, { amount: InstanceType<typeof D>; evidenceIds: string[] }>();
  const ledger = new Map<string, { amount: InstanceType<typeof D>; evidenceIds: string[] }>();
  const open = new Set<string>();
  let customers = 0;
  for (const [name, deal] of won) {
    if (dayAfter(addQuarters(deal.quarter, CLOSED_WON_LAG_QUARTERS)) > asOf) {
      open.add(deal.quarter);
      continue;
    }
    customers += 1;
    const left = crm.get(deal.quarter) ?? { amount: new D(0), evidenceIds: [] };
    crm.set(deal.quarter, { amount: left.amount.plus(deal.amount), evidenceIds: [...left.evidenceIds, ...deal.evidenceIds] });
    const invoice = first.get(name);
    const invoiced = invoice ? quarterOf(invoice.date) : null;
    const meets = invoiced !== null && invoiced >= deal.quarter && invoiced <= addQuarters(deal.quarter, CLOSED_WON_LAG_QUARTERS);
    const right = ledger.get(deal.quarter) ?? { amount: new D(0), evidenceIds: [] };
    ledger.set(deal.quarter, meets && invoice ? { amount: right.amount.plus(invoice.amount), evidenceIds: [...right.evidenceIds, ...invoice.evidenceIds] } : right);
  }
  const figures = (rows: Map<string, { amount: InstanceType<typeof D>; evidenceIds: string[] }>) =>
    [...rows]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([period, row]) => ({ period, amount: row.amount.toFixed(), evidenceIds: row.evidenceIds.slice(0, MAX_EVIDENCE_PER_PERIOD) }));
  return { crm: figures(crm), ledger: figures(ledger), customers, unnamed, openQuarters: open.size };
}

/**
 * The CRM's new-business closed-won by quarter against the ledger's first invoices to the same customers,
 * through `triangulate`: agreement in every quarter is level 5 for both; a mismatch is a −1 draft citing both.
 */
export function closedWonTriangulation(input: ClosedWonInput): TriangulationOutcome {
  const currencies = new Set([...input.crm.deals.map((d) => d.currency), ...input.ledger.invoices.filter((i) => !i.voided).map((i) => i.currency)].filter((c): c is string => !!c));
  if (currencies.size > 1)
    return {
      agrees: false,
      periods: [],
      result: {
        check: 'TRIANGULATION',
        version: FORENSICS_VERSION,
        key: `triangulation:${input.crm.system}:${input.ledger.system}:closed-won`,
        outcome: 'NOT_AVAILABLE',
        direction: 0,
        period: null,
        title: `Closed-won in ${input.crm.system} cannot be compared with ${input.ledger.system}`,
        detail: `The two systems state different currencies (${[...currencies].sort().join(', ')}); no rate is applied to compare them.`,
        figures: {},
        thresholds: { TRIANGULATION_TOLERANCE: input.tolerance ?? FORENSIC_THRESHOLDS.TRIANGULATION_TOLERANCE, CLOSED_WON_LAG_QUARTERS: String(CLOSED_WON_LAG_QUARTERS) },
        evidenceIds: [],
      },
    };
  const sides = closedWonSides(input);
  const outcome = triangulate(
    { system: input.crm.system, sourceKey: input.crm.sourceKey, figures: sides.crm },
    { system: input.ledger.system, sourceKey: input.ledger.sourceKey, figures: sides.ledger },
    input.tolerance,
  );
  const { result } = outcome;
  const convention = `New customers' closed-won by the quarter first won, against their first ${input.ledger.system} invoice in that quarter or the next (matched by name). ${sides.customers} customer${sides.customers === 1 ? '' : 's'} compared${sides.openQuarters ? `; ${sides.openQuarters} recent quarter${sides.openQuarters === 1 ? '' : 's'} not compared until the next quarter ends` : ''}${sides.unnamed ? `; ${sides.unnamed} record${sides.unnamed === 1 ? '' : 's'} without a customer name left out` : ''}.`;
  const title =
    result.outcome === 'PASS'
      ? `Closed-won in ${input.crm.system} verified against first invoices in ${input.ledger.system}: matches within ${result.title.replace(/^.*within /, '')}`
      : result.outcome === 'FLAG'
        ? `Closed-won in ${input.crm.system} doesn't match first invoices in ${input.ledger.system}`
        : `Closed-won in ${input.crm.system} cannot be compared with ${input.ledger.system}`;
  return {
    ...outcome,
    result: {
      ...result,
      key: `${result.key}:closed-won`,
      title,
      detail: `${result.detail} ${convention}`,
      figures: { ...result.figures, customers: String(sides.customers), openQuarters: String(sides.openQuarters), unnamed: String(sides.unnamed) },
      thresholds: { ...result.thresholds, CLOSED_WON_LAG_QUARTERS: String(CLOSED_WON_LAG_QUARTERS) },
    },
  };
}
