-- T-204c: the organization's audit trail, newest first (GET /v1/audit-events with no pact named).
--
-- The trail is ordered by chain_seq. With only (organization_id, deal_id, chain_seq) to read from, the planner
-- gathered every event of every pact the reader may see (two million on the benchmark's big pact) and sorted
-- them to return a page. Reading (organization_id, chain_seq) backwards returns the page in index order, the
-- RLS filter checked on each row as it is read. Same rows, same order.
--
-- Expand only: one new index, no change to data or to any reader; safe to repeat.
-- Built in the deploy migration, which blocks writes to audit_events while it builds. Check the table's size on
-- live first (docs/runbooks/query-performance.md, "Adding an index on live"): above about a million rows, build it
-- CONCURRENTLY from an ops task before deploying, and this becomes a no-op.
-- Rollback: DROP INDEX IF EXISTS "audit_events_org_chain_idx".
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS "audit_events_org_chain_idx" ON "audit_events"("organization_id", "chain_seq");
COMMIT;
