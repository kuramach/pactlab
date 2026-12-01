-- T-204b: two lists read in creation order (pnpm db:index-audit; docs/runbooks/query-performance.md).
--
--   documents                 the document library pages a pact's documents by upload time (oldest or newest
--                             first, keyset by created_at and id), and the confirmation pass reads its available
--                             documents in the same order. Every index led with the tenant and then another column,
--                             so each page sorted the pact's whole library (50,000 documents on the benchmark's big
--                             pact) to return the first rows.
--   organization_memberships  the members console pages an organization's members oldest first, searched by name
--                             or email: it sorted every member to return a page.
-- Both indexes are read in order, forwards or backwards. The status, data-class and visibility filters stay
-- filters (RLS lets no enum comparison reach an index), applied as the rows stream.
--
-- Size: documents grow by uploads (tens of thousands on the largest pact) and memberships by people (hundreds),
-- well under the million rows where a build in the deploy transaction would hold writes too long. Re-runnable.
-- Rollback: DROP INDEX IF EXISTS documents_deal_created_idx, organization_memberships_created_idx.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS "documents_deal_created_idx" ON "documents"("organization_id", "deal_id", "created_at", "id");
CREATE INDEX IF NOT EXISTS "organization_memberships_created_idx" ON "organization_memberships"("organization_id", "created_at", "id");
COMMIT;
