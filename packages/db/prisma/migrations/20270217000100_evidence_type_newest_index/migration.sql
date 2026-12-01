-- T-201 (T-204 index audit): a pact's evidence of one type, newest first. The multifamily cross-checks read the
-- seller's imported T-12 and occupancy history this way (verified-sources.service.ts); the existing
-- evidence_items (organization_id, deal_id, evidence_type) index left the newest-first order to a sort of every
-- matching row before the limit.
--
-- Expand only: one new index, no change to data or to any reader; safe to repeat.
-- evidence_items is written constantly and may be large on live. Check its size first
-- (docs/runbooks/query-performance.md, "Adding an index on live"): above about a million rows, build this index
-- CONCURRENTLY from an ops task before deploying, and this migration becomes a no-op.
-- Rollback: DROP INDEX IF EXISTS "evidence_items_deal_type_created_idx";
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS "evidence_items_deal_type_created_idx" ON "evidence_items"("organization_id", "deal_id", "evidence_type", "created_at" DESC);
COMMIT;
