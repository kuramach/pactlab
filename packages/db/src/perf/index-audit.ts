import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { analyzePlan, flagLabel, type PlanFlag, type PlanNode } from './plan-analysis';

type Allowed = ReadonlySet<string> | ((flag: PlanFlag) => boolean);
import type { CapturedStatement } from './query-capture';

/**
 * The index audit (T-204, Layer 1): every statement the API and worker suites ran, planned in
 * a fresh migrated database with sequential scans disabled, as `pactlab_app` with a tenant set
 * so the RLS policy predicates are planned too. A plan that still reads a table whole has no
 * index behind it. Known cases live in a baseline that may only go down.
 */

export const BASELINE_FILE = new URL('./index-baseline.json', import.meta.url);

/** The tenant every statement is planned under (never real ids; RLS only needs the settings to exist). */
const PLAN_TENANT = {
  'app.organization_id': '00000000-0000-7000-8000-000000000001',
  'app.user_id': '00000000-0000-7000-8000-000000000002',
  'app.deal_ids': '{00000000-0000-7000-8000-000000000003}',
  'app.investor_deal_ids': '{}',
};

export interface StatementGroup {
  fingerprint: string;
  sql: string;
  normalized: string;
  params: unknown[];
  callSites: string[][];
  source: 'prisma' | 'owner';
}

export interface AuditedStatement extends StatementGroup {
  plannedAs: 'pactlab_app' | 'owner' | null;
  method: 'GENERIC_PLAN' | 'BOUND' | null;
  flags: PlanFlag[];
  error: string | null;
}

export interface BaselineEntry {
  flags: string[];
  followUp: string;
  callSite: string;
  sql: string;
}

export interface Baseline {
  statements: Record<string, BaselineEntry>;
}

/** Read every `<pid>.jsonl` in a capture directory into one group per statement shape. */
export function readCapture(directory: string): StatementGroup[] {
  const groups = new Map<string, StatementGroup>();
  if (!existsSync(directory)) return [];
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.jsonl')).sort()) {
    for (const line of readFileSync(join(directory, file), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let entry: CapturedStatement;
      try {
        entry = JSON.parse(line) as CapturedStatement;
      } catch {
        continue; // a line cut off by a killed worker
      }
      const existing = groups.get(entry.fingerprint);
      if (existing) {
        // Application code (prisma) wins over a fixture of the same shape.
        if (existing.source === 'owner' && entry.source === 'prisma') {
          existing.source = 'prisma';
          existing.sql = entry.sql;
          existing.params = entry.params;
        }
        if (existing.callSites.length < 5 && entry.callSite.length) existing.callSites.push(entry.callSite);
      } else {
        groups.set(entry.fingerprint, {
          fingerprint: entry.fingerprint,
          sql: entry.sql,
          normalized: entry.normalized,
          params: entry.params,
          callSites: entry.callSite.length ? [entry.callSite] : [],
          source: entry.source,
        });
      }
    }
  }
  return [...groups.values()].sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
}

/** The first application frame (not a test, not the tenant plumbing), for reports and the baseline. */
export function primaryCallSite(group: Pick<StatementGroup, 'callSites'>): string {
  const frames = group.callSites.flat();
  const app = frames.find((frame) => !/\.test\.ts:/.test(frame) && !frame.startsWith('packages/db/src/tenant.ts'));
  return app ?? frames[0] ?? '(unknown)';
}

function errorText(error: unknown): string {
  return error instanceof Error ? (error.message.split('\n')[0] ?? '').slice(0, 200) : String(error);
}

async function inPlanningSession<T>(db: PGlite, role: 'pactlab_app' | 'owner', fn: () => Promise<T>): Promise<T> {
  await db.exec('BEGIN');
  try {
    await db.exec('SET LOCAL enable_seqscan = off');
    for (const [key, value] of Object.entries(PLAN_TENANT)) await db.query('SELECT set_config($1, $2, true)', [key, value]);
    if (role === 'pactlab_app') await db.exec('SET LOCAL ROLE pactlab_app');
    return await fn();
  } finally {
    await db.exec('ROLLBACK');
  }
}

async function explain(db: PGlite, group: StatementGroup, role: 'pactlab_app' | 'owner'): Promise<{ plan: PlanNode; method: 'GENERIC_PLAN' | 'BOUND' }> {
  try {
    return await inPlanningSession(db, role, async () => {
      const results = await db.exec(`EXPLAIN (GENERIC_PLAN, FORMAT JSON) ${group.sql}`);
      return { plan: planFrom(results[results.length - 1]?.rows[0]), method: 'GENERIC_PLAN' as const };
    });
  } catch (generic) {
    if (!group.params.length || (generic as { code?: string }).code === '42501') throw generic;
    // A parameter whose type nothing in the statement fixes: plan with the first call's values instead.
    return inPlanningSession(db, role, async () => {
      const result = await db.query(`EXPLAIN (FORMAT JSON) ${group.sql}`, group.params);
      return { plan: planFrom(result.rows[0]), method: 'BOUND' as const };
    });
  }
}

/**
 * An empty database plans every index as equally cheap, so the planner's choice among them is
 * arbitrary. Give every table and index the same large size (a million rows) first: then the index
 * whose columns match the statement wins, as it would with data, and only a statement that no index
 * serves is left reading a table whole or filtering every row of its tenant.
 */
async function pretendVolume(db: PGlite): Promise<void> {
  await db.exec(`UPDATE pg_class SET reltuples = 1000000, relpages = 10000
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'i', 'p')`);
}

function planFrom(row: unknown): PlanNode {
  const value = (row as Record<string, unknown> | undefined)?.['QUERY PLAN'];
  const parsed = typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
  const plan = (parsed as { Plan: PlanNode }[] | undefined)?.[0]?.Plan;
  if (!plan) throw new Error('EXPLAIN returned no plan');
  return plan;
}

/**
 * Plan every application statement. Owner statements are test fixtures and assertions, not
 * application queries: they are counted, never planned.
 */
export async function auditStatements(db: PGlite, groups: StatementGroup[], allowed: Allowed): Promise<AuditedStatement[]> {
  await pretendVolume(db);
  const audited: AuditedStatement[] = [];
  for (const group of groups) {
    if (group.source !== 'prisma') {
      audited.push({ ...group, plannedAs: null, method: null, flags: [], error: null });
      continue;
    }
    let outcome: AuditedStatement = { ...group, plannedAs: null, method: null, flags: [], error: null };
    for (const role of ['pactlab_app', 'owner'] as const) {
      try {
        const { plan, method } = await explain(db, group, role);
        outcome = { ...group, plannedAs: role, method, flags: analyzePlan(plan, allowed), error: null };
        break;
      } catch (error) {
        outcome = { ...outcome, error: errorText(error) };
        // Only a missing privilege is worth planning again as the owner (SECURITY DEFINER-only tables).
        if ((error as { code?: string }).code !== '42501') break;
      }
    }
    audited.push(outcome);
  }
  return audited;
}

export function readBaseline(file: URL | string = BASELINE_FILE): Baseline {
  if (!existsSync(file)) return { statements: {} };
  return JSON.parse(readFileSync(file, 'utf8')) as Baseline;
}

export interface BaselineComparison {
  /** Flagged statements (or flags) the baseline does not know: the run fails. */
  added: AuditedStatement[];
  /** Baseline entries no longer flagged, or no longer run: they must be removed. */
  removed: string[];
  /** Flagged statements the baseline covers. */
  known: AuditedStatement[];
}

export function compareWithBaseline(audited: AuditedStatement[], baseline: Baseline): BaselineComparison {
  const flagged = audited.filter((statement) => statement.flags.length > 0);
  const added: AuditedStatement[] = [];
  const known: AuditedStatement[] = [];
  for (const statement of flagged) {
    const entry = baseline.statements[statement.fingerprint];
    const labels = statement.flags.map(flagLabel);
    if (entry && labels.every((label) => entry.flags.includes(label))) known.push(statement);
    else added.push(statement);
  }
  const current = new Map(flagged.map((statement) => [statement.fingerprint, new Set(statement.flags.map(flagLabel))]));
  const removed = Object.entries(baseline.statements)
    .filter(([fingerprint, entry]) => {
      const labels = current.get(fingerprint);
      return !labels || entry.flags.some((label) => !labels.has(label));
    })
    .map(([fingerprint]) => fingerprint)
    .sort();
  return { added, removed, known };
}

/** The baseline that matches this run: existing follow-ups kept, new entries filed under `followUp`. */
export function nextBaseline(audited: AuditedStatement[], previous: Baseline, followUp: string): Baseline {
  const statements: Record<string, BaselineEntry> = {};
  for (const statement of audited.filter((entry) => entry.flags.length > 0).sort((a, b) => a.fingerprint.localeCompare(b.fingerprint))) {
    statements[statement.fingerprint] = {
      flags: statement.flags.map(flagLabel),
      followUp: previous.statements[statement.fingerprint]?.followUp ?? followUp,
      callSite: primaryCallSite(statement).replace(/:\d+$/, ''),
      sql: statement.sql.replace(/\s+/g, ' ').trim().slice(0, 240),
    };
  }
  return { statements };
}

export function writeBaseline(baseline: Baseline, file: URL | string = BASELINE_FILE): void {
  writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`);
}

/** One flagged statement as the report prints it: what, which table, where from. */
export function describeFlagged(statement: AuditedStatement): string {
  const lines = [
    `statement ${statement.fingerprint} (called from ${primaryCallSite(statement)})`,
    `  ${statement.sql.replace(/\s+/g, ' ').trim().slice(0, 400)}`,
    ...statement.flags.map((flag) => `  - ${flag.kind} on ${flag.table}: ${flag.detail}`),
  ];
  return lines.join('\n');
}
