-- T-084 (ADR 0024): candidate evidence an external agent submits through Pactlab's MCP server (`submit_evidence`).
-- - connections: an `external-agent` connection holds one person's submissions from one MCP client on one pact. It is a
--   LIVE source that holds no credential (the person's own MCP grant authorizes each submission), as file uploads and
--   rentcast hold none. Widens the existing check; the trust level (2) and the client are in `config`.
-- Expand-only: a wider check; old code never writes the provider. Rollback: delete any external-agent connections'
-- evidence first, then restore the previous check (20270107000000_market_rents).

ALTER TABLE connections DROP CONSTRAINT connections_credential_matches_mode;
ALTER TABLE connections ADD CONSTRAINT connections_credential_matches_mode
  CHECK (
    (provider IN ('billing_upload', 'pack_upload', 'rentcast', 'external-agent') AND credential_ref IS NULL AND (provider = 'rentcast' OR mode = 'LIVE'))
    OR (provider NOT IN ('billing_upload', 'pack_upload', 'rentcast', 'external-agent') AND (mode = 'LIVE') = (credential_ref IS NOT NULL))
  );
