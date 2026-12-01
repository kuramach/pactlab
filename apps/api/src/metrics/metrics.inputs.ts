import type {
  FxRateInput,
  ReportedFigure,
  RevenueLineInput,
  SourceRef,
} from '@pactlab/calculations';
import { INVOICE_LINE_EVIDENCE_TYPE, parseInvoiceLine } from '@pactlab/connectors';
import { ACTIVE_EVIDENCE, type TransactionClient } from '@pactlab/db';

export const FX_RATE_EVIDENCE_TYPE = 'fx.rate';
export const MANAGEMENT_KPI_EVIDENCE_TYPE = 'management.kpi';

/** Upper bound on evidence rows one metrics computation reads. */
export const MAX_METRIC_EVIDENCE_ROWS = 20_000;

export class TooMuchEvidenceError extends Error {
  override name = 'TooMuchEvidenceError';
}

type Canonical = Record<string, string | null>;

interface ReportedArr extends ReportedFigure {
  readonly asOfDate: string | null;
}

/** Everything the metrics engine needs, read from current evidence under RLS. */
export interface MetricsEvidence {
  readonly baseCurrency: string;
  readonly lines: RevenueLineInput[];
  readonly fxRates: FxRateInput[];
  readonly reportedArr: ReportedArr[];
}

/**
 * Load the deal's billing, FX and management-KPI evidence. Only the newest
 * version of each source record counts; superseded versions stay in lineage.
 * Downstream code sees evidence types only, never the connection's mode.
 */
export async function loadMetricsEvidence(
  tx: TransactionClient,
  dealId: string,
): Promise<MetricsEvidence | null> {
  const deal = await tx.deal.findFirst({ where: { id: dealId }, select: { baseCurrency: true } });
  if (!deal) return null;
  const where = {
    dealId,
    evidenceType: {
      in: [INVOICE_LINE_EVIDENCE_TYPE, FX_RATE_EVIDENCE_TYPE, MANAGEMENT_KPI_EVIDENCE_TYPE],
    },
    // A withdrawn import's records stop counting (T-154); an earlier version still held counts again.
    ...ACTIVE_EVIDENCE,
  };
  // Over the cap, said from the ids alone (T-204c): reading 20,001 canonical records only to refuse cost a big pact half a second.
  // void-ok: `where` carries ACTIVE_EVIDENCE.
  const over = await tx.evidenceItem.findFirst({ where, select: { id: true }, orderBy: { id: 'asc' }, skip: MAX_METRIC_EVIDENCE_ROWS });
  if (over) throw new TooMuchEvidenceError();
  // void-ok: `where` carries ACTIVE_EVIDENCE.
  const rows = await tx.evidenceItem.findMany({
    where,
    select: {
      id: true,
      connectionId: true,
      evidenceType: true,
      sourceRecordId: true,
      canonical: true,
    },
    orderBy: { id: 'asc' },
    take: MAX_METRIC_EVIDENCE_ROWS + 1,
  });
  if (rows.length > MAX_METRIC_EVIDENCE_ROWS) throw new TooMuchEvidenceError();

  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows)
    latest.set(`${row.connectionId}|${row.evidenceType}|${row.sourceRecordId}`, row);

  const citations = await firstCitations(tx, dealId, [...latest.values()].map((row) => row.id));
  const evidence: MetricsEvidence = {
    baseCurrency: deal.baseCurrency,
    lines: [],
    fxRates: [],
    reportedArr: [],
  };
  for (const row of latest.values()) {
    const canonical = (row.canonical ?? {}) as Canonical;
    const ref: SourceRef = {
      evidenceId: row.id,
      sourceRecordId: row.sourceRecordId,
      citationId: citations.get(row.id) ?? null,
    };
    if (row.evidenceType === INVOICE_LINE_EVIDENCE_TYPE) {
      const line = parseInvoiceLine(canonical);
      if (line) evidence.lines.push({ ref, ...line });
    } else if (row.evidenceType === FX_RATE_EVIDENCE_TYPE) {
      evidence.fxRates.push({
        ref,
        baseCurrency: canonical['base_currency'] ?? null,
        quoteCurrency: canonical['quote_currency'] ?? null,
        rate: canonical['rate'] ?? null,
        rateDate: canonical['rate_date'] ?? null,
        source: canonical['source'] ?? null,
      });
    } else if (canonical['metric']?.toUpperCase() === 'ARR') {
      evidence.reportedArr.push({
        ref,
        period: canonical['period'] ?? null,
        value: canonical['value'] ?? null,
        currency: canonical['currency']?.toUpperCase() ?? null,
        asOfDate: canonical['as_of'] ?? null,
      });
    }
  }
  return evidence;
}

/**
 * Each item's first citation, by creation (T-204c). One array parameter: a relation load would
 * bind one parameter per item and pass Postgres's limit near the 20,000-row cap.
 */
async function firstCitations(tx: TransactionClient, dealId: string, evidenceIds: readonly string[]): Promise<Map<string, string>> {
  if (evidenceIds.length === 0) return new Map();
  // bounded: one row per item read above (at most MAX_METRIC_EVIDENCE_ROWS)
  const rows = await tx.$queryRaw<{ evidence_item_id: string; id: string }[]>`
    SELECT DISTINCT ON (evidence_item_id) evidence_item_id::text, id::text
      FROM citations
     WHERE deal_id = ${dealId}::uuid AND evidence_item_id = ANY(${evidenceIds as string[]}::uuid[])
     ORDER BY evidence_item_id, created_at, id`;
  return new Map(rows.map((row) => [row.evidence_item_id, row.id]));
}

/** The management ARR figure for the month: latest as-of date, then latest record. */
export function reportedArrFor(
  evidence: MetricsEvidence,
  asOfMonth: string,
): ReportedFigure | null {
  const matches = evidence.reportedArr
    .filter((figure) => figure.asOfDate?.slice(0, 7) === asOfMonth)
    .sort(
      (a, b) =>
        (b.asOfDate ?? '').localeCompare(a.asOfDate ?? '') ||
        b.ref.evidenceId.localeCompare(a.ref.evidenceId),
    );
  const figure = matches[0];
  return figure
    ? { ref: figure.ref, period: figure.period, value: figure.value, currency: figure.currency }
    : null;
}

/** Default as-of month: the latest management ARR report, else the latest billed month. */
export function defaultAsOfMonth(evidence: MetricsEvidence, now: Date = new Date()): string {
  const reported = evidence.reportedArr
    .map((figure) => figure.asOfDate?.slice(0, 7))
    .filter((month): month is string => !!month && /^\d{4}-\d{2}$/.test(month))
    .sort();
  const billed = evidence.lines
    .map((line) => line.periodStart?.slice(0, 7))
    .filter((month): month is string => !!month)
    .sort();
  const fallback = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
    .toISOString()
    .slice(0, 7);
  return reported.at(-1) ?? billed.at(-1) ?? fallback;
}
