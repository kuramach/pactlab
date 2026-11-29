-- T-200 slice 1 (ADR 0078): verified source extraction, the ledger.
-- - connections: a verified source is one the seller's party granted (origin VERIFIED_SOURCE), with the provider
--   account it reads, how it was connected (Rinse or the pact) and when it was revoked. Revoking keeps the data.
-- - evidence_items: trust level 1–4 written at ingest, and the provider response a pulled record came from.
--   SELLER_RESTRICTED rows are readable by the seller's party only; the buyer side reads them through the
--   verification functions below, which return only what forensics and staged disclosure need.
-- - provider_pulls: one row per provider response (endpoint, time, request id, SHA-256 of the exact body).
-- - forensic_results: deterministic check results over a pull, buyer-confidential.
-- - pact_ndas, disclosure_releases: the seller's NDA record and name releases; stages are derived from them
--   and the countersigned letter of intent.
-- Expand only. Rollback: DROP FUNCTION app_verified_records(uuid, uuid); DROP TABLE disclosure_releases, pact_ndas,
-- forensic_results, provider_pulls; DROP POLICY evidence_items_seller_restricted, evidence_items_restricted_to_seller
-- ON evidence_items; ALTER TABLE evidence_items DROP COLUMN trust_level, DROP COLUMN provider_pull_id;
-- ALTER TABLE connections DROP COLUMN origin, external_account_ref, connected_via, rinse_binding_id, revoked_at,
-- revoked_by; restore connections_credential_matches_mode from 20270209000000_external_agent_evidence. Delete
-- SELLER_RESTRICTED and verified-checks evidence first (none exists before a verified source is connected).

ALTER TABLE "connections"
  ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN "external_account_ref" TEXT,
  ADD COLUMN "connected_via" TEXT,
  ADD COLUMN "rinse_binding_id" UUID,
  ADD COLUMN "revoked_at" TIMESTAMPTZ(3),
  ADD COLUMN "revoked_by" UUID;
ALTER TABLE "connections" ADD CONSTRAINT "connections_origin_check" CHECK ("origin" IN ('STANDARD', 'VERIFIED_SOURCE'));
ALTER TABLE "connections" ADD CONSTRAINT "connections_connected_via_check" CHECK ("connected_via" IS NULL OR "connected_via" IN ('RINSE', 'PACT'));
-- A verified source names its provider account and how it was connected; its evidence is seller-restricted.
ALTER TABLE "connections" ADD CONSTRAINT "connections_verified_source_check" CHECK (
  "origin" = 'STANDARD'
  OR ("external_account_ref" IS NOT NULL AND "connected_via" IS NOT NULL AND "evidence_visibility" = 'SELLER_RESTRICTED')
);
-- Revocation is recorded with who and when, and a revoked connection never pulls again.
ALTER TABLE "connections" ADD CONSTRAINT "connections_revoked_check" CHECK (
  ("revoked_at" IS NULL AND "revoked_by" IS NULL) OR ("revoked_at" IS NOT NULL AND "revoked_by" IS NOT NULL AND "status" = 'DISABLED')
);

CREATE TABLE "provider_pulls" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "sync_run_id" UUID NOT NULL,
    "pull_key" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "account_ref" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "pulled_at" TIMESTAMPTZ(3) NOT NULL,
    "request_id" TEXT,
    "http_status" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "response_sha256" CHAR(64) NOT NULL,
    "object_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provider_pulls_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "provider_pulls_sha_check" CHECK ("response_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "provider_pulls_size_check" CHECK ("bytes" >= 0 AND "http_status" BETWEEN 100 AND 599)
);
CREATE UNIQUE INDEX "provider_pulls_run_key" ON "provider_pulls"("organization_id", "deal_id", "sync_run_id", "pull_key");
CREATE UNIQUE INDEX "provider_pulls_scope_key" ON "provider_pulls"("organization_id", "deal_id", "id");
CREATE INDEX "provider_pulls_connection_idx" ON "provider_pulls"("organization_id", "deal_id", "connection_id", "pulled_at");
ALTER TABLE "provider_pulls" ADD CONSTRAINT "provider_pulls_connection_fkey" FOREIGN KEY ("organization_id", "deal_id", "connection_id") REFERENCES "connections"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "provider_pulls" ADD CONSTRAINT "provider_pulls_run_fkey" FOREIGN KEY ("organization_id", "deal_id", "sync_run_id") REFERENCES "sync_runs"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evidence_items" ADD COLUMN "trust_level" SMALLINT, ADD COLUMN "provider_pull_id" UUID;
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_trust_level_check" CHECK ("trust_level" IS NULL OR "trust_level" BETWEEN 1 AND 4);
-- Level 4 always names the provider response it came from.
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_pull_check" CHECK (("trust_level" = 4) = ("provider_pull_id" IS NOT NULL));
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_provider_pull_fkey" FOREIGN KEY ("organization_id", "deal_id", "provider_pull_id") REFERENCES "provider_pulls"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT ON provider_pulls TO pactlab_app;
ALTER TABLE provider_pulls ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_pulls FORCE ROW LEVEL SECURITY;
-- Where data came from is not sensitive: everyone on the pact reads the provenance; only the seller's party records it.
CREATE POLICY provider_pulls_tenant ON provider_pulls FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id));
CREATE POLICY provider_pulls_no_investors ON provider_pulls AS RESTRICTIVE FOR ALL TO pactlab_app USING (NOT (deal_id = ANY (app_current_investor_deal_ids())));

-- Seller-restricted evidence: the seller's party reads and writes it; the buyer side, bidders and investors never do.
CREATE POLICY evidence_items_seller_restricted ON evidence_items FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND visibility = 'SELLER_RESTRICTED' AND app_is_seller_party(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND visibility = 'SELLER_RESTRICTED' AND app_is_seller_party(deal_id));
CREATE POLICY evidence_items_restricted_to_seller ON evidence_items AS RESTRICTIVE FOR ALL TO pactlab_app
  USING (visibility <> 'SELLER_RESTRICTED' OR app_is_seller_party(deal_id))
  WITH CHECK (visibility <> 'SELLER_RESTRICTED' OR app_is_seller_party(deal_id));

CREATE TABLE "forensic_results" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "check_name" TEXT NOT NULL,
    "result_key" TEXT NOT NULL,
    "engine_version" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "direction" SMALLINT NOT NULL,
    "period" TEXT,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "figures" JSONB NOT NULL,
    "thresholds" JSONB NOT NULL,
    "evidence_ids" UUID[] NOT NULL,
    "finding_id" UUID,
    "run_by" UUID NOT NULL,
    "run_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "forensic_results_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "forensic_results_outcome_check" CHECK ("outcome" IN ('PASS', 'FLAG', 'NOT_AVAILABLE')),
    CONSTRAINT "forensic_results_direction_check" CHECK ("direction" IN (-1, 0, 1)),
    CONSTRAINT "forensic_results_check_check" CHECK ("check_name" IN ('COMPANY_AGE', 'POSTING_LAG', 'EDIT_ACTIVITY', 'IDENTITY', 'BENFORD', 'ROUND_AMOUNTS', 'SMOOTH_SERIES', 'DUPLICATE_DOCUMENT_NUMBERS', 'TRIANGULATION'))
);
CREATE INDEX "forensic_results_deal_idx" ON "forensic_results"("organization_id", "deal_id", "connection_id", "run_at");
ALTER TABLE "forensic_results" ADD CONSTRAINT "forensic_results_connection_fkey" FOREIGN KEY ("organization_id", "deal_id", "connection_id") REFERENCES "connections"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT ON forensic_results TO pactlab_app;
ALTER TABLE forensic_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE forensic_results FORCE ROW LEVEL SECURITY;
CREATE POLICY forensic_results_buyer_side ON forensic_results FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_buyer_side(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_buyer_side(deal_id) AND run_by = app_current_user_id());

-- A buyer-led pact's NDA, recorded by the seller's party (a seller-led bid keeps its own nda_accepted_at).
CREATE TABLE "pact_ndas" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "signed_on" DATE NOT NULL,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pact_ndas_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pact_ndas_deal_idx" ON "pact_ndas"("organization_id", "deal_id", "recorded_at");
ALTER TABLE "pact_ndas" ADD CONSTRAINT "pact_ndas_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT ON pact_ndas TO pactlab_app;
ALTER TABLE pact_ndas ENABLE ROW LEVEL SECURITY;
ALTER TABLE pact_ndas FORCE ROW LEVEL SECURITY;
CREATE POLICY pact_ndas_tenant ON pact_ndas FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id) AND recorded_by = app_current_user_id());

-- The seller's releases of names and line detail: append-only; a withdrawal is a new row naming the release.
CREATE TABLE "disclosure_releases" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "audience" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "record_keys" TEXT[] NOT NULL,
    "withdraws_id" UUID,
    "released_by" UUID NOT NULL,
    "released_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disclosure_releases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "disclosure_releases_audience_check" CHECK ("audience" IN ('BUYER', 'CLEAN_TEAM')),
    CONSTRAINT "disclosure_releases_scope_check" CHECK ("scope" IN ('ALL', 'RECORDS') AND (("scope" = 'RECORDS') = (cardinality("record_keys") > 0)) AND cardinality("record_keys") <= 500)
);
CREATE INDEX "disclosure_releases_deal_idx" ON "disclosure_releases"("organization_id", "deal_id", "connection_id", "released_at");
ALTER TABLE "disclosure_releases" ADD CONSTRAINT "disclosure_releases_connection_fkey" FOREIGN KEY ("organization_id", "deal_id", "connection_id") REFERENCES "connections"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT ON disclosure_releases TO pactlab_app;
ALTER TABLE disclosure_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE disclosure_releases FORCE ROW LEVEL SECURITY;
CREATE POLICY disclosure_releases_tenant ON disclosure_releases FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id) AND released_by = app_current_user_id());
CREATE POLICY disclosure_releases_no_investors ON disclosure_releases AS RESTRICTIVE FOR ALL TO pactlab_app USING (NOT (deal_id = ANY (app_current_investor_deal_ids())));

-- The verification role (ADR 0078 §6): reads seller-restricted rows of one verified connection for forensics and
-- staged disclosure, for a member of the pact on either side, in the caller's own tenant scope. The runtime role
-- can execute it but never select the rows itself; the API shapes what leaves it by stage, and audits each read.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pactlab_verify') THEN
    CREATE ROLE pactlab_verify NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;
GRANT pactlab_verify TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO pactlab_verify;
GRANT SELECT ON evidence_items, connections, deal_memberships TO pactlab_verify;
CREATE POLICY evidence_items_verify ON evidence_items FOR SELECT TO pactlab_verify
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()));
CREATE POLICY connections_verify ON connections FOR SELECT TO pactlab_verify
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()));
CREATE POLICY deal_memberships_verify ON deal_memberships FOR SELECT TO pactlab_verify
  USING (organization_id = app_current_organization_id() AND user_id = app_current_user_id());
GRANT EXECUTE ON FUNCTION app_current_organization_id(), app_current_deal_ids(), app_current_user_id() TO pactlab_verify;

CREATE FUNCTION app_verified_records(p_deal uuid, p_connection uuid)
  RETURNS TABLE (id uuid, evidence_type text, source_record_id text, canonical jsonb, trust_level smallint, provider_pull_id uuid)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
  AS $$
  #variable_conflict use_column
  BEGIN
    IF NOT (p_deal = ANY (app_current_deal_ids())) THEN
      RETURN;
    END IF;
    -- An active member of the pact, on either side, and never an investor.
    IF NOT EXISTS (
      SELECT 1 FROM deal_memberships m
       WHERE m.organization_id = app_current_organization_id() AND m.deal_id = p_deal
         AND m.user_id = app_current_user_id() AND m.status = 'ACTIVE' AND m.role::text <> 'INVESTOR'
    ) THEN
      RETURN;
    END IF;
    RETURN QUERY
      SELECT e.id, e.evidence_type, e.source_record_id, e.canonical, e.trust_level, e.provider_pull_id
        FROM evidence_items e
        JOIN connections c ON c.organization_id = e.organization_id AND c.deal_id = e.deal_id AND c.id = e.connection_id
       WHERE e.organization_id = app_current_organization_id() AND e.deal_id = p_deal AND e.connection_id = p_connection
         AND c.origin = 'VERIFIED_SOURCE' AND e.visibility = 'SELLER_RESTRICTED'
       ORDER BY e.id;
  END $$;
ALTER FUNCTION app_verified_records(uuid, uuid) OWNER TO pactlab_verify;
REVOKE ALL ON FUNCTION app_verified_records(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_verified_records(uuid, uuid) TO pactlab_app;

-- Forensic results are cited as buyer-side evidence of a `verified-checks` connection: a LIVE source that holds
-- no credential (it reads nothing outside Pactlab), as uploads and agent submissions hold none. Widens the check.
ALTER TABLE connections DROP CONSTRAINT connections_credential_matches_mode;
ALTER TABLE connections ADD CONSTRAINT connections_credential_matches_mode
  CHECK (
    (provider IN ('billing_upload', 'pack_upload', 'rentcast', 'external-agent', 'verified-checks') AND credential_ref IS NULL AND (provider = 'rentcast' OR mode = 'LIVE'))
    OR (provider NOT IN ('billing_upload', 'pack_upload', 'rentcast', 'external-agent', 'verified-checks') AND (mode = 'LIVE') = (credential_ref IS NOT NULL))
  );
