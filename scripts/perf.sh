#!/usr/bin/env bash
# `pnpm perf` (T-204, Layer 2): seed the large-data benchmark, run the worker's jobs and every GET
# route against it, enforce the budgets and write perf-report.md. Synthetic data only.
#   PERF_DATABASE_MIGRATION_URL  schema owner, a database whose name contains "perf" (dropped and recreated)
#   PERF_DATABASE_URL            the runtime role on the same database
#   PERF_OUTPUT                  where the report goes (default ./perf-output)
#   PERF_SCALE                   per-pact volume multiplier (default 1, the budgets' scale)
# See docs/runbooks/query-performance.md.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PERF_DATABASE_MIGRATION_URL:?set PERF_DATABASE_MIGRATION_URL (the schema owner)}"
: "${PERF_DATABASE_URL:?set PERF_DATABASE_URL (the runtime role)}"
export PERF_OUTPUT="${PERF_OUTPUT:-$PWD/perf-output}"
mkdir -p "$PERF_OUTPUT"
rm -f "$PERF_OUTPUT/worker-section.json" "$PERF_OUTPUT/seed.json"
if [ "${PERF_SKIP_SEED:-0}" != 1 ]; then
  pnpm --silent perf:seed --reset
fi
pnpm --silent --filter @pactlab/worker perf:jobs
pnpm --silent --filter @pactlab/api perf:run
