-- T-204c: the organization's audit trail, newest first (GET /v1/audit-events with no ?dealId=).
--
-- The list orders by chain_seq across every chain the reader may see (organization-level events and each pact's
-- chain). With no index leading (organization_id, chain_seq), the planner gathered every visible event and sorted
-- them for the first page: for the benchmark's big firm's deal lead (2,000 pacts) about 2.5 million rows, 4 s a
-- page. This index lets the page read the trail backwards and stop at the page size (under 1 ms). With ?dealId=,
-- audit_events_deal_chain_idx (20270213000000) already serves it.
--
-- Known limit: a reader who sees only a few, quiet chains in an organization with a busy trail still walks the
-- index past the events they cannot see; the benchmark's people do not, and the deal-scoped trail never does.
--
-- Expand only: one new index, no change to data or to any reader; safe to repeat. Built in the deploy migration,
-- which blocks writes to audit_events while it builds. audit_events is written by every audited request: check its
-- size on live first (docs/runbooks/query-performance.md, "Adding an index on live"). Above about a million rows,
-- build it CONCURRENTLY from an ops task before deploying (same name), and this becomes a no-op.
-- Rollback: DROP INDEX IF EXISTS "audit_events_organization_chain_idx".
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS "audit_events_organization_chain_idx" ON "audit_events"("organization_id", "chain_seq");
COMMIT;
