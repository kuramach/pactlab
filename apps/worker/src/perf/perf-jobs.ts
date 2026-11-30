import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createPrismaClient } from '@pactlab/db';
import { StatementCollector, evaluateSection, wrapClient, writeJson, type RequestSample } from '@pactlab/db/perf';
import { newId } from '@pactlab/domain';
import pg from 'pg';
import { processNoopJob } from '../jobs/noop';
import { processSigningPollSweep } from '../jobs/signing-poll-sweep';

/**
 * The worker's half of `pnpm perf` (T-204, Layer 2): its jobs, run once against the big pact
 * on the large-data database, every statement timed and planned. Writes `worker-section.json`
 * into PERF_OUTPUT for the API run to fold into the report. Synthetic data only.
 */

const say = (line: string) => process.stdout.write(`${line}\n`);
const warn = (line: string) => process.stderr.write(`${line}\n`);
const runtimeUrl = process.env['PERF_DATABASE_URL'];
const ownerUrl = process.env['PERF_DATABASE_MIGRATION_URL'] ?? runtimeUrl;
const output = process.env['PERF_OUTPUT'] ?? join(process.cwd(), 'perf-output');
if (!runtimeUrl || !ownerUrl) {
  warn('perf jobs: set PERF_DATABASE_URL (the runtime role) and PERF_DATABASE_MIGRATION_URL (the schema owner)');
  process.exit(2);
}

const collector = new StatementCollector();
collector.install();
const prisma = wrapClient(createPrismaClient({ connectionString: runtimeUrl, maxConnections: 4 }));

const owner = new pg.Client({ connectionString: ownerUrl });
await owner.connect();
const pact = await owner.query<{ id: string; organization_id: string; created_by: string }>(
  `SELECT id, organization_id, created_by FROM deals WHERE name LIKE 'Project Atlas%' LIMIT 1`,
);
await owner.end();
const big = pact.rows[0];
if (!big) {
  warn('perf jobs: no big pact; run pnpm perf:seed first');
  process.exit(2);
}

const requests: RequestSample[] = [];
async function job(name: string, fn: () => Promise<unknown>): Promise<void> {
  const before = [...collector.records.values()].reduce((sum, record) => sum + record.durations.length, 0);
  const started = performance.now();
  let status = 200;
  try {
    await collector.measure(`job ${name}`, fn);
  } catch (error) {
    status = 500;
    warn(`perf jobs: ${name} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  const after = [...collector.records.values()].reduce((sum, record) => sum + record.durations.length, 0);
  requests.push({ label: `job ${name}`, route: `JOB ${name}`, principal: 'worker', status, durationMs: performance.now() - started, heavy: true, statements: after - before });
}

// A sync run's lifecycle on the big pact (start, record, finish): the job every connector sync goes through.
await job('sync run (noop) on the big pact', () =>
  processNoopJob({ prisma }, {
    jobId: newId(),
    organizationId: big.organization_id,
    dealId: big.id,
    type: 'system.noop',
    schemaVersion: 1,
    idempotencyKey: newId(),
    attempt: 0,
    requestedBy: big.created_by,
    correlationId: 'perf',
  }),
);
// The signing sweep reads open envelopes across every organization.
await job('signing poll sweep', () => processSigningPollSweep({ prisma, signingProviders: {} }, () => Date.now(), 0));

const section = await evaluateSection('Worker jobs', collector, requests, runtimeUrl, (line) => say(`perf jobs: ${line}`));
mkdirSync(output, { recursive: true });
writeJson(join(output, 'worker-section.json'), section);
say(`perf jobs: ${requests.length} jobs, ${section.breaches.length} breaches; wrote ${join(output, 'worker-section.json')}`);
await prisma.$disconnect();
