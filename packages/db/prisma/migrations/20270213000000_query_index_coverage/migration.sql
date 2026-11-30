-- T-204: indexes the index audit found missing (pnpm db:index-audit; docs/runbooks/query-performance.md).
--
-- Each statement below was planned with sequential scans disabled, as pactlab_app with a tenant set, and
-- still read its table whole, or narrowed only to the tenant and then filtered every row:
--   audit_events          a pact's trail, newest first (GET /v1/audit-events?dealId=): only the
--                         organization-wide chain index matched, so a big firm's whole trail was walked.
--   ic_conditions         a pact's open investment-committee conditions (financing state, IC page).
--   ic_decisions          a pact's committee decisions.
--   signature_envelopes   a pact's open envelopes, read on every signing-state view.
--   listing_media         a pact's listing pictures.
--   comparables           the library page: ACTIVE, newest recorded first, keyset by (recorded_at, id).
--   outbox_events         the metrics view's approval events for one pact.
--   sync_runs             each repository's latest run (a lateral join per connection on a pact's repository
--                         set): the existing index leads with the tenant, which the lateral cannot supply.
--
-- And the audit chain's head (audit_events_chain(), the BEFORE INSERT trigger on every audited write): it looked
-- the previous event up with `deal_id IS NOT DISTINCT FROM`, which no index serves, so every audited write read the
-- trail of every pact the writer is on (the benchmark's big firm: 2.5 million rows, under RLS; statement timeouts).
-- It now asks for `deal_id IS NULL` or `deal_id = NEW.deal_id`, the same scope and so the same row, which the new
-- audit_events_deal_chain_idx reads backwards in one probe. Same lock, same hash, same chain.
--
-- Expand only: new indexes and one function body, no change to data or to any reader; every statement is safe to repeat.
-- Built in the deploy migration, which blocks writes to each table while its index builds. Check the
-- tables' sizes on live first (docs/runbooks/query-performance.md, "Adding an index on live"): above about
-- a million rows, build that index CONCURRENTLY from an ops task before deploying, and this becomes a no-op.
-- Rollback: DROP INDEX IF EXISTS each index below; restore audit_events_chain() from 20261003000100_tenant_rls.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS "audit_events_deal_chain_idx" ON "audit_events"("organization_id", "deal_id", "chain_seq");
CREATE INDEX IF NOT EXISTS "ic_conditions_deal_idx" ON "ic_conditions"("organization_id", "deal_id", "status");
CREATE INDEX IF NOT EXISTS "ic_decisions_deal_idx" ON "ic_decisions"("organization_id", "deal_id");
CREATE INDEX IF NOT EXISTS "signature_envelopes_deal_idx" ON "signature_envelopes"("organization_id", "deal_id", "status");
CREATE INDEX IF NOT EXISTS "listing_media_deal_idx" ON "listing_media"("organization_id", "deal_id");
CREATE INDEX IF NOT EXISTS "comparables_status_recorded_idx" ON "comparables"("organization_id", "status", "recorded_at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "outbox_events_deal_aggregate_idx" ON "outbox_events"("organization_id", "deal_id", "aggregate_type", "created_at");
CREATE INDEX IF NOT EXISTS "sync_runs_connection_latest_idx" ON "sync_runs"("connection_id", "created_at" DESC, "id" DESC);
CREATE OR REPLACE FUNCTION audit_events_chain() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  previous RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || ':' || coalesce(NEW.deal_id::text, '-'), 0));
  -- The chain's own scope, spelled out (T-204): under RLS the planner can then read the head from
  -- audit_events_deal_chain_idx backwards, one probe, instead of every event of the writer's pacts.
  IF NEW.deal_id IS NULL THEN
    SELECT a.chain_seq, a.hash INTO previous
      FROM audit_events a
     WHERE a.organization_id = NEW.organization_id
       AND a.deal_id IS NULL
     ORDER BY a.chain_seq DESC
     LIMIT 1;
  ELSE
    SELECT a.chain_seq, a.hash INTO previous
      FROM audit_events a
     WHERE a.organization_id = NEW.organization_id
       AND a.deal_id = NEW.deal_id
     ORDER BY a.chain_seq DESC
     LIMIT 1;
  END IF;
  NEW.chain_seq := coalesce(previous.chain_seq, 0) + 1;
  NEW.prev_hash := previous.hash;
  NEW.occurred_at := date_trunc('milliseconds', clock_timestamp());
  NEW.hash := encode(sha256(convert_to(concat_ws('|',
    coalesce(NEW.prev_hash, ''),
    NEW.chain_seq::text,
    NEW.id::text,
    NEW.organization_id::text,
    coalesce(NEW.deal_id::text, ''),
    coalesce(NEW.actor_user_id::text, ''),
    NEW.action,
    NEW.target_type,
    coalesce(NEW.target_id, ''),
    NEW.outcome,
    coalesce(NEW.request_id, ''),
    to_char(NEW.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ), 'UTF8')), 'hex');
  RETURN NEW;
END
$$;
COMMIT;
