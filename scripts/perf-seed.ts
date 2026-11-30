/**
 * `pnpm perf:seed` (T-204, Layer 2): seed the large-data benchmark database. Deterministic,
 * synthetic only; the database's name must contain "perf". See docs/runbooks/query-performance.md.
 *
 *   PERF_DATABASE_MIGRATION_URL=postgresql://pactlab_owner:…@localhost:5432/pactlab_perf pnpm perf:seed --reset
 *   PERF_SCALE=0.05 …   a twentieth of the per-pact volumes, for a quick local check
 *
 * `--reset` drops and recreates the database and applies every migration first.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PERF_VOLUMES, resetPerfDatabase, seedPerfDatabase } from '../packages/db/src/perf/perf-seed';

const url = process.env['PERF_DATABASE_MIGRATION_URL'];
if (!url) {
  console.error('perf seed: set PERF_DATABASE_MIGRATION_URL (the schema owner) to a database whose name contains "perf"');
  process.exit(2);
}
const scale = Number(process.env['PERF_SCALE'] ?? '1');
if (process.argv.includes('--reset')) {
  await resetPerfDatabase(url);
  const migrate = spawnSync('pnpm', ['--filter', '@pactlab/db', 'migrate:deploy'], { stdio: 'inherit', env: { ...process.env, DATABASE_MIGRATION_URL: url } });
  if (migrate.status !== 0) process.exit(migrate.status ?? 1);
}
console.log(`perf seed: scale ${scale}; big pact ${Math.round(PERF_VOLUMES.bigPact.evidenceItems * scale)} evidence items, ${Math.round(PERF_VOLUMES.bigPact.auditEvents * scale)} audit events`);
const summary = await seedPerfDatabase(url, { scale, log: (line) => console.log(line) });
const output = process.env['PERF_OUTPUT'];
if (output) {
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'seed.json'), `${JSON.stringify({ scale, ...summary }, null, 2)}\n`);
}
console.log(`perf seed: done in ${summary.seconds.toFixed(0)}s; big pact ${summary.bigPactId}`);
