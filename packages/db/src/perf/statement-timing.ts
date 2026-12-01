import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { analyzePlan, conjuncts, type PlanNode } from './plan-analysis';
import { currentCallSite, normalizeStatement, statementFingerprint } from './query-capture';

/**
 * Statement timing for the large-data benchmark (T-204, Layer 2), from the driver: every query
 * a `pg` client sends is timed, tagged with the request (or job) that sent it and the
 * application line that asked for it, and its row count kept. Local and CI Postgres run without
 * `pg_stat_statements`, so the driver is the measurement; it includes the round trip, which is
 * what the application waits for.
 */

export interface StatementSample {
  fingerprint: string;
  sql: string;
  durationMs: number;
  rows: number;
  label: string;
  callSite: string[];
}

interface StatementRecord {
  fingerprint: string;
  sql: string;
  normalized: string;
  durations: number[];
  maxRows: number;
  labels: Set<string>;
  callSite: string[];
  /** The first call's values and its transaction's tenant settings, to plan it again afterwards. */
  values: unknown[];
  settings: { text: string; values: unknown[] }[];
  role: boolean;
}

const requestLabel = new AsyncLocalStorage<string>();
const SKIP = Symbol('perf-skip');

type TrackedClient = pg.Client & { [SKIP]?: boolean; __perfSettings?: { text: string; values: unknown[] }[]; __perfRole?: boolean };

export class StatementCollector {
  readonly records = new Map<string, StatementRecord>();
  private installed = false;

  /** Patch `pg.Client#query` once for this process. */
  install(): void {
    if (this.installed) return;
    this.installed = true;
    const add = this.add.bind(this);
    const trackSession = this.trackSession.bind(this);
    const original = pg.Client.prototype.query as (...args: unknown[]) => unknown;
    pg.Client.prototype.query = function patched(this: TrackedClient, ...args: unknown[]) {
      const config = args[0] as string | { text?: string; values?: unknown[] };
      const text = typeof config === 'string' ? config : config?.text;
      if (this[SKIP] || typeof text !== 'string' || typeof args[args.length - 1] === 'function') return original.apply(this, args);
      const values = (Array.isArray(args[1]) ? args[1] : typeof config === 'object' ? config.values : undefined) ?? [];
      trackSession(this, text, values);
      const label = requestLabel.getStore();
      const site = currentCallSite();
      const started = performance.now();
      const result = original.apply(this, args) as Promise<{ rowCount?: number | null; rows?: unknown[] }>;
      return result.then(
        (value) => {
          if (label) add(this, text, values, performance.now() - started, value?.rows?.length ?? value?.rowCount ?? 0, label, site);
          return value;
        },
        (error: unknown) => {
          // A statement cut off by statement_timeout still counts, at the time it was allowed.
          if (label) add(this, text, values, performance.now() - started, 0, label, site);
          throw error;
        },
      );
    } as typeof pg.Client.prototype.query;
  }

  private trackSession(client: TrackedClient, text: string, values: unknown[]): void {
    const statement = text.trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)\b/i.test(statement)) {
      client.__perfSettings = [];
      client.__perfRole = false;
    } else if (/^SET LOCAL ROLE pactlab_app$/i.test(statement)) {
      client.__perfRole = true;
    } else if (/^SELECT set_config\(/i.test(statement)) {
      (client.__perfSettings ??= []).push({ text: statement, values });
    }
  }

  private add(client: TrackedClient, sql: string, values: unknown[], durationMs: number, rows: number, label: string, callSite: string[]): void {
    const trimmed = sql.trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|SET\b|SELECT set_config\()/i.test(trimmed)) return;
    const fingerprint = statementFingerprint(sql);
    let record = this.records.get(fingerprint);
    if (!record) {
      record = {
        fingerprint,
        sql,
        normalized: normalizeStatement(sql),
        durations: [],
        maxRows: 0,
        labels: new Set(),
        callSite,
        values,
        settings: [...(client.__perfSettings ?? [])],
        role: client.__perfRole ?? false,
      };
      this.records.set(fingerprint, record);
    }
    record.durations.push(durationMs);
    record.maxRows = Math.max(record.maxRows, rows);
    if (record.labels.size < 20) record.labels.add(label);
    if (!record.callSite.length && callSite.length) record.callSite = callSite;
  }

  /** Run `fn` with every statement it causes counted against `label` (a request or a job). */
  measure<T>(label: string, fn: () => Promise<T>): Promise<T> {
    return requestLabel.run(label, fn);
  }
}

/** p95 by nearest rank. */
export function p95(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
}

export interface PlannedStatement {
  fingerprint: string;
  seqScans: { table: string; rows: number; filter: string | null }[];
  plan: string | null;
  analyzed: string | null;
  suggestion: string | null;
  error: string | null;
}

/** Relation sizes as ANALYZE left them. */
export async function relationRows(client: pg.Client): Promise<Map<string, number>> {
  const result = await client.query<{ relname: string; reltuples: number }>(
    `SELECT c.relname, c.reltuples::float8 AS reltuples FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`,
  );
  return new Map(result.rows.map((row) => [row.relname, Math.max(0, Number(row.reltuples))]));
}

function* nodes(node: PlanNode): Generator<PlanNode & { Filter?: string }> {
  yield node;
  for (const child of node.Plans ?? []) yield* nodes(child);
}

/** Columns named by simple comparisons in a filter, `(evidence_type = 'x'::text)` → `evidence_type`. */
export function filterColumns(filter: string | undefined | null): string[] {
  if (!filter) return [];
  const columns: string[] = [];
  for (const part of conjuncts(filter)) {
    if (/current_setting\(|app_[a-z_]+\(/.test(part)) continue;
    const match = /^\(*\s*(?:\w+\.)?"?([a-z_][a-z0-9_]*)"?(?:\)::\w+)?\s*(=|<|>|<=|>=|~~|IS)\b/.exec(part.replace(/^\(+/, '('));
    const column = match?.[1];
    if (column && !columns.includes(column)) columns.push(column);
  }
  return columns;
}

function suggestIndex(table: string, filter: string | null): string | null {
  const columns = filterColumns(filter);
  if (!columns.length) return null;
  return `CREATE INDEX IF NOT EXISTS ${table}_${columns.join('_')}_idx ON ${table} (organization_id, deal_id, ${columns.join(', ')}) -- check the table has these tenancy columns`;
}

/**
 * Plan a measured statement again, with its first call's values and the tenant settings of the
 * transaction it ran in. `analyze` adds `EXPLAIN (ANALYZE, BUFFERS)`, always inside a
 * transaction that is rolled back, so a write is never kept.
 */
export async function planStatement(
  connectionString: string,
  record: Pick<StatementRecord, 'fingerprint' | 'sql' | 'values' | 'settings' | 'role'>,
  sizes: ReadonlyMap<string, number>,
  options: { analyze: boolean; seqScanRows: number; statementTimeoutMs?: number },
): Promise<PlannedStatement> {
  const client = new pg.Client({ connectionString, options: `-c TimeZone=UTC -c statement_timeout=${Math.floor(options.statementTimeoutMs ?? 30_000)}` }) as TrackedClient;
  client[SKIP] = true;
  await client.connect();
  try {
    await client.query('BEGIN');
    if (record.role) await client.query('SET LOCAL ROLE pactlab_app');
    for (const setting of record.settings) await client.query(setting.text, setting.values);
    const explain = await client.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(`EXPLAIN (FORMAT JSON) ${record.sql}`, record.values);
    const plan = explain.rows[0]?.['QUERY PLAN'][0]?.Plan;
    if (!plan) throw new Error('EXPLAIN returned no plan');
    const seqScans = [...nodes(plan)]
      .flatMap((node) => {
        const table = node['Node Type'] === 'Seq Scan' ? node['Relation Name'] : undefined;
        const rows = table ? (sizes.get(table) ?? 0) : 0;
        return table && rows > options.seqScanRows ? [{ table, rows, filter: node.Filter ?? null }] : [];
      });
    const tenantOnly = analyzePlan(plan, new Set()).filter((flag) => flag.kind === 'TENANT_ONLY_INDEX' && (sizes.get(flag.table) ?? 0) > options.seqScanRows);
    let analyzed: string | null = null;
    if (options.analyze) {
      await client.query('SAVEPOINT perf_analyze');
      const result = await client.query<{ 'QUERY PLAN': string }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${record.sql}`, record.values);
      analyzed = result.rows.map((row) => row['QUERY PLAN']).join('\n');
      await client.query('ROLLBACK TO SAVEPOINT perf_analyze');
    }
    const first = seqScans[0];
    const suggestion = first
      ? suggestIndex(first.table, first.filter)
      : tenantOnly[0]
        ? suggestIndex(tenantOnly[0].table, tenantOnly[0].detail.replace(/^.*Filter: /, ''))
        : null;
    return { fingerprint: record.fingerprint, seqScans, plan: JSON.stringify(plan), analyzed, suggestion, error: null };
  } catch (error) {
    return { fingerprint: record.fingerprint, seqScans: [], plan: null, analyzed: null, suggestion: null, error: error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error) };
  } finally {
    await client.query('ROLLBACK').catch(() => undefined); // silent-ok: the planning transaction is always discarded
    await client.end();
  }
}
