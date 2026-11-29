-- T-122 (ADR 0075): seller pre-sale structuring readiness. Expand only: one function and seven new
-- tables. Six are seller-private: readable and writable only by the seller's party on the pact (the
-- seller's contributors on a buyer-led pact; the own side of a seller-led one). The buyer side never
-- reaches them. The seventh, the seller of record, is shared: both sides see who signs and is paid.
-- Structuring activity is recorded in its own append-only trail (structuring_events), not in the
-- organization's audit_events, which the buyer organization's owners read.
-- Rollback: DROP TABLE structuring_events, structuring_burn_reserves, structuring_entries,
-- structuring_documents, structuring_advisors, structuring_tracks, pact_sellers_of_record;
-- DROP FUNCTION app_is_seller_party(uuid); (nothing else reads them).

-- The seller's party on a pact: its contributors when the buyer holds the pact, its own side when the seller does.
CREATE FUNCTION app_is_seller_party(target_deal uuid) RETURNS boolean
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM deals d WHERE d.organization_id = app_current_organization_id() AND d.id = target_deal AND d.initiated_by = 'SELLER')
        THEN app_is_seller_side(target_deal)
      ELSE app_is_seller_contributor(target_deal)
    END
  $$;
REVOKE ALL ON FUNCTION app_is_seller_party(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_is_seller_party(uuid) TO pactlab_app;

-- A strategy track the seller picked for this pact (one row per track).
CREATE TABLE "structuring_tracks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "track" TEXT NOT NULL,
    "opened_by" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "structuring_tracks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "structuring_tracks_track_check" CHECK ("track" IN ('IDGT_SALE', 'CHARITABLE_REMAINDER_TRUST', 'INSTALLMENT_SALE_453', 'QSBS_1202', 'STATE_TAX_TRUST'))
);
CREATE UNIQUE INDEX "structuring_tracks_deal_track_key" ON "structuring_tracks"("organization_id", "deal_id", "track");
ALTER TABLE "structuring_tracks" ADD CONSTRAINT "structuring_tracks_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The seller's CPA and estate attorney: seller-side people seated to confirm steps. Ended, never deleted.
CREATE TABLE "structuring_advisors" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "capacity" TEXT NOT NULL,
    "designated_by" UUID NOT NULL,
    "designated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "ended_by" UUID,

    CONSTRAINT "structuring_advisors_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "structuring_advisors_capacity_check" CHECK ("capacity" IN ('CPA', 'ESTATE_ATTORNEY')),
    CONSTRAINT "structuring_advisors_ended_check" CHECK (("ended_at" IS NULL) = ("ended_by" IS NULL))
);
CREATE UNIQUE INDEX "structuring_advisors_live_key" ON "structuring_advisors"("organization_id", "deal_id", "user_id") WHERE "ended_at" IS NULL;
CREATE INDEX "structuring_advisors_deal_idx" ON "structuring_advisors"("organization_id", "deal_id");
ALTER TABLE "structuring_advisors" ADD CONSTRAINT "structuring_advisors_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Evidence held on a step: stored under <org>/<deal>/structuring/, never in the pact's document library.
CREATE TABLE "structuring_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "track" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "object_key" TEXT NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "structuring_documents_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "structuring_documents_org_deal_id_key" ON "structuring_documents"("organization_id", "deal_id", "id");
CREATE INDEX "structuring_documents_step_idx" ON "structuring_documents"("organization_id", "deal_id", "track", "step");
ALTER TABLE "structuring_documents" ADD CONSTRAINT "structuring_documents_track_fkey" FOREIGN KEY ("organization_id", "deal_id", "track") REFERENCES "structuring_tracks"("organization_id", "deal_id", "track") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The step records: done, reopened, an advisor's confirmation, a note, a note payment. Append-only.
CREATE TABLE "structuring_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "track" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "capacity" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "details" JSONB,
    "document_id" UUID,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "structuring_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "structuring_entries_kind_check" CHECK ("kind" IN ('DONE', 'REOPENED', 'CONFIRMED', 'NOTE', 'PAYMENT')),
    CONSTRAINT "structuring_entries_capacity_check" CHECK ("capacity" IN ('SELLER', 'CPA', 'ESTATE_ATTORNEY')),
    CONSTRAINT "structuring_entries_confirmed_check" CHECK ("kind" <> 'CONFIRMED' OR "capacity" IN ('CPA', 'ESTATE_ATTORNEY')),
    CONSTRAINT "structuring_entries_step_check" CHECK ("step" IN ('TRUST_DRAFTED', 'EIN_AND_ACCOUNTS', 'SEED_GIFT_709', 'QUALIFIED_APPRAISAL', 'SALE_TO_TRUST_NOTE', 'ENTITY_CONSENTS', 'TRANSFER_COMPLETED', 'NOTE_PAYMENTS', 'NOTE_REPAID_AT_CLOSE', 'CRT_DRAFTED', 'CRT_APPRAISAL', 'CRT_CONTRIBUTION', 'INSTALLMENT_TERMS_REVIEWED', 'INSTALLMENT_SECURITY_REVIEWED', 'QSBS_ELIGIBILITY_REVIEWED', 'QSBS_ISSUANCE_RECORDS', 'QSBS_STACKING_REVIEWED', 'STATE_RESIDENCY_REVIEWED', 'STATE_TRUST_REVIEWED')),
    CONSTRAINT "structuring_entries_details_check" CHECK ("details" IS NULL OR jsonb_typeof("details") = 'object')
);
CREATE INDEX "structuring_entries_step_idx" ON "structuring_entries"("organization_id", "deal_id", "track", "step", "recorded_at");
ALTER TABLE "structuring_entries" ADD CONSTRAINT "structuring_entries_track_fkey" FOREIGN KEY ("organization_id", "deal_id", "track") REFERENCES "structuring_tracks"("organization_id", "deal_id", "track") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "structuring_entries" ADD CONSTRAINT "structuring_entries_document_fkey" FOREIGN KEY ("organization_id", "deal_id", "document_id") REFERENCES "structuring_documents"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The CPA's modelled tax-burn reserve, recorded as given: the platform computes nothing. Append-only; the latest counts.
CREATE TABLE "structuring_burn_reserves" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "capacity" TEXT NOT NULL,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "structuring_burn_reserves_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "structuring_burn_reserves_amount_check" CHECK ("amount" >= 0 AND "currency" ~ '^[A-Z]{3}$'),
    CONSTRAINT "structuring_burn_reserves_capacity_check" CHECK ("capacity" IN ('SELLER', 'CPA', 'ESTATE_ATTORNEY'))
);
CREATE INDEX "structuring_burn_reserves_deal_idx" ON "structuring_burn_reserves"("organization_id", "deal_id", "recorded_at");
ALTER TABLE "structuring_burn_reserves" ADD CONSTRAINT "structuring_burn_reserves_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The seller-private trail: every structuring read-worthy change and every window change, with who and when.
CREATE TABLE "structuring_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" UUID,
    "details" JSONB,
    "actor_user_id" UUID NOT NULL,
    "request_id" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "structuring_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "structuring_events_action_check" CHECK ("action" ~ '^structuring\.[a-z_]+$'),
    CONSTRAINT "structuring_events_details_check" CHECK ("details" IS NULL OR jsonb_typeof("details") = 'object')
);
CREATE INDEX "structuring_events_deal_idx" ON "structuring_events"("organization_id", "deal_id", "occurred_at");
ALTER TABLE "structuring_events" ADD CONSTRAINT "structuring_events_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Who the seller of record is (shared): a trust and its trustee, once a transfer completes. Append-only; the latest counts.
CREATE TABLE "pact_sellers_of_record" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trustee_name" TEXT NOT NULL,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pact_sellers_of_record_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pact_sellers_of_record_kind_check" CHECK ("kind" IN ('TRUST', 'ORIGINAL')),
    CONSTRAINT "pact_sellers_of_record_names_check" CHECK (("kind" = 'ORIGINAL') = ("name" = '' AND "trustee_name" = ''))
);
CREATE INDEX "pact_sellers_of_record_deal_idx" ON "pact_sellers_of_record"("organization_id", "deal_id", "recorded_at");
ALTER TABLE "pact_sellers_of_record" ADD CONSTRAINT "pact_sellers_of_record_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT ON structuring_tracks, structuring_documents, structuring_entries, structuring_burn_reserves, structuring_events, pact_sellers_of_record TO pactlab_app;
GRANT SELECT, INSERT ON structuring_advisors TO pactlab_app;
GRANT UPDATE ("ended_at", "ended_by") ON structuring_advisors TO pactlab_app;

ALTER TABLE structuring_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE structuring_tracks FORCE ROW LEVEL SECURITY;
ALTER TABLE structuring_advisors ENABLE ROW LEVEL SECURITY;
ALTER TABLE structuring_advisors FORCE ROW LEVEL SECURITY;
ALTER TABLE structuring_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE structuring_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE structuring_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE structuring_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE structuring_burn_reserves ENABLE ROW LEVEL SECURITY;
ALTER TABLE structuring_burn_reserves FORCE ROW LEVEL SECURITY;
ALTER TABLE structuring_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE structuring_events FORCE ROW LEVEL SECURITY;
ALTER TABLE pact_sellers_of_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE pact_sellers_of_record FORCE ROW LEVEL SECURITY;

CREATE POLICY structuring_tracks_seller ON structuring_tracks FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id) AND opened_by = app_current_user_id());
CREATE POLICY structuring_advisors_seller ON structuring_advisors FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id));
CREATE POLICY structuring_documents_seller ON structuring_documents FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id) AND uploaded_by = app_current_user_id());
CREATE POLICY structuring_entries_seller ON structuring_entries FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id) AND recorded_by = app_current_user_id());
CREATE POLICY structuring_burn_reserves_seller ON structuring_burn_reserves FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id) AND recorded_by = app_current_user_id());
CREATE POLICY structuring_events_seller ON structuring_events FOR ALL TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id) AND actor_user_id = app_current_user_id());
-- Both sides read who the seller of record is; only the seller's party records it.
CREATE POLICY pact_sellers_of_record_read ON pact_sellers_of_record FOR SELECT TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()));
CREATE POLICY pact_sellers_of_record_seller ON pact_sellers_of_record FOR INSERT TO pactlab_app
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()) AND app_is_seller_party(deal_id) AND recorded_by = app_current_user_id());
