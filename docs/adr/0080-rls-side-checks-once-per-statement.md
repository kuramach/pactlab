# ADR 0080: RLS checks are evaluated once per statement, not once per row (T-204b)

**Status:** accepted (T-204b, 2026-11-30). Builds on ADR 0014 (guests), ADR 0015 (bidders), ADR 0073 (seller side), ADR 0075 (seller party) and T-204's query-performance checks (`docs/runbooks/query-performance.md`).

## Context
- The large-data benchmark (T-204) read evidence at about 0.5 ms a row as the big firm's deal lead: 10 s for 20,000 items, timeouts at the million it targets. `EXPLAIN (ANALYZE, BUFFERS)` put the time in the heap filter, not in any scan.
- The filter is the policies, and three of their parts ran for every row they checked:
  - **The caller's pact list.** `deal_id = ANY (app_current_deal_ids())` is inlined to a cast of the `app.deal_ids` setting. As an index condition it is evaluated once; as a filter (every statement that also names its pact, and every sequential scan) the setting is parsed again for each row: 2,000 ids for that deal lead. Measured on the seeded big pact: 2,000 rows in 1.1 s with only the side checks fixed.
  - **The side checks.** 138 `pactlab_app` policies took the row's pact into a side function: `app_is_buyer_side(deal_id)` (101 policies), `app_is_seller_party`, `app_is_own_side`, `app_is_seller_contributor`, `app_is_seller_side`. Each is a SQL function whose body is an `EXISTS` over `deal_memberships`: the planner cannot inline it, so it runs, with a fresh executor, for every row.
  - **The argument-free membership checks.** `app_is_org_member()` and `app_is_buyer_analyst()` (an organization's audit trail, comparables, members and invitations) queried a membership table for every row.
- Marking the functions differently does not help: `STABLE` lets the planner evaluate a call once only when its arguments are constant, and the side checks take a column.
- T-141 met the same shape for investors and read the caller's investor pacts once per transaction into a setting (`app.investor_deal_ids`). That works for a set that never changes inside a transaction; own-side membership can (a new pact's deal lead is inserted, then the pact's first rows, in one transaction).

## Decision
1. **The pact list is read once per statement.** Policies read `ANY ((SELECT app_current_deal_ids())::uuid[])`: an initplan, evaluated once and still usable as an index condition. The same for `app_current_investor_deal_ids()`.
2. **One function per side returns the caller's pacts on that side:** `app_buyer_side_deals()`, `app_own_side_deals()`, `app_seller_party_deals()`, `app_seller_contributor_deals()`, `app_seller_side_deals()`, each `SETOF uuid`. Policies test `deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))`, and so on for each side: a hashed subplan, the set read once per statement and each row one hash probe.
3. **The argument-free checks are read once:** `(SELECT app_is_org_member())`, `(SELECT app_is_buyer_analyst())`.
4. **210 policies re-expressed, nothing else in them changed.** The rewrites were generated from `pg_policies` (migration `20270216000000_rls_side_sets`): same tables, roles, commands and logic.
5. **Read per statement, not cached per transaction.** A per-transaction setting would have to be refreshed whenever a membership changes inside the transaction, and a missed refresh is a wrong answer under RLS. A per-statement read costs one indexed lookup on `deal_memberships` per side in the statement and is always current. The investor setting (T-141) stays as it is.
6. **Exactly the same answers.** Each set holds the pacts for which the old function returned true, read the same way: the caller's own active memberships in the current organization, and a pact counts as seller-led only when the caller can see it (`app_current_deal_ids()`, as the deals policy decides for the old functions). Read at the statement's snapshot, as the old `STABLE` functions were. `packages/db/src/rls-side-sets.test.ts` compares old and new for every side, person, pact and visibility; every existing RLS allow and deny test is unchanged.
7. **SECURITY DEFINER, owned by `pactlab_auth`,** like `app_is_own_side`: `pactlab_auth`'s policies on `deal_memberships` and `deals` read every row, so the functions never recurse into the memberships policy, and they only ever answer about the caller. `pactlab_auth` gains `SELECT (initiated_by)` on `deals`.
8. **`ROWS 1`.** The planner's guess at a set's size prices the hashed probe and changes no answer. A larger guess tipped lookups by primary key onto a tenant index whenever both estimated one row; at `ROWS 1` the sets still plan as hashed subplans (checked at volume).
9. **The old functions stay, unchanged,** for anything else that calls them. A test fails if a policy calls a side function, parses the pact list or asks a membership check per row again; a new policy uses these forms.
10. **The index audit reads these forms as tenant.** A condition that probes a hashed subplan over an `app_*` function scan, or reads a table-free initplan, is the tenant's predicate, as a call to `app_current_deal_ids()` was (`plan-analysis.ts`).

## Measured
On the seeded big pact (1,000,000 evidence items), as the big firm's deal lead (2,000 pacts), `EXPLAIN ANALYZE` of a count over the pact's evidence:

| Policies | 2,000 rows | 200,000 rows |
|---|---:|---:|
| Before (both per row) | 404 ms over 3 parallel workers (about 1.2 s of work) | not run (minutes) |
| Side checks once, pact list per row | 1,100 ms | not run |
| This ADR | 26 ms | 221 ms |

`pnpm perf` at full scale: 36 of the 60 known breaches cleared (the routes that timed out at 15 s now answer: audit events, connections, criticals, documents, notifications, members). Seven statements newly measured because their routes no longer time out (reading a pact's whole evidence or documents into the application) were recorded in the Layer 2 baseline for T-204c.

## Consequences
- A side check costs a hash probe per row instead of a membership query per row; the statement pays one lookup per side up front.
- The planner no longer sees the pact list's contents when it estimates (an initplan's value is unknown at planning time); it assumes a short list. A statement that reads many of a deal lead's pacts at once may be estimated low. Watched by the nightly benchmark.
- Policies are longer to read in `pg_policies`.
- Expand only. Rollback: alter each policy back (the mapping is one to one, written in the migration's header), drop the five functions and revoke the column grant.
- Not changed here: `app_current_bid_id(deal_id)`, `app_current_investor_id(deal_id)`, `app_is_ic_member`, `app_is_financing_*`, `app_is_buyer_deal_lead` and `app_is_clean_team_member`, which guard small per-pact tables (bids, seats, committee rows, financing plans) and are not in the benchmark's slow paths.
