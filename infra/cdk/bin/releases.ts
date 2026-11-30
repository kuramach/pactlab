/**
 * Release history for the deploy and rollback workflows (T-205, ADR 0079). Pure: reads files and arguments, never AWS.
 *   tsx bin/releases.ts record <env> <history.json> <record.json>     the new history (stdout)
 *   tsx bin/releases.ts rollback-plan <env> <history.json> <added-migrations.txt> [wanted]
 *       the plan as JSON (stdout); refused: the reason on stderr, exit 3
 *   tsx bin/releases.ts target <env> <history.json> [wanted]           the target's commit (for git), or exit 3
 */
import { readFileSync } from 'node:fs';
import { ENVIRONMENT_NAMES, type EnvironmentName } from '../config';
import { parseHistory, recordRelease, rollbackPlan, type ReleaseRecord } from '../lib/release-history';

const [command, raw, historyFile, ...rest] = process.argv.slice(2);
const env = (raw === 'live' ? 'prod' : raw) as EnvironmentName;
const usage = () => {
  process.stderr.write('usage: releases.ts record|rollback-plan|target <env> <history.json> …\n');
  process.exit(2);
};
if (!(ENVIRONMENT_NAMES as readonly string[]).includes(env) || !historyFile) usage();
const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};
const history = parseHistory(read(historyFile ?? ''));

if (command === 'record') {
  const record = JSON.parse(read(rest[0] ?? '')) as ReleaseRecord;
  process.stdout.write(`${JSON.stringify(recordRelease(history, record))}\n`);
} else if (command === 'rollback-plan' || command === 'target') {
  const addedFile = command === 'rollback-plan' ? rest[0] : undefined;
  const wanted = command === 'rollback-plan' ? rest[1] : rest[0];
  const added = addedFile ? read(addedFile).split('\n').map((line) => line.trim()).filter(Boolean) : [];
  const plan = rollbackPlan({ env, history, wanted: wanted ?? null, addedMigrations: added });
  if (plan.kind === 'refused') {
    process.stderr.write(`${plan.message}\n`);
    process.exit(3);
  }
  process.stdout.write(command === 'target' ? `${plan.target.sha} ${plan.current.sha}\n` : `${JSON.stringify(plan)}\n`);
} else usage();
