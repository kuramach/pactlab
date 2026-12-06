import 'reflect-metadata';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createPrismaClient, withTenant } from '@pactlab/db';
import {
  PERF_PRINCIPALS,
  StatementCollector,
  comparePerfBaseline,
  evaluateSection,
  nextPerfBaseline,
  readPerfBaseline,
  renderPerfReport,
  wrapClient,
  writeJson,
  type PerfSection,
  type RequestSample,
} from '@pactlab/db/perf';
import type { DealId, OrganizationId, UserId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import pg from 'pg';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { NotificationDispatcher } from '../notifications/notification-dispatcher';

/**
 * `pnpm perf` (T-204, Layer 2): the API booted in-process against the large-data database
 * (`pnpm perf:seed`), every GET route the Nest router registers driven for the big pact and
 * the big organization as four people, every statement timed at the driver and planned again,
 * budgets enforced against a baseline that may only go down. Writes perf-report.md and
 * perf-report.json into PERF_OUTPUT. Synthetic data only. See docs/runbooks/query-performance.md.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const BASELINE = join(HERE, 'perf-baseline.json');
const ISSUER = 'https://perf.pactlab.test/';
const AUDIENCE = 'https://api.pactlab.test';

const env = (name: string) => process.env[name];
const runtimeUrl = env('PERF_DATABASE_URL');
const ownerUrl = env('PERF_DATABASE_MIGRATION_URL') ?? runtimeUrl;
const output = env('PERF_OUTPUT') ?? join(process.cwd(), 'perf-output');
const repeat = Number(env('PERF_REPEAT') ?? '3');
const pagesDeep = Number(env('PERF_PAGES') ?? '5');
/** Each statement's ceiling (statement_timeout): a statement that reaches it is reported at this time. */
const timeoutMs = Number(env('PERF_STATEMENT_TIMEOUT_MS') ?? '15000');
/** A request slower than this is not repeated, and its other people and variants are skipped: it is already over budget. */
const giveUpMs = Number(env('PERF_GIVE_UP_MS') ?? '5000');
const scale = Number(env('PERF_SCALE') ?? '1');
/** Only the routes matching this pattern (a local check while fixing one breach); the report then covers those alone. */
const onlyRoutes = env('PERF_ROUTES') ? new RegExp(env('PERF_ROUTES') ?? '') : null;
const say = (line: string) => process.stdout.write(`${line}\n`);
const warn = (line: string) => process.stderr.write(`${line}\n`);
if (!runtimeUrl || !ownerUrl) {
  warn('perf: set PERF_DATABASE_URL (the runtime role) and PERF_DATABASE_MIGRATION_URL (the schema owner)');
  process.exit(2);
}

/** Routes outside the benchmark: provider callbacks and sign-in flows answer to signatures and codes, not to data volume. */
const EXCLUDED = [/^\/v1\/webhooks\//, /^\/v1\/oauth\//, /\/callback$/, /^\/v1\/email-events\//, /^\/v1\/malware-scans\/sns$/, /\*/];
/** Reports, exports and search read more by design (the 800 ms budget). */
const HEAVY = /report|export|search|questions|pdf|download|engineering|metrics|qoe|valuation|confirmation|audit-events/;

interface Principal {
  name: string;
  subject: string;
  auth0OrganizationId: string;
  dealId: string;
  organizationId: string;
  userId: string;
}

async function main(runtimeUrl: string, ownerUrl: string): Promise<void> {
  const collector = new StatementCollector();
  collector.install();
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();

  const ids = await owner.query<{ big: string; big_org: string; small: string; small_org: string; lead: string; analyst: string; seller: string; small_user: string }>(
    `SELECT (SELECT id FROM deals WHERE name LIKE 'Project Atlas%' LIMIT 1)::text AS big,
            (SELECT organization_id FROM deals WHERE name LIKE 'Project Atlas%' LIMIT 1)::text AS big_org,
            (SELECT d.id FROM deals d JOIN deal_memberships m ON m.deal_id = d.id JOIN users u ON u.id = m.user_id WHERE u.auth0_subject = $1 ORDER BY d.id LIMIT 1)::text AS small,
            (SELECT o.id FROM organizations o WHERE o.auth0_organization_id = $2)::text AS small_org,
            (SELECT id FROM users WHERE auth0_subject = $3)::text AS lead,
            (SELECT id FROM users WHERE auth0_subject = $4)::text AS analyst,
            (SELECT id FROM users WHERE auth0_subject = $5)::text AS seller,
            (SELECT id FROM users WHERE auth0_subject = $1)::text AS small_user`,
    [PERF_PRINCIPALS.smallOrgUser, PERF_PRINCIPALS.smallOrg.auth0OrganizationId, PERF_PRINCIPALS.dealLead, PERF_PRINCIPALS.analyst, PERF_PRINCIPALS.seller],
  );
  const row = ids.rows[0];
  if (!row?.big || !row.small) throw new Error('perf: the benchmark data is missing; run pnpm perf:seed first');
  const bigFirm = PERF_PRINCIPALS.bigFirm.auth0OrganizationId;
  const principals: Principal[] = [
    { name: 'deal lead', subject: PERF_PRINCIPALS.dealLead, auth0OrganizationId: bigFirm, dealId: row.big, organizationId: row.big_org, userId: row.lead },
    { name: 'analyst', subject: PERF_PRINCIPALS.analyst, auth0OrganizationId: bigFirm, dealId: row.big, organizationId: row.big_org, userId: row.analyst },
    { name: 'seller', subject: PERF_PRINCIPALS.seller, auth0OrganizationId: bigFirm, dealId: row.big, organizationId: row.big_org, userId: row.seller },
    { name: 'small organization', subject: PERF_PRINCIPALS.smallOrgUser, auth0OrganizationId: PERF_PRINCIPALS.smallOrg.auth0OrganizationId, dealId: row.small, organizationId: row.small_org, userId: row.small_user },
  ];

  /** A route's other path parameters, filled from the principal's own pact (the first row by id). */
  const lookups: Record<string, string> = {
    findingId: 'SELECT id::text FROM findings WHERE deal_id = $1 ORDER BY id LIMIT 1',
    documentId: 'SELECT id::text FROM documents WHERE deal_id = $1 ORDER BY id LIMIT 1',
    scenarioId: 'SELECT id::text FROM valuation_scenarios WHERE deal_id = $1 ORDER BY id LIMIT 1',
    runId: 'SELECT id::text FROM valuation_runs WHERE deal_id = $1 ORDER BY id LIMIT 1',
    claimId: 'SELECT id::text FROM deal_claims WHERE deal_id = $1 ORDER BY id LIMIT 1',
    // void-ok: picks one item's id as a route parameter; the route itself reads it
    evidenceId: 'SELECT id::text FROM evidence_items WHERE deal_id = $1 ORDER BY id LIMIT 1',
    connectionId: 'SELECT id::text FROM connections WHERE deal_id = $1 ORDER BY id LIMIT 1',
    syncRunId: 'SELECT id::text FROM sync_runs WHERE deal_id = $1 ORDER BY id LIMIT 1',
    pageNumber: "SELECT '1' AS id",
    bugId: 'SELECT id::text FROM bug_reports ORDER BY id LIMIT 1',
    slug: 'SELECT slug AS id FROM organizations ORDER BY id LIMIT 1',
    market: "SELECT 'US' AS id",
    target: "SELECT 'FINANCIAL_PNL' AS id",
    dimension: "SELECT 'pact' AS id",
  };
  const resolved = new Map<string, string | null>();
  const resolveParam = async (name: string, dealId: string): Promise<string | null> => {
    const key = `${name}:${dealId}`;
    if (resolved.has(key)) return resolved.get(key) ?? null;
    const sql = lookups[name];
    const value = sql ? ((await owner.query<{ id: string }>(sql, sql.includes('$1') ? [dealId] : [])).rows[0]?.id ?? null) : null;
    resolved.set(key, value);
    return value;
  };

  const routes = new Set<string>();
  const pair = await generateKeyPair('RS256');
  const signingKey: CryptoKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'perf', alg: 'RS256' };
  const prisma = wrapClient(createPrismaClient({ connectionString: runtimeUrl, maxConnections: 5, statementTimeoutMs: timeoutMs }));
  const app: NestFastifyApplication = await createApp(
    {
      prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-perf', { level: env('PERF_LOG_LEVEL') === 'error' ? 'error' : 'silent' }),
    },
    { onRoute: (route) => (Array.isArray(route.method) ? route.method : [route.method]).includes('GET') && routes.add(route.url) },
  );
  await app.init();
  const tokens = new Map<string, string>();
  for (const principal of principals) {
    tokens.set(
      principal.name,
      await new SignJWT({ org_id: principal.auth0OrganizationId })
        .setProtectedHeader({ alg: 'RS256', kid: 'perf' })
        .setSubject(principal.subject)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('2h')
        .sign(signingKey),
    );
  }

  const requests: RequestSample[] = [];
  const skipped: string[] = [];
  const statementCount = () => [...collector.records.values()].reduce((sum, record) => sum + record.durations.length, 0);
  const request = async (principal: Principal, pattern: string, url: string, variant: string): Promise<{ status: number; body: unknown }> => {
    const label = `${principal.name} GET ${pattern}${variant}`;
    const before = statementCount();
    const started = performance.now();
    let status = 0;
    let body: unknown = null;
    await collector.measure(label, async () => {
      // No client-side timeout: a request abandoned while it still runs would hold its locks into the next one.
      // statement_timeout bounds every statement instead, and a request that hit it answers with an error.
      const response = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tokens.get(principal.name) ?? ''}` } });
      status = response.statusCode;
      if (status >= 500) warn(`perf: ${label} answered ${status}: ${response.body.slice(0, 300)}`);
      try {
        body = response.json();
      } catch {
        body = null; // silent-ok: a file or a page, not JSON; only its timing is read
      }
    });
    requests.push({ label, route: `GET ${pattern}${variant}`, principal: principal.name, status, durationMs: performance.now() - started, heavy: HEAVY.test(pattern) || variant.includes('?q='), statements: statementCount() - before });
    return { status, body };
  };

  const slowRoutes = new Set<string>();
  const getRoutes = [...routes].filter((url) => url.startsWith('/v1/') && !EXCLUDED.some((pattern) => pattern.test(url)) && (!onlyRoutes || onlyRoutes.test(url))).sort();
  say(`perf: ${getRoutes.length} GET routes from the router; ${principals.length} people`);
  for (const pattern of getRoutes) {
    const params = [...pattern.matchAll(/:(\w+)/g)].flatMap((match) => (match[1] ? [match[1]] : []));
    for (const principal of principals) {
      let url = pattern;
      let missing: string | null = null;
      for (const param of params) {
        const value = param === 'dealId' ? principal.dealId : param === 'organizationId' ? principal.organizationId : await resolveParam(param, principal.dealId);
        if (!value) {
          missing = param;
          break;
        }
        url = url.replace(`:${param}`, encodeURIComponent(value));
      }
      if (missing) {
        if (principal.name === 'deal lead') skipped.push(`\`GET ${pattern}\`: needs :${missing}, which the benchmark does not seed`);
        continue;
      }
      if (slowRoutes.has(pattern)) continue;
      const times = principal.name === 'deal lead' ? repeat : 1;
      let first: { status: number; body: unknown } | null = null;
      for (let i = 0; i < times; i += 1) {
        const startedAt = performance.now();
        const result = await request(principal, pattern, url, '');
        first ??= result;
        if (performance.now() - startedAt > giveUpMs) {
          slowRoutes.add(pattern);
          skipped.push(`\`GET ${pattern}\`: over ${giveUpMs} ms for the ${principal.name}; not repeated, other people and variants skipped`);
          break;
        }
      }
      if (slowRoutes.has(pattern)) continue;
      if (principal.name !== 'deal lead' || !first || first.status !== 200) continue;
      // Lists: walk the keyset pages, and try a search where the route takes one.
      const page = pageOf(first.body);
      let cursor = page?.nextCursor ?? null;
      for (let depth = 2; cursor && depth <= pagesDeep + 1; depth += 1) {
        const next = await request(principal, pattern, `${url}${url.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}`, ' (next pages)');
        cursor = next.status === 200 ? (pageOf(next.body)?.nextCursor ?? null) : null;
      }
      if (page) await request(principal, pattern, `${url}${url.includes('?') ? '&' : '?'}q=change`, ' ?q=');
    }
  }

  // The digest: one dispatcher pass over every pending notification.
  const dispatcher = app.get(NotificationDispatcher, { strict: false });
  if (dispatcher) {
    const before = statementCount();
    const started = performance.now();
    let status = 200;
    try {
      await collector.measure('job notification digest', () => dispatcher.run());
    } catch {
      status = 500; // handled: recorded in the report as a failed job
    }
    requests.push({ label: 'job notification digest', route: 'JOB notification digest', principal: 'api', status, durationMs: performance.now() - started, heavy: true, statements: statementCount() - before });
  }

  // A planted slow query (PERF_PLANT_SLOW=1): a statement that takes 200 ms, four times its budget, proves the budgets fail the run.
  if (env('PERF_PLANT_SLOW') === '1') {
    const [lead] = principals;
    try {
      if (lead) {
        await collector.measure('planted slow query', () =>
          withTenant(prisma, { organizationId: lead.organizationId as OrganizationId, userId: lead.userId as UserId, organizationRole: 'ORG_ADMIN', dealIds: [lead.dealId as DealId] }, (tx) =>
            tx.$queryRawUnsafe(`SELECT count(*)::int AS planted_slow_query FROM pg_sleep(0.2)`),
          ),
        );
      }
    } catch (error) {
      warn(`perf: the planted slow query failed: ${error instanceof Error ? error.message : String(error)}`); // handled: reported, the run goes on
    }
  }

  await app.close();
  await owner.end();
  const api = await evaluateSection('API requests', collector, requests, runtimeUrl, (line) => say(`perf: ${line}`), timeoutMs);
  const sections: PerfSection[] = [api];
  const workerFile = join(output, 'worker-section.json');
  if (existsSync(workerFile)) sections.push(JSON.parse(readFileSync(workerFile, 'utf8')) as PerfSection);
  else skipped.push('worker jobs: no worker-section.json (run `pnpm --filter @pactlab/worker perf:jobs` first)');

  const breaches = sections.flatMap((section) => section.breaches);
  const baseline = readPerfBaseline(BASELINE);
  const seedFile = join(output, 'seed.json');
  const seededRows = existsSync(seedFile) ? (JSON.parse(readFileSync(seedFile, 'utf8')) as { rows: Record<string, number> }).rows : null;
  mkdirSync(output, { recursive: true });
  if (env('PERF_UPDATE_BASELINE') === '1' && onlyRoutes) throw new Error('perf: PERF_UPDATE_BASELINE needs every route; unset PERF_ROUTES');
  if (env('PERF_UPDATE_BASELINE') === '1') {
    const next = nextPerfBaseline(breaches, baseline, env('PERF_BASELINE_FOLLOW_UP') ?? 'T-204c');
    writeJson(BASELINE, next);
    say(`perf: baseline rewritten with ${Object.keys(next.breaches).length} known breaches`);
  }
  const comparison = env('PERF_UPDATE_BASELINE') === '1' ? { added: [], removed: [] } : comparePerfBaseline(breaches, baseline);
  // A partial-scale run measures less than the budgets were set for: it reports, and fails only on new breaches.
  if (scale !== 1 || onlyRoutes) comparison.removed = [];
  writeFileSync(join(output, 'perf-report.md'), renderPerfReport(sections, { scale, seededRows, skipped }, comparison));
  writeJson(join(output, 'perf-report.json'), { scale, sections, comparison: { added: comparison.added.map((breach) => breach.id), removed: comparison.removed }, skipped });
  say(`perf: ${requests.length} requests; ${breaches.length} breaches (${comparison.added.length} new, ${comparison.removed.length} fixed); report in ${join(output, 'perf-report.md')}`);
  for (const breach of comparison.added.slice(0, 30)) warn(`perf: NEW ${breach.kind} ${breach.id}: ${breach.detail}${breach.callSite ? ` (${breach.callSite})` : ''}`);
  for (const id of comparison.removed) warn(`perf: FIXED ${id}: remove it from the baseline (PERF_UPDATE_BASELINE=1)`);
  await prisma.$disconnect();
  if (comparison.added.length || comparison.removed.length) process.exitCode = 1;
}

function pageOf(body: unknown): { nextCursor: string | null } | null {
  if (!body || typeof body !== 'object') return null;
  const value = body as Record<string, unknown>;
  const candidate = (Array.isArray(value['items']) ? value : value['page']) as Record<string, unknown> | undefined;
  if (!candidate || !Array.isArray(candidate['items'])) return null;
  return { nextCursor: typeof candidate['nextCursor'] === 'string' ? candidate['nextCursor'] : null };
}

await main(runtimeUrl, ownerUrl);
