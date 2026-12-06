-- T-218 (ADR 0083): pack lens selection. A lens is a named, versioned group of rules and evidence demands that
-- belongs to one company type (`packages/domain/src/packs/lenses.ts`). The organization sets which lenses are on by
-- default for its pacts of each company type; a pact records its own choice, at creation or as an override with a
-- reason; every valuation run stamps the selection it ran under. Configuration only: a model never sets any of it.
-- Buyer-confidential, as personas and Criticals: org defaults to the organization's own buy-side people, a pact's
-- choices to the pact's own side.
-- Expand only. Rollback: ALTER TABLE valuation_runs DROP COLUMN lens_selection; DROP TABLE deal_lens_choices;
-- DROP TABLE organization_lens_defaults.

-- Append-only: a change is a new row and the latest per (organization, company type, lens) counts.
CREATE TABLE "organization_lens_defaults" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_type" TEXT NOT NULL,
    "lens_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "set_by" UUID NOT NULL,
    "set_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_lens_defaults_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "organization_lens_defaults_lens_check" CHECK ("lens_id" ~ '^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$')
);
CREATE INDEX "organization_lens_defaults_org_idx" ON "organization_lens_defaults"("organization_id", "company_type", "lens_id", "set_at");
ALTER TABLE "organization_lens_defaults" ADD CONSTRAINT "organization_lens_defaults_organization_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT ON organization_lens_defaults TO pactlab_app;
ALTER TABLE organization_lens_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_lens_defaults FORCE ROW LEVEL SECURITY;
-- Members on the buy side read them (pact creation pre-selects them); only owners and admins write them (the
-- service checks the role; the policy keeps guests and other organizations out and the author honest).
CREATE POLICY organization_lens_defaults_select ON organization_lens_defaults FOR SELECT TO pactlab_app
  USING (organization_id = app_current_organization_id() AND (SELECT app_is_org_member()) AND (SELECT app_is_buyer_analyst()));
CREATE POLICY organization_lens_defaults_insert ON organization_lens_defaults FOR INSERT TO pactlab_app
  WITH CHECK (organization_id = app_current_organization_id() AND set_by = app_current_user_id() AND (SELECT app_is_org_member()) AND (SELECT app_is_buyer_analyst()));

-- A pact's own choice for one lens, append-only: the starting selection made at creation (origin CREATION) and every
-- later override (origin OVERRIDE, always with a reason). The latest per lens counts; who and when are the row.
CREATE TABLE "deal_lens_choices" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "lens_id" TEXT NOT NULL,
    "lens_version" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "origin" TEXT NOT NULL,
    "reason" TEXT,
    "set_by" UUID NOT NULL,
    "set_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deal_lens_choices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "deal_lens_choices_lens_check" CHECK ("lens_id" ~ '^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$'),
    CONSTRAINT "deal_lens_choices_origin_check" CHECK ("origin" IN ('CREATION', 'OVERRIDE')),
    CONSTRAINT "deal_lens_choices_version_check" CHECK ("lens_version" >= 1),
    -- An override always says why.
    CONSTRAINT "deal_lens_choices_reason_check" CHECK ("origin" <> 'OVERRIDE' OR ("reason" IS NOT NULL AND length(btrim("reason")) BETWEEN 3 AND 1000))
);
CREATE INDEX "deal_lens_choices_deal_idx" ON "deal_lens_choices"("organization_id", "deal_id", "lens_id", "set_at");
ALTER TABLE "deal_lens_choices" ADD CONSTRAINT "deal_lens_choices_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT ON deal_lens_choices TO pactlab_app;
ALTER TABLE deal_lens_choices ENABLE ROW LEVEL SECURITY;
ALTER TABLE deal_lens_choices FORCE ROW LEVEL SECURITY;
-- The pact's own side only (ADR 0080's once-per-statement form): a counterparty never sees a lens choice.
CREATE POLICY deal_lens_choices_own_side ON deal_lens_choices FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND set_by = app_current_user_id());

-- The selection a valuation run ran under ({ lenses: [{ id, version, enabled, source }] }); null on runs made before.
ALTER TABLE "valuation_runs" ADD COLUMN "lens_selection" JSONB;
