-- T-200h (ADR 0078 §3e and §4, decisions 6 and 9): independent confirmations and the clean team.
-- - third_party_confirmations, third_party_confirmation_events: the buyer proposes a confirmation (a bank balance
--   at a date, or a customer's revenue in a period) and sources the counterparty's address itself; the seller
--   consents per request; Pactlab emails a single-use form (14 days); the answer lands as level-4 evidence for the
--   buyer. Its own append-only trail. The signed-out form reaches rows only through app_tpc_* functions owned by
--   pactlab_public; every other change is the runtime role's, under RLS and a guard trigger.
-- - clean_team_members: a buyer-side person, active only once both the seller's party and the buyer's deal lead
--   approved them. CLEAN_TEAM releases are readable only by active members (app_is_clean_team_member) and the seller.
-- - The third-party-confirmation connection: a LIVE source with no credential whose answers record a provider
--   response, so its evidence is level 4 (the buyer side records that pull; nothing else changes on provider_pulls).
-- Expand only. Rollback: DROP FUNCTION app_tpc_form(text, timestamptz), app_tpc_answer(text, text, numeric, text,
-- timestamptz), app_is_clean_team_member(uuid), app_is_buyer_deal_lead(uuid); DROP TABLE
-- third_party_confirmation_events, third_party_confirmations, clean_team_members; DROP POLICY
-- disclosure_releases_clean_team ON disclosure_releases; DROP POLICY provider_pulls_confirmations ON provider_pulls;
-- restore connections_credential_matches_mode from 20270210000100_verified_source_ledger (delete the
-- third-party-confirmation connections' evidence, pulls and runs first).

-- The buyer's deal lead: the buyer side's own approver of the clean team.
CREATE FUNCTION app_is_buyer_deal_lead(target_deal uuid) RETURNS boolean
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM deal_memberships m
       WHERE m.organization_id = app_current_organization_id() AND m.deal_id = target_deal
         AND m.user_id = app_current_user_id() AND m.status = 'ACTIVE' AND m.role = 'DEAL_LEAD')
      AND app_is_buyer_side(target_deal)
  $$;
REVOKE ALL ON FUNCTION app_is_buyer_deal_lead(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_is_buyer_deal_lead(uuid) TO pactlab_app;

-- ---------------------------------------------------------------- the clean team

CREATE TABLE "clean_team_members" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "named_side" TEXT NOT NULL,
    "named_by" UUID NOT NULL,
    "named_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seller_approved_by" UUID,
    "seller_approved_at" TIMESTAMPTZ(3),
    "buyer_approved_by" UUID,
    "buyer_approved_at" TIMESTAMPTZ(3),
    "ended_by" UUID,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "clean_team_members_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "clean_team_members_side_check" CHECK ("named_side" IN ('SELLER', 'BUYER')),
    CONSTRAINT "clean_team_members_seller_check" CHECK (("seller_approved_by" IS NULL) = ("seller_approved_at" IS NULL)),
    CONSTRAINT "clean_team_members_buyer_check" CHECK (("buyer_approved_by" IS NULL) = ("buyer_approved_at" IS NULL)),
    CONSTRAINT "clean_team_members_ended_check" CHECK (("ended_by" IS NULL) = ("ended_at" IS NULL)),
    -- Whoever names a member approves them for their own side at once.
    CONSTRAINT "clean_team_members_namer_check" CHECK (
      ("named_side" = 'SELLER' AND "seller_approved_by" IS NOT NULL) OR ("named_side" = 'BUYER' AND "buyer_approved_by" IS NOT NULL)
    )
);
-- One live membership per person and pact; an ended one stays as history.
CREATE UNIQUE INDEX "clean_team_members_live_key" ON "clean_team_members"("organization_id", "deal_id", "user_id") WHERE "ended_at" IS NULL;
CREATE INDEX "clean_team_members_deal_idx" ON "clean_team_members"("organization_id", "deal_id", "named_at");
ALTER TABLE "clean_team_members" ADD CONSTRAINT "clean_team_members_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT, UPDATE ON clean_team_members TO pactlab_app;
ALTER TABLE clean_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE clean_team_members FORCE ROW LEVEL SECURITY;
CREATE POLICY clean_team_members_read ON clean_team_members FOR SELECT TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
         AND (app_is_buyer_side(deal_id) OR app_is_seller_party(deal_id)));
CREATE POLICY clean_team_members_name ON clean_team_members FOR INSERT TO pactlab_app
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
              AND named_by = app_current_user_id() AND ended_at IS NULL
              AND ((named_side = 'SELLER' AND app_is_seller_party(deal_id) AND seller_approved_by = app_current_user_id() AND buyer_approved_by IS NULL)
                OR (named_side = 'BUYER' AND app_is_buyer_deal_lead(deal_id) AND buyer_approved_by = app_current_user_id() AND seller_approved_by IS NULL)));
CREATE POLICY clean_team_members_decide ON clean_team_members FOR UPDATE TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
         AND (app_is_seller_party(deal_id) OR app_is_buyer_deal_lead(deal_id)))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()));
CREATE POLICY clean_team_members_no_investors ON clean_team_members AS RESTRICTIVE FOR ALL TO pactlab_app USING (NOT (deal_id = ANY (app_current_investor_deal_ids())));

-- Each side approves once, as itself; either side may end a membership; an ended membership never changes.
CREATE FUNCTION clean_team_members_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    IF OLD.ended_at IS NOT NULL THEN
      RAISE EXCEPTION 'An ended clean-team membership does not change' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.id <> OLD.id OR NEW.organization_id <> OLD.organization_id OR NEW.deal_id <> OLD.deal_id OR NEW.user_id <> OLD.user_id
       OR NEW.named_side <> OLD.named_side OR NEW.named_by <> OLD.named_by OR NEW.named_at <> OLD.named_at THEN
      RAISE EXCEPTION 'Who was named, and by whom, does not change' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.seller_approved_by IS DISTINCT FROM OLD.seller_approved_by OR NEW.seller_approved_at IS DISTINCT FROM OLD.seller_approved_at THEN
      IF OLD.seller_approved_by IS NOT NULL OR NEW.seller_approved_by IS DISTINCT FROM app_current_user_id() OR NOT app_is_seller_party(NEW.deal_id) THEN
        RAISE EXCEPTION 'Only the seller''s party approves for the seller, once' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NEW.buyer_approved_by IS DISTINCT FROM OLD.buyer_approved_by OR NEW.buyer_approved_at IS DISTINCT FROM OLD.buyer_approved_at THEN
      IF OLD.buyer_approved_by IS NOT NULL OR NEW.buyer_approved_by IS DISTINCT FROM app_current_user_id() OR NOT app_is_buyer_deal_lead(NEW.deal_id) THEN
        RAISE EXCEPTION 'Only the buyer''s deal lead approves for the buyer, once' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NEW.ended_by IS DISTINCT FROM OLD.ended_by AND NEW.ended_by IS DISTINCT FROM app_current_user_id() THEN
      RAISE EXCEPTION 'A membership is ended by the person ending it' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;
CREATE TRIGGER clean_team_members_guard BEFORE UPDATE ON clean_team_members FOR EACH ROW EXECUTE FUNCTION clean_team_members_guard();

-- An active member: named, approved by both sides, not ended, and still on the pact's buyer side.
CREATE FUNCTION app_is_clean_team_member(target_deal uuid) RETURNS boolean
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$
    SELECT app_is_buyer_side(target_deal) AND EXISTS (
      SELECT 1 FROM clean_team_members t
       WHERE t.organization_id = app_current_organization_id() AND t.deal_id = target_deal
         AND t.user_id = app_current_user_id() AND t.ended_at IS NULL
         AND t.seller_approved_at IS NOT NULL AND t.buyer_approved_at IS NOT NULL)
  $$;
REVOKE ALL ON FUNCTION app_is_clean_team_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_is_clean_team_member(uuid) TO pactlab_app;

-- Clean-team releases: only the seller's party and active members read them; everyone else never sees one exists.
CREATE POLICY disclosure_releases_clean_team ON disclosure_releases AS RESTRICTIVE FOR SELECT TO pactlab_app
  USING (audience <> 'CLEAN_TEAM' OR app_is_seller_party(deal_id) OR app_is_clean_team_member(deal_id));

-- ---------------------------------------------------------------- third-party confirmations

CREATE TABLE "third_party_confirmations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "counterparty_name" TEXT NOT NULL,
    "counterparty_email" TEXT NOT NULL,
    "contact_source" TEXT NOT NULL,
    "as_of" DATE,
    "period_start" DATE,
    "period_end" DATE,
    "currency" CHAR(3) NOT NULL,
    -- The figure being confirmed (a positive confirmation): the counterparty agrees, or states its own.
    "stated_amount" NUMERIC(21,6) NOT NULL,
    "status" TEXT NOT NULL,
    "proposed_by" UUID NOT NULL,
    "proposed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consent_by" UUID,
    "consent_at" TIMESTAMPTZ(3),
    "language" TEXT,
    "subject_name" TEXT,
    "requested_by_name" TEXT,
    "token_hash" CHAR(64),
    "sent_by" UUID,
    "sent_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "opened_at" TIMESTAMPTZ(3),
    "answer" TEXT,
    "answer_amount" NUMERIC(21,6),
    "answer_note" TEXT,
    "answered_at" TIMESTAMPTZ(3),
    "evidence_item_id" UUID,
    "ended_by" UUID,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "third_party_confirmations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "third_party_confirmations_kind_check" CHECK (
      ("kind" = 'BANK_BALANCE' AND "as_of" IS NOT NULL AND "period_start" IS NULL AND "period_end" IS NULL)
      OR ("kind" = 'CUSTOMER_REVENUE' AND "as_of" IS NULL AND "period_start" IS NOT NULL AND "period_end" IS NOT NULL AND "period_start" <= "period_end")
    ),
    CONSTRAINT "third_party_confirmations_text_check" CHECK (
      char_length("counterparty_name") BETWEEN 1 AND 200 AND char_length("contact_source") BETWEEN 3 AND 300
      AND char_length("counterparty_email") BETWEEN 3 AND 320 AND "counterparty_email" ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
      AND "currency" ~ '^[A-Z]{3}$' AND ("answer_note" IS NULL OR char_length("answer_note") <= 1000)
    ),
    CONSTRAINT "third_party_confirmations_status_check" CHECK ("status" IN ('PROPOSED', 'CONSENTED', 'REFUSED', 'SENT', 'ANSWERED', 'EXPIRED', 'WITHDRAWN')),
    CONSTRAINT "third_party_confirmations_language_check" CHECK ("language" IS NULL OR "language" IN ('en', 'de', 'fr', 'ja')),
    CONSTRAINT "third_party_confirmations_consent_check" CHECK (
      ("consent_by" IS NULL) = ("consent_at" IS NULL)
      AND (("status" = 'PROPOSED') <= ("consent_by" IS NULL))
      AND (("status" IN ('CONSENTED', 'REFUSED', 'SENT', 'ANSWERED', 'EXPIRED')) <= ("consent_by" IS NOT NULL))
    ),
    CONSTRAINT "third_party_confirmations_sent_check" CHECK (
      ("sent_at" IS NULL) = ("token_hash" IS NULL) AND ("sent_at" IS NULL) = ("expires_at" IS NULL) AND ("sent_at" IS NULL) = ("sent_by" IS NULL)
      AND ("sent_at" IS NULL OR ("language" IS NOT NULL AND "subject_name" IS NOT NULL AND "requested_by_name" IS NOT NULL))
      AND ("token_hash" IS NULL OR "token_hash" ~ '^[0-9a-f]{64}$')
      AND (("status" IN ('SENT', 'ANSWERED', 'EXPIRED')) <= ("sent_at" IS NOT NULL))
    ),
    CONSTRAINT "third_party_confirmations_answer_check" CHECK (
      ("answer" IS NULL) = ("answered_at" IS NULL) AND ("answer" IS NULL) = ("status" <> 'ANSWERED')
      AND ("answer" IS NULL OR "answer" IN ('AGREED', 'DISAGREED', 'DECLINED'))
      AND (("answer" = 'DISAGREED') = ("answer_amount" IS NOT NULL))
      AND ("evidence_item_id" IS NULL OR "status" = 'ANSWERED')
    ),
    CONSTRAINT "third_party_confirmations_ended_check" CHECK (("ended_by" IS NULL) = ("ended_at" IS NULL) AND ("ended_at" IS NULL) = ("status" NOT IN ('WITHDRAWN', 'EXPIRED')))
);
CREATE UNIQUE INDEX "third_party_confirmations_token_key" ON "third_party_confirmations"("token_hash");
CREATE UNIQUE INDEX "third_party_confirmations_scope_key" ON "third_party_confirmations"("organization_id", "deal_id", "id");
CREATE INDEX "third_party_confirmations_deal_idx" ON "third_party_confirmations"("organization_id", "deal_id", "proposed_at", "id");
ALTER TABLE "third_party_confirmations" ADD CONSTRAINT "third_party_confirmations_deal_fkey" FOREIGN KEY ("organization_id", "deal_id") REFERENCES "deals"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "third_party_confirmations" ADD CONSTRAINT "third_party_confirmations_evidence_fkey" FOREIGN KEY ("organization_id", "deal_id", "evidence_item_id") REFERENCES "evidence_items"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "third_party_confirmation_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "confirmation_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "actor_user_id" UUID,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "third_party_confirmation_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "third_party_confirmation_events_event_check" CHECK ("event" IN ('REQUESTED', 'CONSENTED', 'REFUSED', 'SENT', 'OPENED', 'ANSWERED', 'EVIDENCE_RECORDED', 'EXPIRED', 'WITHDRAWN')),
    -- The counterparty is no Pactlab user: only its opening and answer carry no actor.
    CONSTRAINT "third_party_confirmation_events_actor_check" CHECK (("actor_user_id" IS NULL) = ("event" IN ('OPENED', 'ANSWERED')))
);
CREATE INDEX "third_party_confirmation_events_idx" ON "third_party_confirmation_events"("organization_id", "deal_id", "confirmation_id", "at");
ALTER TABLE "third_party_confirmation_events" ADD CONSTRAINT "third_party_confirmation_events_confirmation_fkey" FOREIGN KEY ("organization_id", "deal_id", "confirmation_id") REFERENCES "third_party_confirmations"("organization_id", "deal_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE ON third_party_confirmations TO pactlab_app;
GRANT SELECT, INSERT ON third_party_confirmation_events TO pactlab_app;
ALTER TABLE third_party_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE third_party_confirmations FORCE ROW LEVEL SECURITY;
ALTER TABLE third_party_confirmation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE third_party_confirmation_events FORCE ROW LEVEL SECURITY;
-- Both sides read a request (the API keeps the address and the answer from the seller); bidders and investors never.
CREATE POLICY third_party_confirmations_read ON third_party_confirmations FOR SELECT TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
         AND (app_is_buyer_side(deal_id) OR app_is_seller_party(deal_id)));
CREATE POLICY third_party_confirmations_propose ON third_party_confirmations FOR INSERT TO pactlab_app
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
              AND app_is_buyer_side(deal_id) AND proposed_by = app_current_user_id() AND status = 'PROPOSED');
CREATE POLICY third_party_confirmations_change ON third_party_confirmations FOR UPDATE TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
         AND (app_is_buyer_side(deal_id) OR app_is_seller_party(deal_id)))
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids()));
CREATE POLICY third_party_confirmations_no_investors ON third_party_confirmations AS RESTRICTIVE FOR ALL TO pactlab_app USING (NOT (deal_id = ANY (app_current_investor_deal_ids())));
CREATE POLICY third_party_confirmation_events_read ON third_party_confirmation_events FOR SELECT TO pactlab_app
  USING (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
         AND (app_is_buyer_side(deal_id) OR app_is_seller_party(deal_id)));
CREATE POLICY third_party_confirmation_events_write ON third_party_confirmation_events FOR INSERT TO pactlab_app
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
              AND (app_is_buyer_side(deal_id) OR app_is_seller_party(deal_id)) AND actor_user_id = app_current_user_id());
CREATE POLICY third_party_confirmation_events_no_investors ON third_party_confirmation_events AS RESTRICTIVE FOR ALL TO pactlab_app USING (NOT (deal_id = ANY (app_current_investor_deal_ids())));

-- The signed-out form: rows by token only, through the functions below.
GRANT SELECT, UPDATE ON third_party_confirmations TO pactlab_public;
GRANT INSERT ON third_party_confirmation_events TO pactlab_public;
CREATE POLICY third_party_confirmations_public ON third_party_confirmations FOR ALL TO pactlab_public USING (token_hash IS NOT NULL) WITH CHECK (token_hash IS NOT NULL);
CREATE POLICY third_party_confirmation_events_public ON third_party_confirmation_events FOR INSERT TO pactlab_public WITH CHECK (actor_user_id IS NULL AND event IN ('OPENED', 'ANSWERED'));

-- What may change, and by whom: the request itself never changes; each step is one side's, in order.
CREATE FUNCTION third_party_confirmations_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.id <> OLD.id OR NEW.organization_id <> OLD.organization_id OR NEW.deal_id <> OLD.deal_id OR NEW.kind <> OLD.kind
       OR NEW.counterparty_name <> OLD.counterparty_name OR NEW.counterparty_email <> OLD.counterparty_email
       OR NEW.contact_source <> OLD.contact_source OR NEW.as_of IS DISTINCT FROM OLD.as_of
       OR NEW.period_start IS DISTINCT FROM OLD.period_start OR NEW.period_end IS DISTINCT FROM OLD.period_end
       OR NEW.currency <> OLD.currency OR NEW.stated_amount <> OLD.stated_amount OR NEW.proposed_by <> OLD.proposed_by OR NEW.proposed_at <> OLD.proposed_at THEN
      RAISE EXCEPTION 'A confirmation request does not change once proposed' USING ERRCODE = 'check_violation';
    END IF;
    IF current_user = 'pactlab_public' THEN
      -- The counterparty: opens a sent request, and answers it once.
      IF OLD.status <> 'SENT' OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.sent_at IS DISTINCT FROM OLD.sent_at
         OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.consent_by IS DISTINCT FROM OLD.consent_by
         OR NEW.evidence_item_id IS DISTINCT FROM OLD.evidence_item_id OR NEW.ended_at IS DISTINCT FROM OLD.ended_at
         OR NOT (NEW.status = OLD.status OR NEW.status = 'ANSWERED') THEN
        RAISE EXCEPTION 'The counterparty only opens and answers a sent request' USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.opened_at IS DISTINCT FROM OLD.opened_at OR NEW.answer IS DISTINCT FROM OLD.answer
       OR NEW.answer_amount IS DISTINCT FROM OLD.answer_amount OR NEW.answer_note IS DISTINCT FROM OLD.answer_note
       OR NEW.answered_at IS DISTINCT FROM OLD.answered_at THEN
      RAISE EXCEPTION 'Only the counterparty answers' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = OLD.status THEN
      -- Linking the evidence an answer became is the buyer side's, once.
      IF NEW.evidence_item_id IS DISTINCT FROM OLD.evidence_item_id
         AND (OLD.evidence_item_id IS NOT NULL OR OLD.status <> 'ANSWERED' OR NOT app_is_buyer_side(NEW.deal_id)) THEN
        RAISE EXCEPTION 'The evidence of an answer is linked once, by the buyer side' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.evidence_item_id IS NOT DISTINCT FROM OLD.evidence_item_id AND NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'Nothing else changes without a step' USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END IF;
    IF OLD.status = 'PROPOSED' AND NEW.status IN ('CONSENTED', 'REFUSED') THEN
      IF NOT app_is_seller_party(NEW.deal_id) OR NEW.consent_by IS DISTINCT FROM app_current_user_id() THEN
        RAISE EXCEPTION 'Only the seller''s party consents' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF OLD.status = 'CONSENTED' AND NEW.status = 'SENT' THEN
      IF NOT app_is_buyer_side(NEW.deal_id) OR NEW.sent_by IS DISTINCT FROM app_current_user_id() OR NEW.consent_by IS DISTINCT FROM OLD.consent_by THEN
        RAISE EXCEPTION 'Only the buyer side sends a consented request' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF OLD.status IN ('PROPOSED', 'CONSENTED', 'SENT') AND NEW.status = 'WITHDRAWN' THEN
      IF NOT app_is_buyer_side(NEW.deal_id) OR NEW.ended_by IS DISTINCT FROM app_current_user_id() THEN
        RAISE EXCEPTION 'Only the buyer side withdraws a request' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF OLD.status = 'SENT' AND NEW.status = 'EXPIRED' THEN
      IF NOT app_is_buyer_side(NEW.deal_id) OR NEW.ended_by IS DISTINCT FROM app_current_user_id() THEN
        RAISE EXCEPTION 'Only the buyer side records a request expired' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      RAISE EXCEPTION 'Not a step a confirmation takes' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.token_hash IS DISTINCT FROM OLD.token_hash AND NOT (OLD.status = 'CONSENTED' AND NEW.status = 'SENT') THEN
      RAISE EXCEPTION 'A request is sent once' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;
CREATE TRIGGER third_party_confirmations_guard BEFORE UPDATE ON third_party_confirmations FOR EACH ROW EXECUTE FUNCTION third_party_confirmations_guard();

-- The form, by token: what is asked and of whom, marking the first opening. Nothing for an unknown token.
CREATE FUNCTION app_tpc_form(p_token_hash text, p_now timestamptz)
  RETURNS TABLE (kind text, counterparty_name text, subject_name text, requested_by_name text, as_of date,
                 period_start date, period_end date, currency text, stated_amount numeric, language text, status text, expires_at timestamptz)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
  AS $$
  #variable_conflict use_column
  DECLARE r third_party_confirmations%ROWTYPE;
  BEGIN
    SELECT * INTO r FROM third_party_confirmations c WHERE c.token_hash = p_token_hash;
    IF NOT FOUND THEN
      RETURN;
    END IF;
    IF r.status = 'SENT' AND r.opened_at IS NULL AND r.expires_at > p_now THEN
      UPDATE third_party_confirmations c SET opened_at = p_now WHERE c.id = r.id;
      INSERT INTO third_party_confirmation_events (id, organization_id, deal_id, confirmation_id, event, actor_user_id, at)
        VALUES (uuidv7(), r.organization_id, r.deal_id, r.id, 'OPENED', NULL, p_now);
    END IF;
    RETURN QUERY SELECT r.kind, r.counterparty_name, r.subject_name, r.requested_by_name, r.as_of, r.period_start,
      r.period_end, r.currency::text, r.stated_amount, r.language,
      CASE WHEN r.status = 'SENT' AND r.expires_at <= p_now THEN 'EXPIRED' ELSE r.status END, r.expires_at;
  END $$;

-- The answer, once: a sent, unexpired request only. Returns the request so the API can record its evidence.
CREATE FUNCTION app_tpc_answer(p_token_hash text, p_answer text, p_amount numeric, p_note text, p_now timestamptz)
  RETURNS TABLE (id uuid, organization_id uuid, deal_id uuid, proposed_by uuid, sent_by uuid)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
  AS $$
  #variable_conflict use_column
  DECLARE r third_party_confirmations%ROWTYPE;
  BEGIN
    SELECT * INTO r FROM third_party_confirmations c WHERE c.token_hash = p_token_hash FOR UPDATE;
    IF NOT FOUND OR r.status <> 'SENT' OR r.expires_at <= p_now THEN
      RETURN;
    END IF;
    UPDATE third_party_confirmations c
       SET status = 'ANSWERED', answer = p_answer, answer_amount = CASE WHEN p_answer = 'DISAGREED' THEN p_amount END,
           answer_note = NULLIF(btrim(p_note), ''), answered_at = p_now, opened_at = COALESCE(c.opened_at, p_now)
     WHERE c.id = r.id;
    INSERT INTO third_party_confirmation_events (id, organization_id, deal_id, confirmation_id, event, actor_user_id, at)
      VALUES (uuidv7(), r.organization_id, r.deal_id, r.id, 'ANSWERED', NULL, p_now);
    RETURN QUERY SELECT r.id, r.organization_id, r.deal_id, r.proposed_by, r.sent_by;
  END $$;

ALTER FUNCTION app_tpc_form(text, timestamptz) OWNER TO pactlab_public;
ALTER FUNCTION app_tpc_answer(text, text, numeric, text, timestamptz) OWNER TO pactlab_public;
REVOKE ALL ON FUNCTION app_tpc_form(text, timestamptz), app_tpc_answer(text, text, numeric, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_tpc_form(text, timestamptz), app_tpc_answer(text, text, numeric, text, timestamptz) TO pactlab_app;

-- An answer is a provider response the buyer side records: a level-4 pull of the third-party-confirmation source.
CREATE POLICY provider_pulls_confirmations ON provider_pulls FOR INSERT TO pactlab_app
  WITH CHECK (organization_id = app_current_organization_id() AND deal_id = ANY (app_current_deal_ids())
              AND app_is_buyer_side(deal_id) AND provider = 'third-party-confirmation');

ALTER TABLE connections DROP CONSTRAINT connections_credential_matches_mode;
ALTER TABLE connections ADD CONSTRAINT connections_credential_matches_mode
  CHECK (
    (provider IN ('billing_upload', 'pack_upload', 'rentcast', 'external-agent', 'verified-checks', 'third-party-confirmation') AND credential_ref IS NULL AND (provider = 'rentcast' OR mode = 'LIVE'))
    OR (provider NOT IN ('billing_upload', 'pack_upload', 'rentcast', 'external-agent', 'verified-checks', 'third-party-confirmation') AND (mode = 'LIVE') = (credential_ref IS NOT NULL))
  );
