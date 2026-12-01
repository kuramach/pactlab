import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startTestDatabase } from '../testing/pglite';
import { allowedFlag } from './index-allowlist';
import {
  auditStatements,
  compareWithBaseline,
  describeFlagged,
  nextBaseline,
  readBaseline,
  readCapture,
  writeBaseline,
} from './index-audit';
import { QUERY_CAPTURE_ENV, REPO_ROOT } from './query-capture';

/**
 * `pnpm db:index-audit` (T-204). Runs the API and worker suites with query capture on (or
 * reuses a capture with `--capture <dir>` when it already holds one), plans every statement,
 * and fails on a flagged statement the baseline does not know, or a baseline entry that no
 * longer applies. `UPDATE_INDEX_BASELINE=1` rewrites the baseline instead.
 */

const say = (line: string) => process.stdout.write(`${line}\n`);
const warn = (line: string) => process.stderr.write(`${line}\n`);

const SUITES: { name: string; filter: string }[] = [
  { name: 'api', filter: '@pactlab/api' },
  { name: 'worker', filter: '@pactlab/worker' },
];

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function hasCapture(directory: string): boolean {
  return existsSync(directory) && readdirSync(directory).some((name) => name.endsWith('.jsonl'));
}

function runSuites(directory: string): void {
  mkdirSync(directory, { recursive: true });
  for (const suite of SUITES) {
    say(`index audit: running the ${suite.name} suite with query capture on`);
    const run = spawnSync('pnpm', ['--filter', suite.filter, 'exec', 'vitest', 'run', '--reporter=dot'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      env: { ...process.env, [QUERY_CAPTURE_ENV]: directory },
    });
    // The audit plans what the suite ran; a failing test is the suite's own job to report.
    if (run.status !== 0) warn(`index audit: the ${suite.name} suite exited ${run.status}; planning what it captured`);
  }
}

async function main(): Promise<void> {
  const given = argument('--capture');
  // pnpm runs the script in packages/db; a relative path means where the command was typed.
  const directory = given ? resolve(process.env['INIT_CWD'] ?? process.cwd(), given) : mkdtempSync(join(tmpdir(), 'pactlab-query-capture-'));
  if (!hasCapture(directory)) runSuites(directory);
  else say(`index audit: reusing the capture in ${directory}`);

  const groups = readCapture(directory);
  // Planning must not record itself.
  Reflect.deleteProperty(process.env, QUERY_CAPTURE_ENV);
  const db = await startTestDatabase();
  let audited;
  try {
    audited = await auditStatements(db.owner, groups, allowedFlag);
  } finally {
    await db.stop();
  }

  const application = audited.filter((statement) => statement.source === 'prisma');
  const unplanned = application.filter((statement) => statement.error);
  const flagged = application.filter((statement) => statement.flags.length);
  writeFileSync(join(directory, 'index-audit-report.json'), `${JSON.stringify(audited, null, 2)}\n`);
  say(
    `index audit: ${groups.length} statements captured; ${application.length} application statements planned ` +
      `(${unplanned.length} could not be planned); ${flagged.length} flagged`,
  );
  for (const statement of unplanned.slice(0, 20)) say(`  not planned ${statement.fingerprint}: ${statement.error}`);

  const baseline = readBaseline();
  if (process.env['UPDATE_INDEX_BASELINE'] === '1') {
    const next = nextBaseline(audited, baseline, process.env['INDEX_BASELINE_FOLLOW_UP'] ?? 'T-204b');
    writeBaseline(next);
    say(`index audit: baseline rewritten with ${Object.keys(next.statements).length} entries`);
    return;
  }
  const { added, removed, known } = compareWithBaseline(audited, baseline);
  say(`index audit: ${known.length} flagged statements are in the baseline`);
  if (added.length) {
    warn(`\nindex audit: ${added.length} new statements read a table with no index behind them:\n`);
    for (const statement of added) warn(`${describeFlagged(statement)}\n`);
  }
  if (removed.length) {
    warn(
      `\nindex audit: ${removed.length} baseline entries no longer apply (fixed, or the statement changed). ` +
        `Remove them with UPDATE_INDEX_BASELINE=1 pnpm db:index-audit --capture ${directory}:\n  ${removed.join('\n  ')}`,
    );
  }
  if (added.length || removed.length) process.exitCode = 1;
  else say('index audit: green');
}

await main();
