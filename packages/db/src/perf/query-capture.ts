import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Query capture for the index audit (T-204, Layer 1). With `PACTLAB_QUERY_CAPTURE=<dir>`,
 * `startTestDatabase` wraps the PGlite session it hands to Prisma (and the owner session),
 * and every distinct statement is appended to `<dir>/<pid>.jsonl`: its text, a normalized
 * fingerprint, the parameter count, the first call's parameters (synthetic test data only,
 * kept in the capture directory, never committed) and a short call-site stack trimmed to
 * repository frames. Off by default: without the variable nothing is wrapped.
 */

export const QUERY_CAPTURE_ENV = 'PACTLAB_QUERY_CAPTURE';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

/** Which session ran the statement: Prisma (application code) or the owner (test fixtures). */
export type CaptureSource = 'prisma' | 'owner';

export interface CapturedStatement {
  fingerprint: string;
  sql: string;
  normalized: string;
  paramCount: number;
  params: unknown[];
  callSite: string[];
  source: CaptureSource;
}

/** Statements the audit can plan: reads and the writes that find rows (inserts and DDL are not planned). */
const PLANNABLE = /^(select|with|update|delete)\b/i;
/** Session plumbing that is never a query worth planning. */
const PLUMBING = /^select\s+(set_config|current_setting|pg_|app_investor_deal_ids\(\)::text)/i;
const MAX_CALL_SITES = 5;
const MAX_FRAMES = 4;

function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

/**
 * The statement's shape: whitespace collapsed, literals and IN-lists of any length reduced,
 * so the same query from different calls (and different list lengths) has one fingerprint.
 */
export function normalizeStatement(sql: string): string {
  return stripComments(sql)
    .replace(/'(?:[^']|'')*'/g, '?')
    .replace(/\$\d+(?:\s*,\s*\$\d+)+/g, '$N')
    .replace(/(?<![\w$])-?\d+(?:\.\d+)?(?![\w])/g, '?')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function statementFingerprint(sql: string): string {
  return createHash('sha256').update(normalizeStatement(sql)).digest('hex').slice(0, 16);
}

export function isPlannable(sql: string): boolean {
  const text = stripComments(sql).trim();
  return PLANNABLE.test(text) && !PLUMBING.test(text);
}

const SELF = fileURLToPath(import.meta.url);

/** Prisma's runtime is deep: the default 10 frames rarely reach application code. */
function deepStack(): string {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 80;
  try {
    return new Error().stack ?? '';
  } finally {
    Error.stackTraceLimit = limit;
  }
}

/** Repository frames of the current stack, outside node_modules and the capture plumbing. */
export function repoCallSite(stack = deepStack()): string[] {
  const frames: string[] = [];
  for (const line of stack.split('\n').slice(1)) {
    const match = /\(?((?:file:\/\/)?\/[^():]+):(\d+):\d+\)?\s*$/.exec(line.trim());
    if (!match?.[1]) continue;
    const file = match[1].replace(/^file:\/\//, '');
    if (!file.startsWith(REPO_ROOT) || file.includes('/node_modules/') || file === SELF || file.endsWith('/testing/pglite.ts')) continue;
    frames.push(`${relative(REPO_ROOT, file)}:${match[2]}`);
    if (frames.length >= MAX_FRAMES) break;
  }
  return frames;
}

function safeParams(values: unknown): unknown[] {
  if (!Array.isArray(values)) return [];
  return values.map((value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'bigint') return value.toString();
    if (value instanceof Date) return value.toISOString();
    if (value instanceof Uint8Array) return null;
    if (typeof value === 'string') return value.length > 2_000 ? null : value;
    if (typeof value === 'object') {
      const text = JSON.stringify(value);
      return text.length > 2_000 ? null : value;
    }
    return value;
  });
}

/** One writer per process; remembers what it has written so each statement and call site is written once. */
export class QueryRecorder {
  private readonly seen = new Map<string, Set<string>>();
  private readonly file: string;

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true });
    this.file = join(directory, `${process.pid}.jsonl`);
  }

  record(sql: string, params: unknown, source: CaptureSource): void {
    if (typeof sql !== 'string' || !isPlannable(sql)) return;
    const fingerprint = statementFingerprint(sql);
    const sites = this.seen.get(fingerprint) ?? new Set<string>();
    if (sites.size >= MAX_CALL_SITES) return;
    const callSite = prismaCallSite.getStore() ?? repoCallSite();
    const key = `${source}|${callSite.join('>')}`;
    if (sites.has(key)) return;
    sites.add(key);
    this.seen.set(fingerprint, sites);
    const values = safeParams(params);
    const entry: CapturedStatement = {
      fingerprint,
      sql,
      normalized: normalizeStatement(sql),
      paramCount: Array.isArray(params) ? params.length : 0,
      params: values,
      callSite,
      source,
    };
    try {
      appendFileSync(this.file, `${JSON.stringify(entry)}\n`);
    } catch {
      // Capture is diagnostics for the audit; it must never fail a test.
    }
  }
}

let recorder: QueryRecorder | null | undefined;

/** The process's recorder when capture is on, else null. */
export function captureRecorder(): QueryRecorder | null {
  if (recorder === undefined) {
    const directory = process.env[QUERY_CAPTURE_ENV];
    recorder = directory ? new QueryRecorder(directory) : null;
  }
  return recorder;
}

interface Queryable {
  query(sql: string, params?: unknown[], options?: unknown): Promise<unknown>;
  exec(sql: string, options?: unknown): Promise<unknown>;
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
}

export function wrapQueryable<T extends object>(target: T, rec: QueryRecorder, source: CaptureSource): T {
  return new Proxy(target, {
    get(object, property, receiver) {
      const value = Reflect.get(object, property, receiver) as unknown;
      if (typeof value !== 'function') return value;
      if (property === 'query') {
        return (sql: string, params?: unknown[], options?: unknown) => {
          rec.record(sql, params, source);
          return (value as Queryable['query']).call(object, sql, params, options);
        };
      }
      if (property === 'exec') {
        return (sql: string, options?: unknown) => {
          rec.record(sql, [], source);
          return (value as Queryable['exec']).call(object, sql, options);
        };
      }
      if (property === 'transaction') {
        return <R>(fn: (tx: Queryable) => Promise<R>) =>
          (value as Queryable['transaction']).call(object, (tx: Queryable) => fn(wrapQueryable(tx, rec, source)));
      }
      return (value as (...args: unknown[]) => unknown).bind(object);
    },
  });
}

/** Wrap a PGlite session (or any session with query, exec and transaction) when capture is on. */
export function withQueryCapture<T extends object>(session: T, source: CaptureSource): T {
  const rec = captureRecorder();
  return rec ? wrapQueryable(session, rec, source) : session;
}

/**
 * Prisma runs a query long after (and far from) the line that asked for it, so the stack
 * at the driver holds only Prisma's runtime. The client is wrapped instead: each call records
 * its call site synchronously, and the query it starts runs with that site in async context.
 */
const prismaCallSite = new AsyncLocalStorage<string[]>();

const PROMISE_METHODS = ['then', 'catch', 'finally'] as const;

function carrySite(result: unknown, site: string[]): unknown {
  if (!result || (typeof result !== 'object' && typeof result !== 'function')) return result;
  const promise = result as Record<string, unknown>;
  if (typeof promise['then'] !== 'function') return result;
  for (const method of PROMISE_METHODS) {
    const original = promise[method];
    if (typeof original !== 'function') continue;
    try {
      promise[method] = (...args: unknown[]) => prismaCallSite.run(site, () => (original as (...a: unknown[]) => unknown).apply(result, args));
    } catch {
      return result;
    }
  }
  return result;
}

export function wrapClient<T extends object>(target: T, cache = new WeakMap<object, unknown>()): T {
  const cached = cache.get(target);
  if (cached) return cached as T;
  const proxy = new Proxy(target, {
    get(object, property, receiver) {
      const value = Reflect.get(object, property, receiver) as unknown;
      if (typeof property !== 'string' || property.startsWith('_')) return value;
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          const site = repoCallSite();
          const call = property === '$transaction' && typeof args[0] === 'function'
            ? [(tx: object, ...rest: unknown[]) => (args[0] as (...a: unknown[]) => unknown)(wrapClient(tx, cache), ...rest), ...args.slice(1)]
            : args;
          return carrySite(prismaCallSite.run(site, () => (value as (...a: unknown[]) => unknown).apply(object, call)), site);
        };
      }
      if (value && typeof value === 'object') return wrapClient(value, cache);
      return value;
    },
  });
  cache.set(target, proxy);
  return proxy;
}

/** Wrap a Prisma client so captured statements carry the application call site, when capture is on. */
export function withPrismaCallSites<T extends object>(client: T): T {
  return captureRecorder() ? wrapClient(client) : client;
}

/** The application line behind the query being sent now, when the client was wrapped with `wrapClient`. */
export function currentCallSite(): string[] {
  return prismaCallSite.getStore() ?? [];
}
