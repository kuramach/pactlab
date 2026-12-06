import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { p95, planStatement, relationRows, type PlannedStatement, type StatementCollector } from './statement-timing';
import pg from 'pg';

/**
 * Budgets for the large-data benchmark (T-204, Layer 2). Named constants, documented in
 * docs/runbooks/query-performance.md. Changing one is a decision, not a fix.
 */
export const PERF_BUDGETS = {
  /** Each statement's p95 across every time it ran. */
  statementP95Ms: 50,
  /** Each request's p95. */
  requestP95Ms: 300,
  /** Reports and search read more by design. */
  heavyRequestP95Ms: 800,
  /** No sequential scan on a table holding more rows than this. */
  seqScanMaxRows: 10_000,
  /** No statement returns more rows than a page (100) plus the one that says another page exists. */
  maxRowsReturned: 101,
} as const;

export interface RequestSample {
  label: string;
  /** `GET /v1/deals/:dealId/findings` (+ a variant such as ` page 3` or ` ?q=`), for budgets and the baseline. */
  route: string;
  principal: string;
  status: number;
  durationMs: number;
  heavy: boolean;
  statements: number;
}

export type BreachKind = 'STATEMENT_P95' | 'REQUEST_P95' | 'SEQ_SCAN' | 'ROWS_RETURNED';

export interface Breach {
  id: string;
  kind: BreachKind;
  detail: string;
  statement?: string;
  callSite?: string;
  plan?: string | null;
  analyzed?: string | null;
  suggestion?: string | null;
}

export interface PerfSection {
  name: string;
  requests: RequestSample[];
  statements: {
    fingerprint: string;
    sql: string;
    calls: number;
    p95Ms: number;
    maxMs: number;
    maxRows: number;
    callSite: string;
    labels: string[];
  }[];
  breaches: Breach[];
  planErrors: { fingerprint: string; error: string }[];
}

export interface PerfBaselineEntry {
  followUp: string;
  detail: string;
  /**
   * A ROWS_RETURNED (or its statement's time) that is by design: the whole set a calculation reads, never returned
   * as a list (T-204c). Says which calculation and why it cannot be a page or an aggregate. Kept across rewrites.
   */
  calculationInput?: string;
}

export interface PerfBaseline {
  breaches: Record<string, PerfBaselineEntry>;
}

function compactSql(sql: string, max = 600): string {
  return sql.replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Turn what a run measured into budget breaches. Every statement is planned again with its
 * first call's values (seq scans on big tables, tenant-only indexes); any statement over a
 * budget is also run under `EXPLAIN (ANALYZE, BUFFERS)` in a rolled-back transaction.
 */
export async function evaluateSection(
  name: string,
  collector: StatementCollector,
  requests: RequestSample[],
  connectionString: string,
  log: (line: string) => void = () => undefined,
  statementTimeoutMs = 30_000,
): Promise<PerfSection> {
  const sizesClient = new pg.Client({ connectionString });
  await sizesClient.connect();
  const sizes = await relationRows(sizesClient);
  await sizesClient.end();

  const breaches: Breach[] = [];
  const planErrors: PerfSection['planErrors'] = [];
  const statements: PerfSection['statements'] = [];
  const records = [...collector.records.values()];
  log(`${name}: planning ${records.length} distinct statements`);
  for (const record of records) {
    const statementP95 = p95(record.durations);
    const slow = statementP95 > PERF_BUDGETS.statementP95Ms;
    const tooManyRows = record.maxRows > PERF_BUDGETS.maxRowsReturned;
    // A statement that hit the timeout would only hit it again under ANALYZE.
    const timedOut = Math.max(...record.durations) >= statementTimeoutMs * 0.9;
    const planned: PlannedStatement = await planStatement(connectionString, record, sizes, { analyze: slow && !timedOut, seqScanRows: PERF_BUDGETS.seqScanMaxRows, statementTimeoutMs });
    if (planned.error) planErrors.push({ fingerprint: record.fingerprint, error: planned.error });
    const callSite = record.callSite.find((frame) => !frame.startsWith('packages/db/src/tenant.ts')) ?? record.callSite[0] ?? '(unknown)';
    const base = { statement: compactSql(record.sql), callSite, plan: planned.plan, analyzed: planned.analyzed, suggestion: planned.suggestion };
    if (slow) {
      breaches.push({ id: `STATEMENT_P95:${record.fingerprint}`, kind: 'STATEMENT_P95', detail: `p95 ${statementP95.toFixed(1)} ms over ${record.durations.length} calls (budget ${PERF_BUDGETS.statementP95Ms} ms)`, ...base });
    }
    for (const scan of planned.seqScans) {
      breaches.push({ id: `SEQ_SCAN:${record.fingerprint}:${scan.table}`, kind: 'SEQ_SCAN', detail: `Seq Scan on ${scan.table} (${Math.round(scan.rows)} rows)${scan.filter ? `, Filter: ${scan.filter}` : ''}`, ...base });
    }
    if (tooManyRows) {
      breaches.push({ id: `ROWS_RETURNED:${record.fingerprint}`, kind: 'ROWS_RETURNED', detail: `returned ${record.maxRows} rows to the application (budget ${PERF_BUDGETS.maxRowsReturned})`, ...base });
    }
    statements.push({
      fingerprint: record.fingerprint,
      sql: compactSql(record.sql, 1_000),
      calls: record.durations.length,
      p95Ms: statementP95,
      maxMs: Math.max(...record.durations),
      maxRows: record.maxRows,
      callSite,
      labels: [...record.labels],
    });
  }

  const byRoute = new Map<string, RequestSample[]>();
  for (const request of requests) byRoute.set(request.route, [...(byRoute.get(request.route) ?? []), request]);
  for (const [route, samples] of byRoute) {
    const budget = samples.some((sample) => sample.heavy) ? PERF_BUDGETS.heavyRequestP95Ms : PERF_BUDGETS.requestP95Ms;
    const value = p95(samples.map((sample) => sample.durationMs));
    if (value > budget) {
      breaches.push({ id: `REQUEST_P95:${route}`, kind: 'REQUEST_P95', detail: `p95 ${value.toFixed(0)} ms over ${samples.length} requests (budget ${budget} ms)` });
    }
  }
  statements.sort((a, b) => b.p95Ms - a.p95Ms);
  return { name, requests, statements, breaches, planErrors };
}

export function readPerfBaseline(file: string | URL): PerfBaseline {
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as PerfBaseline) : { breaches: {} };
}

export function comparePerfBaseline(breaches: Breach[], baseline: PerfBaseline): { added: Breach[]; removed: string[] } {
  const current = new Set(breaches.map((breach) => breach.id));
  return {
    added: breaches.filter((breach) => !baseline.breaches[breach.id]),
    removed: Object.keys(baseline.breaches).filter((id) => !current.has(id)).sort(),
  };
}

export function nextPerfBaseline(breaches: Breach[], previous: PerfBaseline, followUp: string): PerfBaseline {
  const next: PerfBaseline = { breaches: {} };
  for (const breach of [...breaches].sort((a, b) => a.id.localeCompare(b.id))) {
    const known = previous.breaches[breach.id];
    next.breaches[breach.id] = {
      followUp: known?.followUp ?? followUp,
      detail: `${breach.detail}${breach.callSite ? ` (${breach.callSite.replace(/:\d+$/, '')})` : ''}`.slice(0, 300),
      ...(known?.calculationInput ? { calculationInput: known.calculationInput } : {}),
    };
  }
  return next;
}

/** `perf-report.md`: the slowest statements with call sites, plans and the index that would fix them. */
export function renderPerfReport(sections: PerfSection[], context: { scale: number; seededRows: Record<string, number> | null; skipped: string[] }, comparison: { added: Breach[]; removed: string[] }): string {
  const lines: string[] = ['# Query performance report (T-204)', ''];
  lines.push(`Scale ${context.scale}. Budgets: statement p95 ≤ ${PERF_BUDGETS.statementP95Ms} ms; request p95 ≤ ${PERF_BUDGETS.requestP95Ms} ms (reports and search ≤ ${PERF_BUDGETS.heavyRequestP95Ms} ms); no Seq Scan on a table over ${PERF_BUDGETS.seqScanMaxRows.toLocaleString('en-US')} rows; no statement returning more than ${PERF_BUDGETS.maxRowsReturned} rows.`, '');
  lines.push(`**New breaches: ${comparison.added.length}. Baseline entries no longer breached: ${comparison.removed.length}.**`, '');
  if (context.seededRows) {
    lines.push('## Data', '', '| Step | Rows |', '|---|---:|');
    for (const [label, rows] of Object.entries(context.seededRows)) lines.push(`| ${label} | ${rows.toLocaleString('en-US')} |`);
    lines.push('');
  }
  for (const section of sections) {
    const statuses = new Map<number, number>();
    for (const request of section.requests) statuses.set(request.status, (statuses.get(request.status) ?? 0) + 1);
    lines.push(`## ${section.name}`, '', `${section.requests.length} requests or jobs (${[...statuses].sort((a, b) => a[0] - b[0]).map(([status, n]) => `${n} × ${status}`).join(', ')}); ${section.statements.length} distinct statements.`, '');
    lines.push('### Slowest requests', '', '| Request | Principal | Status | ms | Statements |', '|---|---|---:|---:|---:|');
    for (const request of [...section.requests].sort((a, b) => b.durationMs - a.durationMs).slice(0, 25)) {
      lines.push(`| \`${request.route}\` | ${request.principal} | ${request.status} | ${request.durationMs.toFixed(0)} | ${request.statements} |`);
    }
    lines.push('', '### Slowest statements', '', '| p95 ms | Calls | Max rows | Called from | Statement |', '|---:|---:|---:|---|---|');
    for (const statement of section.statements.slice(0, 25)) {
      lines.push(`| ${statement.p95Ms.toFixed(1)} | ${statement.calls} | ${statement.maxRows} | \`${statement.callSite}\` | \`${statement.sql.slice(0, 160).replace(/\|/g, '\\|')}\` |`);
    }
    lines.push('');
    const breaches = section.breaches.filter((breach) => comparison.added.some((added) => added.id === breach.id));
    if (breaches.length) {
      lines.push('### New breaches', '');
      for (const breach of breaches) {
        lines.push(`- **${breach.kind}** \`${breach.id}\`: ${breach.detail}${breach.callSite ? `, called from \`${breach.callSite}\`` : ''}`);
        if (breach.statement) lines.push(`  - Statement: \`${breach.statement.replace(/`/g, "'")}\``);
        if (breach.suggestion) lines.push(`  - Index that would serve it: \`${breach.suggestion}\``);
        if (breach.analyzed) lines.push('', '  ```', ...breach.analyzed.split('\n').slice(0, 40).map((line) => `  ${line}`), '  ```', '');
      }
      lines.push('');
    }
    if (section.planErrors.length) {
      lines.push('### Not planned again', '', ...section.planErrors.slice(0, 20).map((entry) => `- \`${entry.fingerprint}\`: ${entry.error}`), '');
    }
  }
  if (comparison.removed.length) lines.push('## Fixed (remove from the baseline)', '', ...comparison.removed.map((id) => `- \`${id}\``), '');
  if (context.skipped.length) lines.push('## Not driven', '', ...context.skipped.map((entry) => `- ${entry}`), '');
  return `${lines.join('\n')}\n`;
}

export function writeJson(file: string, value: unknown): void {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
