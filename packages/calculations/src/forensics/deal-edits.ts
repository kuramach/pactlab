import type Decimal from 'decimal.js';
import { D, parseDecimal, sum } from '../metrics/decimal';
import { DEAL_EDITS_VERSION, type ForensicResult } from './types';

/**
 * Edits to a CRM's won deals (T-200l, ADR 0078 §3d): were the bookings the comparison rests on changed after
 * the fact? Read over HubSpot's deal history (`propertiesWithHistory`: each value of the amount, close date and
 * stage, and when it was set) and each deal's own creation time. Deterministic; decimal only; never a name or
 * who made a change. A FLAG is a question for the seller (direction 0): honest corrections look the same, and
 * whether bookings were inflated is the closed-won comparison's to say.
 *
 * Results are `EDIT_ACTIVITY` (the ledger's edit-trail check, here over a CRM's), keyed `deal-edits:*` and
 * versioned `deal-edits-1`. Three sub-checks, each one result:
 * - **Close dates moved earlier.** A won deal's close date replaced by an earlier one, the change made more
 *   than `BACKDATE_GRACE_DAYS` after the new date (setting a close date a few days late is ordinary). Flagged
 *   when `BACKDATE_MIN_DEALS` or more deals were.
 * - **Amounts raised after the win.** A won deal's amount raised by more than `AMOUNT_RAISE_MIN_SHARE` of its
 *   earlier value, more than `AMOUNT_RAISE_GRACE_DAYS` after the deal entered the stage it is won in. Flagged
 *   when `AMOUNT_RAISE_MIN_DEALS` or more deals were.
 * - **Deals entered in bulk long after their close.** Won deals created more than `LATE_ENTRY_DAYS` after their
 *   close date; flagged when `BULK_MIN_DEALS` or more of them were created inside one `BULK_WINDOW_DAYS`
 *   window. Read from the deal's creation time, so it runs on any CRM that states one.
 *
 * The first two need the deal history; a CRM whose history Pactlab does not read (Salesforce until
 * `OpportunityFieldHistory` is confirmed) gets NOT_AVAILABLE for them, never a pass.
 */
export const DEAL_EDIT_THRESHOLDS = {
  BACKDATE_GRACE_DAYS: 30,
  BACKDATE_MIN_DEALS: 3,
  AMOUNT_RAISE_MIN_SHARE: '0.05',
  AMOUNT_RAISE_GRACE_DAYS: 7,
  AMOUNT_RAISE_MIN_DEALS: 3,
  LATE_ENTRY_DAYS: 60,
  BULK_WINDOW_DAYS: 14,
  BULK_MIN_DEALS: 5,
} as const;

/** One deal as the CRM states it now. */
export interface CrmDealRecord {
  readonly evidenceId: string;
  /** The CRM's own deal id; history entries name it. */
  readonly recordId: string;
  readonly won: boolean;
  /** The current stage id (HubSpot) or name. */
  readonly stage: string | null;
  /** YYYY-MM-DD. */
  readonly closeDate: string | null;
  readonly amount: string | null;
  /** When the deal was created in the CRM, ISO 8601. */
  readonly createdAt: string | null;
}

/** One earlier or current value of a deal property, and when it was set. */
export interface CrmDealHistoryEntry {
  readonly evidenceId: string;
  readonly recordId: string;
  readonly property: 'amount' | 'closedate' | 'dealstage';
  /** Decimal string for `amount`, YYYY-MM-DD for `closedate`, the stage id for `dealstage`. */
  readonly value: string | null;
  /** ISO 8601. */
  readonly changedAt: string;
}

export interface DealEditsInput {
  readonly system: string;
  readonly deals: readonly CrmDealRecord[];
  /** Null when Pactlab reads no history from this CRM. */
  readonly history: readonly CrmDealHistoryEntry[] | null;
}

const T = DEAL_EDIT_THRESHOLDS;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_EVIDENCE = 10;
const isDay = (value: string | null): value is string => value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);
const dayStart = (yyyyMmDd: string) => Date.parse(`${yyyyMmDd}T00:00:00Z`);
const pct = (share: string) => `${new D(share).times(100).toFixed()}%`;
const byTime = (a: CrmDealHistoryEntry, b: CrmDealHistoryEntry) => Date.parse(a.changedAt) - Date.parse(b.changedAt) || (a.evidenceId < b.evidenceId ? -1 : 1);

function result(fields: Omit<ForensicResult, 'check' | 'version' | 'direction' | 'period'>): ForensicResult {
  return { check: 'EDIT_ACTIVITY', version: DEAL_EDITS_VERSION, direction: 0, period: null, ...fields };
}

/** Each won deal's entries for one property, oldest first. */
function historyOf(history: readonly CrmDealHistoryEntry[], won: ReadonlyMap<string, CrmDealRecord>, property: CrmDealHistoryEntry['property']) {
  const out = new Map<string, CrmDealHistoryEntry[]>();
  for (const entry of history) {
    if (entry.property !== property || !won.has(entry.recordId) || Number.isNaN(Date.parse(entry.changedAt))) continue;
    out.set(entry.recordId, [...(out.get(entry.recordId) ?? []), entry]);
  }
  for (const entries of out.values()) entries.sort(byTime);
  return out;
}

export function backdatedCloseCheck(input: DealEditsInput, won: ReadonlyMap<string, CrmDealRecord>): ForensicResult {
  const thresholds = { BACKDATE_GRACE_DAYS: String(T.BACKDATE_GRACE_DAYS), BACKDATE_MIN_DEALS: String(T.BACKDATE_MIN_DEALS) };
  const key = 'deal-edits:backdated-close';
  if (!input.history)
    return result({ outcome: 'NOT_AVAILABLE', key, title: `Close-date history not available in ${input.system}`, detail: `Pactlab reads no deal history from ${input.system}, so moved close dates cannot be checked.`, figures: {}, thresholds, evidenceIds: [] });
  const moved: { deal: CrmDealRecord; entry: CrmDealHistoryEntry; days: number }[] = [];
  for (const [recordId, entries] of historyOf(input.history, won, 'closedate')) {
    let found: { entry: CrmDealHistoryEntry; days: number } | null = null;
    for (let i = 1; i < entries.length; i += 1) {
      const before = (entries[i - 1] as CrmDealHistoryEntry).value;
      const entry = entries[i] as CrmDealHistoryEntry;
      if (!isDay(before) || !isDay(entry.value) || entry.value >= before) continue;
      const days = Math.floor((Date.parse(entry.changedAt) - dayStart(entry.value)) / DAY_MS);
      if (days > T.BACKDATE_GRACE_DAYS && (!found || days > found.days)) found = { entry, days };
    }
    if (found) moved.push({ deal: won.get(recordId) as CrmDealRecord, ...found });
  }
  const evidenceIds = moved.flatMap((m) => [m.entry.evidenceId, m.deal.evidenceId]).slice(0, MAX_EVIDENCE);
  const figures = { wonDeals: String(won.size), backdatedDeals: String(moved.length), longestBackdateDays: String(Math.max(0, ...moved.map((m) => m.days))) };
  if (moved.length < T.BACKDATE_MIN_DEALS)
    return result({ outcome: 'PASS', key, title: `Won deals' close dates in ${input.system} were not moved back`, detail: `${moved.length} of ${won.size} won deals had a close date moved earlier more than ${T.BACKDATE_GRACE_DAYS} days after the new date (flagged at ${T.BACKDATE_MIN_DEALS}).`, figures, thresholds, evidenceIds });
  return result({
    outcome: 'FLAG',
    key,
    title: `Close dates of won deals in ${input.system} were moved earlier after the fact`,
    detail: `${moved.length} of ${won.size} won deals had their close date changed to an earlier date more than ${T.BACKDATE_GRACE_DAYS} days after that date (up to ${figures.longestBackdateDays} days later). Moving a close date back shifts bookings into an earlier period; ask the seller why each was changed.`,
    figures,
    thresholds,
    evidenceIds,
  });
}

export function amountRaisedCheck(input: DealEditsInput, won: ReadonlyMap<string, CrmDealRecord>): ForensicResult {
  const thresholds = { AMOUNT_RAISE_MIN_SHARE: T.AMOUNT_RAISE_MIN_SHARE, AMOUNT_RAISE_GRACE_DAYS: String(T.AMOUNT_RAISE_GRACE_DAYS), AMOUNT_RAISE_MIN_DEALS: String(T.AMOUNT_RAISE_MIN_DEALS) };
  const key = 'deal-edits:amount-raised';
  if (!input.history)
    return result({ outcome: 'NOT_AVAILABLE', key, title: `Amount history not available in ${input.system}`, detail: `Pactlab reads no deal history from ${input.system}, so amounts changed after the win cannot be checked.`, figures: {}, thresholds, evidenceIds: [] });
  const stages = historyOf(input.history, won, 'dealstage');
  const raised: { deal: CrmDealRecord; entry: CrmDealHistoryEntry; by: Decimal }[] = [];
  let unknownWin = 0;
  for (const [recordId, entries] of historyOf(input.history, won, 'amount')) {
    const deal = won.get(recordId) as CrmDealRecord;
    // When the deal entered the stage it is won in; without that the deal is counted and left out.
    const wonAt = (stages.get(recordId) ?? []).find((s) => s.value !== null && s.value === deal.stage)?.changedAt;
    if (!wonAt) {
      unknownWin += 1;
      continue;
    }
    const from = Date.parse(wonAt) + T.AMOUNT_RAISE_GRACE_DAYS * DAY_MS;
    let by = new D(0);
    let last: CrmDealHistoryEntry | null = null;
    for (let i = 1; i < entries.length; i += 1) {
      const before = parseDecimal((entries[i - 1] as CrmDealHistoryEntry).value);
      const entry = entries[i] as CrmDealHistoryEntry;
      const after = parseDecimal(entry.value);
      if (!before || !after || Date.parse(entry.changedAt) <= from || before.lte(0)) continue;
      if (after.minus(before).dividedBy(before).gt(T.AMOUNT_RAISE_MIN_SHARE)) {
        by = by.plus(after.minus(before));
        last = entry;
      }
    }
    if (last) raised.push({ deal, entry: last, by });
  }
  const evidenceIds = raised.flatMap((r) => [r.entry.evidenceId, r.deal.evidenceId]).slice(0, MAX_EVIDENCE);
  const figures = { wonDeals: String(won.size), raisedDeals: String(raised.length), amountRaised: sum(raised.map((r) => r.by)).toFixed(), winTimeUnknown: String(unknownWin) };
  const unknown = unknownWin ? ` ${unknownWin} won deal${unknownWin === 1 ? '' : 's'} without a recorded move into the won stage left out.` : '';
  if (raised.length < T.AMOUNT_RAISE_MIN_DEALS)
    return result({ outcome: 'PASS', key, title: `Won deals' amounts in ${input.system} were not raised after the win`, detail: `${raised.length} of ${won.size} won deals had an amount raised by more than ${pct(T.AMOUNT_RAISE_MIN_SHARE)} over ${T.AMOUNT_RAISE_GRACE_DAYS} days after the win (flagged at ${T.AMOUNT_RAISE_MIN_DEALS}).${unknown}`, figures, thresholds, evidenceIds });
  return result({
    outcome: 'FLAG',
    key,
    title: `Amounts of won deals in ${input.system} were raised after the win`,
    detail: `${raised.length} of ${won.size} won deals had their amount raised by more than ${pct(T.AMOUNT_RAISE_MIN_SHARE)}, over ${T.AMOUNT_RAISE_GRACE_DAYS} days after the deal was won, by ${figures.amountRaised} in all. A booking changed after signature should match an amended order; ask the seller for each.${unknown}`,
    figures,
    thresholds,
    evidenceIds,
  });
}

export function bulkEntryCheck(input: DealEditsInput, won: ReadonlyMap<string, CrmDealRecord>): ForensicResult {
  const thresholds = { LATE_ENTRY_DAYS: String(T.LATE_ENTRY_DAYS), BULK_WINDOW_DAYS: String(T.BULK_WINDOW_DAYS), BULK_MIN_DEALS: String(T.BULK_MIN_DEALS) };
  const key = 'deal-edits:bulk-entry';
  const deals = [...won.values()];
  if (deals.every((d) => d.createdAt === null || Number.isNaN(Date.parse(d.createdAt))))
    return result({ outcome: 'NOT_AVAILABLE', key, title: `Deal creation times not available in ${input.system}`, detail: `${input.system} did not state when each deal was entered.`, figures: {}, thresholds, evidenceIds: [] });
  const late = deals
    .flatMap((d) => {
      if (!d.createdAt || !isDay(d.closeDate)) return [];
      const at = Date.parse(d.createdAt);
      return !Number.isNaN(at) && at - dayStart(d.closeDate) > T.LATE_ENTRY_DAYS * DAY_MS ? [{ deal: d, at }] : [];
    })
    .sort((a, b) => a.at - b.at || (a.deal.evidenceId < b.deal.evidenceId ? -1 : 1));
  let best: typeof late = [];
  for (const first of late) {
    const window = late.filter((entry) => entry.at >= first.at && entry.at < first.at + T.BULK_WINDOW_DAYS * DAY_MS);
    if (window.length > best.length) best = window;
  }
  const amounts = best.map((b) => parseDecimal(b.deal.amount) ?? new D(0));
  const figures = {
    wonDeals: String(deals.length),
    lateDeals: String(late.length),
    bulkDeals: String(best.length),
    bulkAmount: sum(amounts).toFixed(),
    windowFrom: best[0] ? new Date(best[0].at).toISOString().slice(0, 10) : '',
    windowTo: best.length ? new Date((best[best.length - 1] as (typeof best)[number]).at).toISOString().slice(0, 10) : '',
  };
  const evidenceIds = best.map((b) => b.deal.evidenceId).slice(0, MAX_EVIDENCE);
  if (best.length < T.BULK_MIN_DEALS)
    return result({ outcome: 'PASS', key, title: `Won deals in ${input.system} were entered at the time`, detail: `${late.length} of ${deals.length} won deals were created more than ${T.LATE_ENTRY_DAYS} days after their close date; at most ${best.length} inside any ${T.BULK_WINDOW_DAYS} days (flagged at ${T.BULK_MIN_DEALS}).`, figures, thresholds, evidenceIds });
  return result({
    outcome: 'FLAG',
    key,
    title: `Won deals in ${input.system} were entered in bulk long after they closed`,
    detail: `${best.length} won deals, ${figures.bulkAmount} in all, were created between ${figures.windowFrom} and ${figures.windowTo}, each more than ${T.LATE_ENTRY_DAYS} days after its close date. A migration from another CRM does this honestly too; ask the seller for its record, and until it is on file these deals are not evidence of when they were won.`,
    figures,
    thresholds,
    evidenceIds,
  });
}

/** The three deal-edit checks over one CRM pull, in a stable order. */
export function dealEditChecks(input: DealEditsInput): ForensicResult[] {
  const won = new Map<string, CrmDealRecord>();
  for (const deal of input.deals) if (deal.won) won.set(deal.recordId, deal);
  if (won.size === 0) {
    const none = (key: string, thresholds: Readonly<Record<string, string>>) =>
      result({ outcome: 'NOT_AVAILABLE', key, title: `No won deals in ${input.system} to check`, detail: `${input.system} holds no won deals, so there are no bookings whose edits to check.`, figures: {}, thresholds, evidenceIds: [] });
    return [backdatedCloseCheck(input, won), amountRaisedCheck(input, won), bulkEntryCheck(input, won)].map((r) => none(r.key, r.thresholds));
  }
  return [backdatedCloseCheck(input, won), amountRaisedCheck(input, won), bulkEntryCheck(input, won)];
}
