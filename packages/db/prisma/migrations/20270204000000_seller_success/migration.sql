-- T-196 (ADR 0073): seller success. Expand only: one function and four new append-only tables,
-- seller-confidential: readable and writable only by the seller's side of a pact the seller holds
-- (a seller-led pact's own side). The buyer side (bidders) never reaches them.
-- Rollback: DROP TABLE seller_pack_drafts, seller_positions, seller_postures, seller_guidance_runs;
-- DROP FUNCTION app_is_seller_side(uuid); (nothing else reads them).

-- The seller's side of a pact: its own side, on a pact the seller holds.
CREATE FUNCTION app_is_seller_side(target_deal uuid) RETURNS boolean
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$
    SELECT app_is_own_side(target_deal) AND EXISTS (
      SELECT 1 FROM deals d WHERE d.organization_id = app_current_organization_id() AND d.id = target_deal AND d.initiated_by = 'SELLER')
  $$;
REVOKE ALL ON FUNCTION app_is_seller_side(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_is_seller_side(uuid) TO pactlab_app;

-- One row per explicit run of the price guidance: the valuation runs it derives from and what it said.
CREATE TABLE "seller_guidance_runs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "engine_version" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "derived_from" JSONB NOT NULL,
    "guidance" JSONB,
    "run_by" UUID NOT NULL,
    "run_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_guidance_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "seller_guidance_runs_outcome_check" CHECK ("outcome" IN ('READY', 'NO_VALUATION_RUN', 'NO_RUN_IN_CURRENCY')),
    CONSTRAINT "seller_guidance_runs_guidance_check" CHECK (("outcome" = 'READY') = ("guidance" IS NOT NULL) AND jsonb_typeof("derived_from") = 'array')
);
CREATE UNIQUE INDEX "seller_guidance_runs_org_deal_id_key" ON "seller_guidance_runs"("organization_id", "deal_id", "id");
CREATE INDEX "seller_guidance_runs_deal_idx" ON "seller_guidance_runs"("organization_id", "deal_id", "run_at");
ALTER TABLE "seller_guidance_runs" ADD CONSTRAINT "seller_guidance_runs_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The seller's posture per pact. The latest row counts.
CREATE TABLE "seller_postures" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "posture" TEXT NOT NULL,
    "set_by" UUID NOT NULL,
    "set_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_postures_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "seller_postures_posture_check" CHECK ("posture" IN ('MAXIMIZE_PRICE', 'BALANCED', 'SELL_FAST'))
);
CREATE INDEX "seller_postures_deal_idx" ON "seller_postures"("organization_id", "deal_id", "set_at");
ALTER TABLE "seller_postures" ADD CONSTRAINT "seller_postures_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The seller-facing position: versions of the terms the seller puts forward, each stamped with the
-- posture and move it came from and the bridge its price went through.
CREATE TABLE "seller_positions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "posture" TEXT NOT NULL,
    "move_key" TEXT NOT NULL,
    "guidance_run_id" UUID NOT NULL,
    "terms" JSONB NOT NULL,
    "bridge" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_positions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "seller_positions_posture_check" CHECK ("posture" IN ('MAXIMIZE_PRICE', 'BALANCED', 'SELL_FAST')),
    CONSTRAINT "seller_positions_move_check" CHECK ("move_key" IN ('WIDEN_POOL', 'SHORT_EXCLUSIVITY', 'CLEAN_TERMS')),
    CONSTRAINT "seller_positions_shape_check" CHECK ("version" >= 1 AND jsonb_typeof("terms") = 'array' AND jsonb_array_length("terms") >= 1 AND jsonb_typeof("bridge") = 'array')
);
CREATE UNIQUE INDEX "seller_positions_version_key" ON "seller_positions"("organization_id", "deal_id", "version");
ALTER TABLE "seller_positions" ADD CONSTRAINT "seller_positions_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "seller_positions" ADD CONSTRAINT "seller_positions_guidance_fkey" FOREIGN KEY ("organization_id", "deal_id", "guidance_run_id") REFERENCES "seller_guidance_runs"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The justification pack: versions of the value story, each line cited or labelled a claim.
CREATE TABLE "seller_pack_drafts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "guidance_run_id" UUID NOT NULL,
    "items" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_pack_drafts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "seller_pack_drafts_shape_check" CHECK ("version" >= 1 AND jsonb_typeof("items") = 'array')
);
CREATE UNIQUE INDEX "seller_pack_drafts_version_key" ON "seller_pack_drafts"("organization_id", "deal_id", "version");
ALTER TABLE "seller_pack_drafts" ADD CONSTRAINT "seller_pack_drafts_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "seller_pack_drafts" ADD CONSTRAINT "seller_pack_drafts_guidance_fkey" FOREIGN KEY ("organization_id", "deal_id", "guidance_run_id") REFERENCES "seller_guidance_runs"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT ON seller_guidance_runs, seller_postures, seller_positions, seller_pack_drafts TO pactlab_app;
ALTER TABLE seller_guidance_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_guidance_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE seller_postures ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_postures FORCE ROW LEVEL SECURITY;
ALTER TABLE seller_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_positions FORCE ROW LEVEL SECURITY;
ALTER TABLE seller_pack_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_pack_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY seller_guidance_runs_seller_side ON seller_guidance_runs FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_side(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_side(deal_id) AND run_by = app_current_user_id());
CREATE POLICY seller_postures_seller_side ON seller_postures FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_side(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_side(deal_id) AND set_by = app_current_user_id());
CREATE POLICY seller_positions_seller_side ON seller_positions FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_side(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_side(deal_id) AND created_by = app_current_user_id());
CREATE POLICY seller_pack_drafts_seller_side ON seller_pack_drafts FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_side(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_side(deal_id) AND created_by = app_current_user_id());
