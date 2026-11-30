#!/usr/bin/env bash
# Open or update the query-performance triage issue after a nightly `pnpm perf` breach (T-204, .github/workflows/perf.yml).
# The issue carries the env-triage detail block, so Kumar's `triage-approved` label files the task through
# triage-to-task.yml as for the other nightly checks. Needs GH_TOKEN, PERF_OUTPUT and RUN_URL.
set -euo pipefail
report="${PERF_OUTPUT:?}/perf-report.json"
[ -f "$report" ] || { echo "perf issue: no report at $report; nothing to file"; exit 0; }
body_file="$(mktemp)"
node - "$report" "${RUN_URL:-}" > "$body_file" <<'NODE'
const [file, runUrl] = process.argv.slice(2);
const report = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
const breaches = report.sections.flatMap((section) => section.breaches);
const added = new Set(report.comparison.added);
const rows = breaches.filter((breach) => added.has(breach.id)).slice(0, 40);
const services = new Set(rows.map((breach) => (breach.callSite ?? '').startsWith('apps/worker') ? 'worker' : 'api'));
const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 300);
console.log('The nightly large-data benchmark (T-204) found statements or requests over budget that the baseline does not know.');
console.log('');
console.log('<!-- env-triage-detail:start -->');
console.log('| Field | Value |');
console.log('|---|---|');
console.log('| Environment | perf |');
console.log(`| Services | ${[...services].join(', ') || 'api'} |`);
console.log(`| Run | ${runUrl} |`);
console.log(`| New breaches | ${report.comparison.added.length} |`);
console.log(`| Fixed, still in the baseline | ${report.comparison.removed.length} |`);
console.log('');
console.log('| Kind | Breach | Detail | Called from | Index that would serve it |');
console.log('|---|---|---|---|---|');
for (const breach of rows) console.log(`| ${breach.kind} | \`${cell(breach.id)}\` | ${cell(breach.detail)} | ${cell(breach.callSite)} | ${cell(breach.suggestion)} |`);
for (const id of report.comparison.removed.slice(0, 20)) console.log(`| FIXED | \`${cell(id)}\` | remove from apps/api/src/perf/perf-baseline.json | | |`);
console.log('<!-- env-triage-detail:end -->');
console.log('');
console.log('Plans, `EXPLAIN (ANALYZE, BUFFERS)` and the slowest statements are in the run\'s `perf-report` artifact. Runbook: docs/runbooks/query-performance.md.');
NODE
gh label create perf-breach --color B60205 --description 'Nightly query-performance benchmark breach (T-204)' --force >/dev/null
gh label create env-triage --color 5319E7 --description 'Pre-production triage finding' --force >/dev/null
existing="$(gh issue list --state open --label perf-breach --json number --jq '.[0].number // empty')"
if [ -n "$existing" ]; then
  gh issue comment "$existing" --body-file "$body_file"
  echo "perf issue: updated #$existing"
else
  gh issue create --title "[env-triage:perf] Query performance budget breached" --label perf-breach --label env-triage --body-file "$body_file"
fi
