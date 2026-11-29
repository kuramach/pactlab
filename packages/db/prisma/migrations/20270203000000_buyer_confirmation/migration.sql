-- T-197 (ADR 0072): buyer protection at close. Expand only: two new append-only tables, buyer-confidential.
-- Rollback: DROP TABLE closing_waivers; DROP TABLE confirmation_runs; (nothing else reads them).

-- One row per explicit run of the evidence confirmation pass: every material figure judged, the
-- document-level integrity signals, the pack inputs as received, and the evidence it ran over.
CREATE TABLE "confirmation_runs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "engine_version" TEXT NOT NULL,
    "figures" JSONB NOT NULL,
    "integrity" JSONB NOT NULL,
    "inputs" JSONB NOT NULL,
    "evidence_mark" TEXT NOT NULL,
    "run_by" UUID NOT NULL,
    "run_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "confirmation_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "confirmation_runs_figures_check" CHECK (jsonb_typeof("figures") = 'array'),
    CONSTRAINT "confirmation_runs_integrity_check" CHECK (jsonb_typeof("integrity") = 'array')
);
CREATE INDEX "confirmation_runs_deal_idx" ON "confirmation_runs"("organization_id", "deal_id", "run_at");
ALTER TABLE "confirmation_runs" ADD CONSTRAINT "confirmation_runs_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT ON confirmation_runs TO pactlab_app;
ALTER TABLE confirmation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE confirmation_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY confirmation_runs_buyer_side ON confirmation_runs FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_buyer_side(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_buyer_side(deal_id) AND run_by = app_current_user_id());

-- A buyer-side waiver of a closing checklist item: the buyer's informed choice, recorded with who, when and why.
-- Withdrawing is a new row; the latest row per item counts.
CREATE TABLE "closing_waivers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "item_key" TEXT NOT NULL,
    "item_title" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "actor" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "closing_waivers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "closing_waivers_action_check" CHECK ("action" IN ('WAIVED', 'WITHDRAWN')),
    CONSTRAINT "closing_waivers_key_check" CHECK (length("item_key") BETWEEN 3 AND 300 AND length("item_title") BETWEEN 1 AND 300),
    -- A waiver always says why; a withdrawal needs no reason.
    CONSTRAINT "closing_waivers_reason_check" CHECK (("action" = 'WAIVED') = ("reason" IS NOT NULL) AND ("reason" IS NULL OR length(btrim("reason")) BETWEEN 10 AND 1000))
);
CREATE INDEX "closing_waivers_deal_idx" ON "closing_waivers"("organization_id", "deal_id", "item_key", "created_at");
ALTER TABLE "closing_waivers" ADD CONSTRAINT "closing_waivers_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT ON closing_waivers TO pactlab_app;
ALTER TABLE closing_waivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE closing_waivers FORCE ROW LEVEL SECURITY;
CREATE POLICY closing_waivers_buyer_side ON closing_waivers FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_buyer_side(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_buyer_side(deal_id) AND actor = app_current_user_id());
