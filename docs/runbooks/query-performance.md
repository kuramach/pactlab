# Query performance: index coverage and the large-data benchmark (T-204)

Two checks keep database queries fast, at two scales.

| | Layer 1: index coverage | Layer 2: large-data benchmark |
|---|---|---|
| Command | `pnpm db:index-audit` | `pnpm perf` |
| Data | the API and worker test suites (tiny) | 1M evidence items, 2M audit events, 200 organizations |
| Proves | every statement has an index that can serve it | statements and requests stay inside their time budgets |
| Runs | every CI run (`index-audit` job in `ci.yml`) | nightly on main and on demand (`perf.yml`) |
| Baseline | `packages/db/src/perf/index-baseline.json` | `apps/api/src/perf/perf-baseline.json` |

Both baselines may only go down: a new finding fails the run, and so does a baseline entry that no longer applies.

## Layer 1: index coverage

On a tiny database Postgres prefers whole-table scans, so a plan proves nothing. The audit plans each statement with **sequential scans disabled** instead: whatever whole-table work is left has no index behind it.

1. **Capture.** With `PACTLAB_QUERY_CAPTURE=<dir>`, `startTestDatabase` (`packages/db/src/testing/pglite.ts`) wraps the PGlite session Prisma uses and the owner session, and wraps the Prisma client so each statement carries the application line that asked for it. Every distinct statement goes to `<dir>/<pid>.jsonl` (text, fingerprint, parameter count, the first call's parameters, a call site trimmed to repository frames). Off by default.
2. **Plan.** `pnpm db:index-audit` runs the API and worker suites with capture on (about ten minutes), then plans each application statement in a fresh migrated PGlite (Postgres 18):
   - `EXPLAIN (GENERIC_PLAN, FORMAT JSON)`, sent over the simple query protocol (PGlite supports it); a statement whose parameter types nothing fixes is planned with its first call's values instead;
   - `SET LOCAL enable_seqscan = off`, as `pactlab_app` with a tenant set, so the RLS predicates are planned too (as the owner only when the statement reads a table `pactlab_app` cannot);
   - every table and index first given the same large size (a million rows), because an empty database prices every index alike and the planner's choice among them would be arbitrary.
   Owner statements are test fixtures and assertions: counted, never planned.
3. **Flags** (`packages/db/src/perf/plan-analysis.ts`):
   - `SEQ_SCAN`: a table still read whole.
   - `TENANT_ONLY_INDEX`: the only index condition is the tenant's own (the caller's pacts or organization) and the real filter runs on every row of the pact. Fine on a small pact; a million rows on a big one.
   - `SORT_BEFORE_LIMIT`: a whole table sorted to return the first rows.
   - `NESTED_LOOP_SEQ_SCAN`: a nested loop reading a table whole once per outer row.
4. **Allowlist** (`packages/db/src/perf/index-allowlist.ts`): tables where a flag is acceptable, each with its reason and the kinds allowed. Keep it short; a table that grows with customers is allowed at most a tenant-only index, and only where one pact's (or organization's) rows stay few by nature.

### Reading a failure

```
index audit: 1 new statements read a table with no index behind them:

statement 3f2a… (called from apps/api/src/findings/findings.service.ts:212)
  SELECT id FROM findings WHERE title = $1
  - TENANT_ONLY_INDEX on findings: findings_organization_id_deal_id_… narrows to the tenant only; Filter: (title = $1) …
```

The statement, the table, why, and the line that asked. Add an index whose leading columns match the tenant columns and then the filter (see "Adding an index on live"), or, when the query needs redesign, baseline it with a follow-up task.

### Running it

```bash
pnpm db:index-audit                           # run the suites with capture, plan, compare
pnpm db:index-audit --capture /tmp/capture    # reuse a capture that is already there (plans in seconds)
UPDATE_INDEX_BASELINE=1 pnpm db:index-audit --capture /tmp/capture   # rewrite the baseline
```

`UPDATE_INDEX_BASELINE=1` keeps existing entries' follow-up tasks and files new ones under `INDEX_BASELINE_FOLLOW_UP` (default `T-204b`). Only rewrite it to remove what you fixed, or to record a finding you have filed a task for. The full report (every statement, its flags or its planning error) is `<capture>/index-audit-report.json`.

In CI the capture is cached by the hash of the sources it comes from, so an unchanged tree plans in seconds and a changed one runs the suites once, beside the build.

**Known limits.** SECURITY DEFINER functions (the side sets `app_buyer_side_deals()` and the like) are not planned inside; statements built differently per call are captured as each shape the suites produced; enum comparisons under RLS never become index conditions (enum equality is not leakproof), which the audit reports as tenant-only (an organization's comparables are allowlisted for it).

**Policies ask once per statement (T-204b, ADR 0080).** A policy reads the caller's pact list as `ANY ((SELECT app_current_deal_ids())::uuid[])`, a side as `deal_id IN (SELECT s.deal_id FROM app_<side>_deals() AS s(deal_id))` and a membership check as `(SELECT app_is_org_member())`; never `app_is_buyer_side(deal_id)` or a bare `app_current_deal_ids()`, which run for every row (`packages/db/src/rls-side-sets.test.ts` fails on them). The audit counts these initplans and hashed subplans as tenant conditions.

## Layer 2: the large-data benchmark

```bash
pnpm local:up
export PERF_DATABASE_MIGRATION_URL=postgresql://pactlab_owner:pactlab_owner_local@localhost:5432/pactlab_perf
export PERF_DATABASE_URL=postgresql://pactlab_api:pactlab_api_local@localhost:5432/pactlab_perf
pnpm perf                       # drop, create, migrate, seed, run the worker's jobs and every GET route, report
PERF_SCALE=0.1 pnpm perf        # a tenth of the per-pact volumes: a quicker local run
PERF_SKIP_SEED=1 pnpm perf      # measure again over the data already seeded
PERF_SKIP_SEED=1 PERF_ROUTES='anchors|benchmark' pnpm perf   # only these routes, while fixing a breach (never rewrites the baseline)
PERF_LOG_LEVEL=error …          # print the API's errors (a route answering 5xx is also named on stderr)
```

The database's name must contain `perf`: the seed drops and recreates it. **Disk:** the full scale needs about 8 GB free for Postgres; `PERF_SCALE=0.1` about 1 GB. Drop the database afterwards (`DROP DATABASE pactlab_perf`) on a laptop.

### What it does

1. **Seeds** (`scripts/perf-seed.ts` → `packages/db/src/perf/perf-seed.ts`): deterministic, synthetic, `generate_series` server-side as the schema owner with row triggers off, then `ANALYZE`. Volumes are the named constants in `PERF_VOLUMES`: 200 organizations; a big firm with 2,000 pacts, 500 members and 1,000 bug reports; the big pact with 1,000,000 evidence items (invoice lines, five years of monthly P&L, delivery issues), 50,000 documents, 20,000 findings, 5,000 claims, 20 valuation scenarios and 200 runs, 2,000,000 audit events and 100,000 notifications; a long tail of five small pacts in each other organization. A full seed takes a few minutes.
2. **Runs the worker's jobs** (`apps/worker/src/perf/perf-jobs.ts`): a sync-run lifecycle on the big pact and the signing poll sweep.
3. **Drives every GET route** (`apps/api/src/perf/perf-run.ts`): the API boots in-process; the routes come from the Nest router itself (a new route is covered automatically). Four people: the big firm's deal lead, an analyst and the seller on the big pact, and a small organization's user on its own pact. Path parameters besides `:dealId` are filled from the person's own pact (`:organizationId` from their organization; a bug, a market, an import target, a metered dimension and a page number from the seed's own values); a route needing one the seed does not hold is listed under "Not driven". Lists are walked through their keyset pages (`PERF_PAGES`, default 5) and tried with `?q=`. The notification digest runs once. A request over `PERF_GIVE_UP_MS` (5 s) is not repeated and its other people and variants are skipped; each statement is capped at `PERF_STATEMENT_TIMEOUT_MS` (15 s, `statement_timeout`), and a statement that reaches it is reported at that time.
4. **Measures** at the driver (`pg_stat_statements` is not loaded in the local or CI Postgres): every statement's duration, rows returned, request and call site. Every distinct statement is planned again with its first call's values and its transaction's tenant settings; one over budget also runs under `EXPLAIN (ANALYZE, BUFFERS)` in a transaction that is rolled back.

### Budgets (`PERF_BUDGETS`, `packages/db/src/perf/perf-report.ts`)

| Budget | Limit |
|---|---|
| Each statement | p95 ≤ 50 ms |
| Each request | p95 ≤ 300 ms |
| Reports, exports, search and analysis screens | p95 ≤ 800 ms |
| Sequential scans | none on a table over 10,000 rows |
| Rows returned | no statement returns more than 101 rows (a page of 100 and the one that says another exists) |

### Reading the report

`$PERF_OUTPUT/perf-report.md` (nightly: the `perf-report` artifact, and the job summary): the slowest requests and statements with their call sites; each new breach with its statement, plan, `EXPLAIN (ANALYZE, BUFFERS)` and, for a scan, the index that would serve it. `perf-report.json` holds everything. A breach's id is its kind and the statement's fingerprint (or the route), so the same problem keeps the same id across runs.

On a new breach the nightly job opens (or comments on) the `[env-triage:perf]` issue, labelled `env-triage` and `perf-breach`. Label it `triage-approved` to file the task (`triage-to-task.yml`).

**Valuation runs are the engine's (T-204c).** Each seeded scenario has an assumption set and runs whose `inputs` and `result` come from the valuation engine: `apps/api/src/perf/perf-valuation.ts` defines the inputs (ARR multiple and DCF, each with a sensitivity grid), and `packages/db/src/perf/perf-valuation-runs.ts` holds them with the engine's results (the seed cannot depend on `@pactlab/calculations`). `apps/api/src/perf/perf-valuation.test.ts` fails when the two drift apart; rewrite the file with `PERF_WRITE_VALUATION_RUNS=1 pnpm --filter @pactlab/api exec vitest run src/perf/perf-valuation.test.ts`.

### The baseline

```bash
PERF_SKIP_SEED=1 PERF_UPDATE_BASELINE=1 pnpm perf     # rewrite apps/api/src/perf/perf-baseline.json
```

New entries are filed under `PERF_BASELINE_FOLLOW_UP` (default `T-204c`). An entry may carry `calculationInput`: the whole set a calculation reads by design (a pact's team, the caller's pact ids, every accepted finding a valuation prices), never returned as a list, with the reason it cannot be a page or an aggregate. Write it by hand in the JSON; a rewrite keeps it. A run at `PERF_SCALE` other than 1 fails only on new breaches; it cannot say a known one is fixed. Never change a query's results to meet a budget.

## Adding an index on live

1. **Expand only**, in a new migration: `CREATE INDEX IF NOT EXISTS …`, inside `BEGIN; SET LOCAL lock_timeout = '5s'; … COMMIT;` (see `20270213000000_query_index_coverage`). Re-runnable; rollback is `DROP INDEX IF EXISTS`.
2. Add the same `@@index` (with its `map:` name) to `schema.prisma`, so `prisma migrate diff` stays empty for it.
3. **Lead with the tenant columns** RLS gives (`organization_id`, `deal_id`), then the equality filters, then the order (`created_at DESC, id DESC` for keyset pages).
4. **Size first.** `CREATE INDEX` in a transaction blocks writes to the table while it builds. On a live table under a million rows that is seconds and the deploy migration is fine. Above that, or on a table written constantly (`evidence_items`, `audit_events`, `sync_run_evidence` once they are large), build it **outside the deploy migration** with `CREATE INDEX CONCURRENTLY IF NOT EXISTS …` from an ops task (`scripts/ops-task.sh`), wait for it, check `pg_index.indisvalid`, then ship the migration with `IF NOT EXISTS` so it is a no-op. `CONCURRENTLY` cannot run in a transaction, so it never goes in a Prisma migration. A failed concurrent build leaves an invalid index: drop it and build again.
5. Run `pnpm db:index-audit` (the flag disappears; remove its baseline entry) and, for a Layer 2 finding, `pnpm perf` at full scale.

## Follow-ups

- `T-204b` (done): the RLS predicates evaluated per row (ADR 0080), and the Layer 1 entries for documents, comparables, the members console, `/v1/me` and the signing sweep.
- `T-204c` (done): the first full-scale baseline, 28 entries (31 before; run locally at scale 1, two runs in a row with no change: the nightly fails before it seeds, below), and its fixes:
  - the organization's audit trail reads the new `audit_events_organization_chain_idx` backwards: 4 s → under 1 ms (`?dealId=` already read the pact's chain);
  - the evidence types are a loose index scan: a million rows into the application → one probe per type;
  - the metrics cap is checked from ids, in no order, before any payload: a 500 (Prisma's 32,767-parameter limit, reached at 10,923 rows by the citations include) became the intended 422, in about 60 ms; a pact under the cap reads its citations in batches;
  - valuation, anchors and benchmark read a pact's asking price and its value-confirming findings once per list, filtered in the database, and present scenarios one at a time: 500s (transaction timeouts) → about 200 ms;
  - the connections overview counts without its sync-run lookups; the comparables reader check groups memberships by role (2,000 rows → a handful);
  - the seed's valuation runs are the engine's, so those routes are measured; bug reports and the missing route parameters are seeded, so their routes are driven;
  - 12 baseline entries are marked `calculationInput`, each with its reason.
- `T-204e` (to file): what T-204c leaves.
  - Exact counts over a million-row pact (the evidence browser's total, each connection's evidence count, the criticals evidence mark): 0.4–1.5 s however indexed, because RLS and the void check run per row. They need a maintained count, or a capped one ("over 100,000"): a product decision.
  - The intake's customer gaps read the first 50,000 invoice lines in no order: on a big pact a sampled result, not only a slow one.
  - A seller's evidence browser on a pact where nothing is shared walks every row (visibility is an enum, which RLS cannot use as an index condition).
  - "My bug reports" (`app_bug_mine_list`, `GET /v1/bug-reports/mine`) returns every report unpaged (500 in the benchmark): page it (T-126).
  - The intake (1.5 s) and the pack metrics (1.3 s) are whole-pact calculations; they need the counts above or a cached result.
  - Layer 1 entry `85efb7bb31df1c7a` (a pact's audit trail, `?dealId=`): planned generically, the policy's `OR (deal_id IS NULL …)` makes the planner prefer the organization chain filtered to the pact. The application's statements are planned with their values (unnamed statements), where it reads `audit_events_deal_chain_idx` (0.7 ms at scale 1); a generic plan of the same read was already a bitmap scan of the pact's 2 million events before the new index.
- **The nightly (`perf.yml`) fails before it seeds**: it never runs `pnpm --filter @pactlab/db generate`, so `@pactlab/db` cannot load its generated client. One step before "Benchmark" fixes it (outside T-204c's paths).
- `T-204d` (to file): the two Layer 1 entries left, `evidence_voids` (withdrawal flags) and `evidence_edges` (lineage). The benchmark seeds no voids or edges, so their cost at volume is unmeasured; seed them, then rewrite each as a per-row lookup if the hashed subplan holds.
