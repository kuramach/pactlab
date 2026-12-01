-- T-200b (ADR 0078 §4): stored pseudonyms and seller-led stages per bid.
-- - pseudonym_maps: the letter each customer was given at first disclosure, per pact, verified connection and
--   counterparty (a bid on a seller-led sale, the pact's buyer otherwise), so letters never move between pulls.
--   Only opaque per-pact keys are stored, never a provider id or a name.
-- - disclosure_releases.bid_id: on a seller-led sale the seller releases names to one bid; null is the pact's buyer.
-- Expand only. Rollback: DROP TABLE pseudonym_maps; ALTER TABLE disclosure_releases DROP COLUMN bid_id.

CREATE TABLE "pseudonym_maps" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "bid_id" UUID,
    "counterparty" TEXT NOT NULL,
    "record_key" TEXT NOT NULL,
    "letter" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pseudonym_maps_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pseudonym_maps_key_check" CHECK ("record_key" ~ '^[0-9a-f]{24}$'),
    CONSTRAINT "pseudonym_maps_letter_check" CHECK ("letter" ~ '^[A-Z]{1,4}$'),
    -- The counterparty is the bid, or 'PACT' for the pact's buyer: one value to key the uniqueness on.
    CONSTRAINT "pseudonym_maps_counterparty_check" CHECK ("counterparty" = COALESCE("bid_id"::text, 'PACT'))
);
-- One letter per record and counterparty, and no letter given twice.
CREATE UNIQUE INDEX "pseudonym_maps_record_key" ON "pseudonym_maps"("organization_id", "deal_id", "connection_id", "counterparty", "record_key");
CREATE UNIQUE INDEX "pseudonym_maps_letter_key" ON "pseudonym_maps"("organization_id", "deal_id", "connection_id", "counterparty", "letter");
ALTER TABLE "pseudonym_maps" ADD CONSTRAINT "pseudonym_maps_connection_fkey" FOREIGN KEY ("organization_id", "deal_id", "connection_id") REFERENCES "connections"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pseudonym_maps" ADD CONSTRAINT "pseudonym_maps_bid_fkey" FOREIGN KEY ("organization_id", "deal_id", "bid_id") REFERENCES "bids"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT ON pseudonym_maps TO pactlab_app;
ALTER TABLE pseudonym_maps ENABLE ROW LEVEL SECURITY;
ALTER TABLE pseudonym_maps FORCE ROW LEVEL SECURITY;
-- The pact's own side reads every map; a bidder only its own bid's; anyone else (the pact's buyer, the seller's
-- contributors) the pact's map. Investors never.
CREATE POLICY pseudonym_maps_tenant ON pseudonym_maps FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
         AND (app_is_own_side(deal_id) OR bid_id IS NOT DISTINCT FROM app_current_bid_id(deal_id)))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
         AND (app_is_own_side(deal_id) OR bid_id IS NOT DISTINCT FROM app_current_bid_id(deal_id)));
CREATE POLICY pseudonym_maps_no_investors ON pseudonym_maps AS RESTRICTIVE FOR ALL TO pactlab_app USING (NOT (deal_id = ANY (app_current_investor_deal_ids())));

ALTER TABLE "disclosure_releases" ADD COLUMN "bid_id" UUID;
ALTER TABLE "disclosure_releases" ADD CONSTRAINT "disclosure_releases_bid_fkey" FOREIGN KEY ("organization_id", "deal_id", "bid_id") REFERENCES "bids"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- A bidder reads only its own bid's releases (and none of another bid's); everyone else as before.
CREATE POLICY disclosure_releases_bid_wall ON disclosure_releases AS RESTRICTIVE FOR SELECT TO pactlab_app
  USING (app_current_bid_id(deal_id) IS NULL OR bid_id = app_current_bid_id(deal_id));
