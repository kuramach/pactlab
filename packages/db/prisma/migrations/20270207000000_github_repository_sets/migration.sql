-- T-056 (ADR 0076): one GitHub connection over many repositories.
--
-- An account connection (provider `github_org`) holds the seller's selection;
-- each approved repository is a child `github` connection pointing at it, so
-- every repository keeps its own idempotent sync runs, status and lineage.
-- Sync runs also keep the source issues they reported (truncation, unreadable
-- pull requests) so Sources can show them per repository.
--
-- Expand only. Rollback: DROP INDEX connections_parent_repository_key,
-- connections_organization_id_deal_id_parent_connection_id_idx; ALTER TABLE
-- connections DROP CONSTRAINT connections_parent_not_self,
-- connections_organization_id_deal_id_parent_connection_id_fkey, DROP COLUMN
-- parent_connection_id; ALTER TABLE sync_runs DROP CONSTRAINT
-- sync_runs_issues_is_array, DROP COLUMN issues. Earlier code ignores both
-- columns; child connections then read as ordinary repository connections.

ALTER TABLE "connections" ADD COLUMN "parent_connection_id" UUID;

-- Same pact by construction: the composite key carries organization and deal.
ALTER TABLE "connections" ADD CONSTRAINT "connections_organization_id_deal_id_parent_connection_id_fkey"
  FOREIGN KEY ("organization_id", "deal_id", "parent_connection_id") REFERENCES "connections"("organization_id", "deal_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "connections" ADD CONSTRAINT "connections_parent_not_self"
  CHECK ("parent_connection_id" IS NULL OR "parent_connection_id" <> "id");

CREATE INDEX "connections_organization_id_deal_id_parent_connection_id_idx"
  ON "connections"("organization_id", "deal_id", "parent_connection_id");

-- One child per repository of an account connection; a removed repository
-- selected again is the same child, reactivated.
CREATE UNIQUE INDEX "connections_parent_repository_key"
  ON "connections"("parent_connection_id", lower("config"->>'repository'))
  WHERE "parent_connection_id" IS NOT NULL;

-- Source issues a run reported: codes and adapter-written sentences, at most
-- a few dozen, never provider payloads.
ALTER TABLE "sync_runs" ADD COLUMN "issues" JSONB;
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_issues_is_array"
  CHECK ("issues" IS NULL OR jsonb_typeof("issues") = 'array');
