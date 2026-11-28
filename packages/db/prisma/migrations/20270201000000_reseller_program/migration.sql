-- T-093 (ADR 0071): the reseller program. Expand only: new tables and functions, nothing existing changes
-- except one audit policy widened by name.
--
-- Money state (attribution, collected payments, the commission ledger, payouts) is reached only through
-- SECURITY DEFINER functions owned by pactlab_billing, as T-087's billing state is: most of it changes
-- from verified Stripe events with no signed-in user. The runtime role has no table privileges.
-- The program's figures are data (reseller_program_terms), never code, and never public.
-- No bank detail or tax id is stored: Stripe Connect holds them; a reseller row keeps only the account id.
-- Resellers see commerce metadata about their tagged customers (organization name, amounts, dates) and
-- nothing about pacts, findings or documents: no function here reads a deal.
--
-- Rollback: drop the functions app_reseller_*, then the tables reseller_* (children first).

CREATE TABLE "reseller_program_terms" (
    "version" INTEGER NOT NULL,
    "rates" DECIMAL(5,2)[] NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL,
    "discount_months" INTEGER NOT NULL,
    "clearance_days" INTEGER NOT NULL,
    "registration_days" INTEGER NOT NULL,
    "payout_minimum" JSONB NOT NULL,
    "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stripe_promotion_code_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reseller_program_terms_pkey" PRIMARY KEY ("version"),
    CONSTRAINT "reseller_program_terms_rates_check" CHECK (cardinality("rates") BETWEEN 1 AND 10 AND 0 <= ALL ("rates") AND 100 >= ALL ("rates")),
    CONSTRAINT "reseller_program_terms_discount_check" CHECK ("discount_percent" BETWEEN 0 AND 100 AND "discount_months" BETWEEN 0 AND 36),
    CONSTRAINT "reseller_program_terms_days_check" CHECK ("clearance_days" BETWEEN 0 AND 365 AND "registration_days" BETWEEN 1 AND 365)
);

CREATE TABLE "reseller_applications" (
    "id" UUID NOT NULL,
    "firm_name" TEXT NOT NULL,
    "contact_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "website" TEXT,
    "partner_type" TEXT NOT NULL,
    "country" CHAR(2) NOT NULL,
    "language" TEXT NOT NULL,
    "payout_country" CHAR(2) NOT NULL,
    "message" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "decision_note" TEXT,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "ip_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reseller_applications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reseller_applications_email_check" CHECK ("email" = lower(btrim("email")) AND "email" LIKE '%_@_%'),
    CONSTRAINT "reseller_applications_type_check" CHECK ("partner_type" IN ('ADVISORY', 'CONSULTANT', 'ECOSYSTEM', 'OTHER')),
    CONSTRAINT "reseller_applications_language_check" CHECK ("language" IN ('en', 'de', 'fr', 'ja')),
    CONSTRAINT "reseller_applications_status_check" CHECK ("status" IN ('SUBMITTED', 'NEEDS_INFO', 'APPROVED', 'REJECTED')),
    CONSTRAINT "reseller_applications_text_check" CHECK (length("firm_name") BETWEEN 2 AND 200 AND length("contact_name") BETWEEN 1 AND 120 AND length("message") <= 2000)
);
CREATE INDEX "reseller_applications_status_idx" ON "reseller_applications"("status", "created_at", "id");
CREATE INDEX "reseller_applications_email_idx" ON "reseller_applications"("email", "created_at");
CREATE INDEX "reseller_applications_ip_idx" ON "reseller_applications"("ip_hash", "created_at");

CREATE TABLE "resellers" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "code_status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "tier" TEXT NOT NULL DEFAULT 'STANDARD',
    -- Recorded as Kumar and counsel approved it; never computed or promised by the system (Part 6).
    "equity_grant" JSONB,
    "standing" TEXT NOT NULL DEFAULT 'ACTIVE',
    "standing_changed_at" TIMESTAMPTZ(3),
    "terms_version" INTEGER NOT NULL,
    "country" CHAR(2) NOT NULL,
    "language" TEXT NOT NULL,
    "payout_currency" CHAR(3) NOT NULL,
    "access_token_hash" CHAR(64),
    "access_expires_at" TIMESTAMPTZ(3),
    "connect_account_id" TEXT,
    "connect_ready" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "resellers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "resellers_application_fkey" FOREIGN KEY ("application_id") REFERENCES "reseller_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "resellers_terms_fkey" FOREIGN KEY ("terms_version") REFERENCES "reseller_program_terms"("version") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "resellers_code_check" CHECK ("code" ~ '^[A-Z0-9]{3,12}-[A-Z0-9]{4}$'),
    CONSTRAINT "resellers_code_status_check" CHECK ("code_status" IN ('ACTIVE', 'REVOKED')),
    CONSTRAINT "resellers_tier_check" CHECK ("tier" IN ('STANDARD', 'STRATEGIC') AND ("equity_grant" IS NULL OR "tier" = 'STRATEGIC')),
    CONSTRAINT "resellers_standing_check" CHECK ("standing" IN ('ACTIVE', 'EXITED', 'TERMINATED_FOR_CAUSE')),
    CONSTRAINT "resellers_language_check" CHECK ("language" IN ('en', 'de', 'fr', 'ja'))
);
CREATE UNIQUE INDEX "resellers_code_key" ON "resellers"("code");
CREATE UNIQUE INDEX "resellers_application_key" ON "resellers"("application_id");
CREATE UNIQUE INDEX "resellers_access_token_key" ON "resellers"("access_token_hash");

CREATE TABLE "reseller_members" (
    "reseller_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reseller_members_pkey" PRIMARY KEY ("reseller_id", "user_id"),
    CONSTRAINT "reseller_members_reseller_fkey" FOREIGN KEY ("reseller_id") REFERENCES "resellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_members_user_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "reseller_members_user_idx" ON "reseller_members"("user_id");

CREATE TABLE "reseller_attributions" (
    "customer_org_id" UUID NOT NULL,
    "reseller_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "registration_id" UUID,
    "terms_version" INTEGER NOT NULL,
    "self_dealing" BOOLEAN NOT NULL DEFAULT false,
    "first_collected_at" TIMESTAMPTZ(3),
    "tagged_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reassigned_from" UUID,
    "reassign_reason" TEXT,
    CONSTRAINT "reseller_attributions_pkey" PRIMARY KEY ("customer_org_id"),
    CONSTRAINT "reseller_attributions_customer_fkey" FOREIGN KEY ("customer_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_attributions_reseller_fkey" FOREIGN KEY ("reseller_id") REFERENCES "resellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_attributions_terms_fkey" FOREIGN KEY ("terms_version") REFERENCES "reseller_program_terms"("version") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_attributions_source_check" CHECK ("source" IN ('CODE', 'LINK', 'DEAL_REGISTRATION', 'REASSIGNED')),
    CONSTRAINT "reseller_attributions_reassign_check" CHECK (("source" = 'REASSIGNED') = ("reassign_reason" IS NOT NULL))
);
CREATE INDEX "reseller_attributions_reseller_idx" ON "reseller_attributions"("reseller_id", "tagged_at", "customer_org_id");

CREATE TABLE "reseller_deal_registrations" (
    "id" UUID NOT NULL,
    "reseller_id" UUID NOT NULL,
    "prospect_name" TEXT NOT NULL,
    "prospect_domain" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    CONSTRAINT "reseller_deal_registrations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reseller_deal_registrations_reseller_fkey" FOREIGN KEY ("reseller_id") REFERENCES "resellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_deal_registrations_domain_check" CHECK ("prospect_domain" ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
    CONSTRAINT "reseller_deal_registrations_status_check" CHECK ("status" IN ('PENDING', 'APPROVED', 'DENIED')),
    CONSTRAINT "reseller_deal_registrations_decided_check" CHECK (("status" = 'APPROVED') = ("expires_at" IS NOT NULL))
);
CREATE INDEX "reseller_deal_registrations_domain_idx" ON "reseller_deal_registrations"("prospect_domain", "status");
CREATE INDEX "reseller_deal_registrations_reseller_idx" ON "reseller_deal_registrations"("reseller_id", "created_at", "id");
CREATE INDEX "reseller_deal_registrations_status_idx" ON "reseller_deal_registrations"("status", "created_at", "id");

-- What Stripe collected from a tagged customer, once per Stripe payment (the event's reference).
CREATE TABLE "reseller_payments" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "payment_intent_id" TEXT,
    "customer_org_id" UUID NOT NULL,
    "reseller_id" UUID NOT NULL,
    "amount" DECIMAL(21,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "collected_at" TIMESTAMPTZ(3) NOT NULL,
    "refunded" DECIMAL(21,6) NOT NULL DEFAULT 0,
    CONSTRAINT "reseller_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reseller_payments_customer_fkey" FOREIGN KEY ("customer_org_id") REFERENCES "reseller_attributions"("customer_org_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_payments_amount_check" CHECK ("amount" > 0 AND "refunded" >= 0 AND "refunded" <= "amount")
);
CREATE UNIQUE INDEX "reseller_payments_reference_key" ON "reseller_payments"("reference");
CREATE INDEX "reseller_payments_intent_idx" ON "reseller_payments"("payment_intent_id");

-- The commission ledger: append-only entries; only `state` and `payout_id` move, each move recorded in reseller_events.
CREATE TABLE "reseller_ledger" (
    "id" UUID NOT NULL,
    "reseller_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "customer_year" INTEGER NOT NULL,
    "rate" DECIMAL(5,2) NOT NULL,
    "amount" DECIMAL(21,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "state" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "clears_at" TIMESTAMPTZ(3) NOT NULL,
    "payout_id" UUID,
    "source_key" TEXT NOT NULL,
    CONSTRAINT "reseller_ledger_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reseller_ledger_reseller_fkey" FOREIGN KEY ("reseller_id") REFERENCES "resellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_ledger_payment_fkey" FOREIGN KEY ("payment_id") REFERENCES "reseller_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_ledger_kind_check" CHECK ("kind" IN ('COMMISSION', 'REVERSAL', 'CLAWBACK') AND (("kind" = 'COMMISSION') = ("amount" >= 0))),
    CONSTRAINT "reseller_ledger_state_check" CHECK ("state" IN ('ACCRUED', 'PAYABLE', 'PAID') AND (("state" = 'PAID') = ("payout_id" IS NOT NULL)))
);
-- One movement per Stripe event: a replay adds nothing.
CREATE UNIQUE INDEX "reseller_ledger_source_key" ON "reseller_ledger"("source_key");
CREATE INDEX "reseller_ledger_reseller_idx" ON "reseller_ledger"("reseller_id", "at", "id");
CREATE INDEX "reseller_ledger_clearing_idx" ON "reseller_ledger"("clears_at") WHERE "state" = 'ACCRUED';

CREATE TABLE "reseller_payouts" (
    "id" UUID NOT NULL,
    "reseller_id" UUID NOT NULL,
    "amount" DECIMAL(21,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "payout_amount" DECIMAL(21,6),
    "payout_currency" CHAR(3),
    "fx_rate" DECIMAL(18,6),
    "fx_date" DATE,
    "transfer_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMPTZ(3),
    CONSTRAINT "reseller_payouts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reseller_payouts_reseller_fkey" FOREIGN KEY ("reseller_id") REFERENCES "resellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_payouts_status_check" CHECK ("status" IN ('PENDING', 'PAID', 'FAILED') AND (("status" = 'PAID') = ("transfer_id" IS NOT NULL))),
    CONSTRAINT "reseller_payouts_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "reseller_payouts_fx_check" CHECK (("fx_rate" IS NULL) = ("fx_date" IS NULL))
);
CREATE INDEX "reseller_payouts_reseller_idx" ON "reseller_payouts"("reseller_id", "requested_at", "id");
-- At most one payout in flight per reseller and currency.
CREATE UNIQUE INDEX "reseller_payouts_pending_key" ON "reseller_payouts"("reseller_id", "currency") WHERE "status" = 'PENDING';
ALTER TABLE "reseller_ledger" ADD CONSTRAINT "reseller_ledger_payout_fkey" FOREIGN KEY ("payout_id") REFERENCES "reseller_payouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "reseller_agreement_acceptances" (
    "id" UUID NOT NULL,
    "reseller_id" UUID NOT NULL,
    "terms_version" INTEGER NOT NULL,
    "locale" TEXT NOT NULL,
    "text_sha256" CHAR(64) NOT NULL,
    "accepted_by" UUID NOT NULL,
    "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reseller_agreement_acceptances_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reseller_agreement_acceptances_reseller_fkey" FOREIGN KEY ("reseller_id") REFERENCES "resellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_agreement_acceptances_terms_fkey" FOREIGN KEY ("terms_version") REFERENCES "reseller_program_terms"("version") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_agreement_acceptances_locale_check" CHECK ("locale" IN ('en', 'de', 'fr', 'ja') AND "text_sha256" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "reseller_agreement_acceptances_once_key" ON "reseller_agreement_acceptances"("reseller_id", "terms_version");

-- The program's own trail: every admin action, ledger movement, payout and fraud-review flag.
CREATE TABLE "reseller_events" (
    "id" UUID NOT NULL,
    "reseller_id" UUID,
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "flag" TEXT,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "reviewed_at" TIMESTAMPTZ(3),
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reseller_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reseller_events_action_check" CHECK ("action" ~ '^reseller\.[a-z_.]+$'),
    CONSTRAINT "reseller_events_flag_check" CHECK ("flag" IS NULL OR "flag" IN ('SELF_DEALING', 'SECOND_CODE', 'INVALID_CODE', 'REGISTERED_ELSEWHERE', 'UNMATCHED_REFUND'))
);
CREATE INDEX "reseller_events_reseller_idx" ON "reseller_events"("reseller_id", "at", "id");
CREATE INDEX "reseller_events_flags_idx" ON "reseller_events"("at", "id") WHERE "flag" IS NOT NULL;

-- Row-level security: pactlab_billing only (through the functions); nothing for the runtime role.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['reseller_program_terms', 'reseller_applications', 'resellers', 'reseller_members', 'reseller_attributions', 'reseller_deal_registrations',
                           'reseller_payments', 'reseller_ledger', 'reseller_payouts', 'reseller_agreement_acceptances', 'reseller_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO pactlab_billing', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO pactlab_billing USING (true) WITH CHECK (true)', t || '_billing', t);
  END LOOP;
END
$$;
GRANT SELECT (id, email, display_name) ON users TO pactlab_billing;
CREATE POLICY users_billing_reseller ON users FOR SELECT TO pactlab_billing USING (true);
GRANT SELECT (created_at) ON organizations TO pactlab_billing;

-- The program as Kumar set it (2026-10-27). Data, like the price book's first version; never public.
INSERT INTO reseller_program_terms (version, rates, discount_percent, discount_months, clearance_days, registration_days, payout_minimum)
VALUES (1, ARRAY[15, 10, 5]::numeric[], 10, 12, 30, 90, '{"USD": "100", "GBP": "100", "EUR": "100", "JPY": "15000", "INR": "8000", "AUD": "150", "CAD": "150"}');

-- ---------------------------------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------------------------------

CREATE FUNCTION app_reseller_event(p_reseller uuid, p_actor uuid, p_action text, p_target text, p_flag text DEFAULT NULL, p_detail jsonb DEFAULT '{}')
  RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ INSERT INTO reseller_events (id, reseller_id, actor_user_id, action, target, flag, detail) VALUES (uuidv7(), p_reseller, p_actor, p_action, p_target, p_flag, coalesce(p_detail, '{}')) $$;

CREATE FUNCTION app_reseller_terms(p_version integer)
  RETURNS TABLE (version integer, rates text[], discount_percent text, discount_months integer, clearance_days integer, registration_days integer, payout_minimum jsonb, stripe_promotion_code_id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT t.version, (SELECT array_agg(r::text ORDER BY o) FROM unnest(t.rates) WITH ORDINALITY u(r, o)), t.discount_percent::text, t.discount_months, t.clearance_days,
           t.registration_days, t.payout_minimum, t.stripe_promotion_code_id
      FROM reseller_program_terms t
     WHERE (p_version IS NULL AND t.effective_from <= now()) OR t.version = p_version
     ORDER BY t.version DESC LIMIT 1
  $$;

CREATE FUNCTION app_reseller_terms_set_promotion(p_version integer, p_promotion text) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ UPDATE reseller_program_terms SET stripe_promotion_code_id = p_promotion WHERE version = p_version AND stripe_promotion_code_id IS NULL $$;

-- The public application (Part 4). No row when rate limited (3 an address and 10 a client per day).
CREATE FUNCTION app_reseller_apply(p_firm text, p_contact text, p_email text, p_website text, p_type text, p_country text, p_language text, p_payout_country text, p_message text, p_ip_hash text)
  RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_email text := lower(btrim(p_email));
  v_id uuid := uuidv7();
BEGIN
  IF (SELECT count(*) FROM reseller_applications a WHERE a.email = v_email AND a.created_at > now() - interval '1 day') >= 3
     OR (SELECT count(*) FROM reseller_applications a WHERE a.ip_hash = p_ip_hash AND a.created_at > now() - interval '1 day') >= 10 THEN
    RETURN NULL;
  END IF;
  INSERT INTO reseller_applications (id, firm_name, contact_name, email, website, partner_type, country, language, payout_country, message, ip_hash)
  VALUES (v_id, btrim(p_firm), btrim(p_contact), v_email, nullif(btrim(coalesce(p_website, '')), ''), p_type, upper(p_country), p_language, upper(p_payout_country), coalesce(p_message, ''), p_ip_hash);
  PERFORM app_reseller_event(NULL, NULL, 'reseller.applied', v_id::text);
  RETURN v_id;
END
$$;

CREATE FUNCTION app_reseller_applications_page(p_actor uuid, p_status text, p_country text, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, firm_name text, contact_name text, email text, website text, partner_type text, country text, language text, payout_country text, message text,
                 status text, decision_note text, decided_at timestamptz, created_at timestamptz, reseller_id uuid, code text, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT a.id, a.firm_name, a.contact_name, a.email, a.website, a.partner_type, a.country::text, a.language, a.payout_country::text, a.message, a.status, a.decision_note,
           a.decided_at, a.created_at, r.id, r.code, count(*) OVER ()
      FROM reseller_applications a LEFT JOIN resellers r ON r.application_id = a.id
     WHERE (p_status IS NULL OR a.status = p_status) AND (p_country IS NULL OR a.country = p_country)
       AND (p_after_at IS NULL OR (a.created_at, a.id) < (p_after_at, p_after_id))
     ORDER BY a.created_at DESC, a.id DESC LIMIT p_limit;
END
$$;

-- Approve (issues the code, the portal access link and the agreement's terms), reject or ask for more.
-- No code exists before approval.
CREATE FUNCTION app_reseller_application_decide(p_actor uuid, p_id uuid, p_decision text, p_note text, p_code text, p_token_hash text, p_payout_currency text)
  RETURNS TABLE (reseller_id uuid, email text, contact_name text, language text, status text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE
  v_app reseller_applications%ROWTYPE;
  v_reseller uuid;
  v_terms integer;
BEGIN
  PERFORM app_ops_require(p_actor);
  SELECT * INTO v_app FROM reseller_applications a WHERE a.id = p_id FOR UPDATE;
  IF NOT FOUND OR v_app.status IN ('APPROVED', 'REJECTED') THEN RETURN; END IF;
  IF p_decision = 'APPROVE' THEN
    SELECT t.version INTO v_terms FROM reseller_program_terms t WHERE t.effective_from <= now() ORDER BY t.version DESC LIMIT 1;
    v_reseller := uuidv7();
    INSERT INTO resellers (id, application_id, name, code, terms_version, country, language, payout_currency, access_token_hash, access_expires_at)
    VALUES (v_reseller, v_app.id, v_app.firm_name, p_code, v_terms, v_app.country, v_app.language, upper(p_payout_currency), p_token_hash, now() + interval '14 days');
    UPDATE reseller_applications SET status = 'APPROVED', decision_note = p_note, decided_by = p_actor, decided_at = now() WHERE id = v_app.id;
  ELSIF p_decision = 'REJECT' THEN
    UPDATE reseller_applications SET status = 'REJECTED', decision_note = p_note, decided_by = p_actor, decided_at = now() WHERE id = v_app.id;
  ELSIF p_decision = 'REQUEST_INFO' THEN
    UPDATE reseller_applications SET status = 'NEEDS_INFO', decision_note = p_note, decided_by = p_actor, decided_at = now() WHERE id = v_app.id;
  ELSE
    RAISE EXCEPTION 'unknown decision' USING ERRCODE = '22023';
  END IF;
  PERFORM app_reseller_event(v_reseller, p_actor, 'reseller.application_' || lower(p_decision), v_app.id::text);
  RETURN QUERY SELECT v_reseller, v_app.email, v_app.contact_name, v_app.language,
    CASE p_decision WHEN 'APPROVE' THEN 'APPROVED' WHEN 'REJECT' THEN 'REJECTED' ELSE 'NEEDS_INFO' END;
END
$$;

-- Portal access: the signed-in person whose address the application named claims the reseller once.
CREATE FUNCTION app_reseller_claim(p_token_hash text, p_user uuid) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_reseller resellers%ROWTYPE;
BEGIN
  SELECT r.* INTO v_reseller FROM resellers r WHERE r.access_token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND OR v_reseller.access_expires_at <= now()
     OR NOT EXISTS (SELECT 1 FROM users u JOIN reseller_applications a ON a.id = v_reseller.application_id WHERE u.id = p_user AND lower(u.email) = a.email) THEN
    RETURN NULL;
  END IF;
  INSERT INTO reseller_members (reseller_id, user_id) VALUES (v_reseller.id, p_user) ON CONFLICT DO NOTHING;
  UPDATE resellers SET access_token_hash = NULL, access_expires_at = NULL WHERE id = v_reseller.id;
  PERFORM app_reseller_event(v_reseller.id, p_user, 'reseller.portal_claimed', p_user::text);
  RETURN v_reseller.id;
END
$$;

-- The reseller a signed-in person belongs to (their portal), or none.
CREATE FUNCTION app_reseller_of_user(p_user uuid)
  RETURNS TABLE (id uuid, name text, code text, code_status text, tier text, equity_grant jsonb, standing text, terms_version integer, country text, language text,
                 payout_currency text, connect_account_id text, connect_ready boolean, agreed_version integer, agreed_locale text, agreed_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT r.id, r.name, r.code, r.code_status, r.tier, r.equity_grant, r.standing, r.terms_version, r.country::text, r.language, r.payout_currency::text, r.connect_account_id,
           r.connect_ready, acc.terms_version, acc.locale, acc.accepted_at
      FROM reseller_members m JOIN resellers r ON r.id = m.reseller_id
      LEFT JOIN LATERAL (SELECT x.terms_version, x.locale, x.accepted_at FROM reseller_agreement_acceptances x WHERE x.reseller_id = r.id ORDER BY x.accepted_at DESC LIMIT 1) acc ON true
     WHERE m.user_id = p_user
     ORDER BY m.created_at LIMIT 1
  $$;

CREATE FUNCTION app_reseller_accept(p_user uuid, p_reseller uuid, p_version integer, p_locale text, p_sha text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM reseller_members m JOIN resellers r ON r.id = m.reseller_id WHERE m.user_id = p_user AND m.reseller_id = p_reseller AND r.terms_version = p_version) THEN
    RETURN false;
  END IF;
  INSERT INTO reseller_agreement_acceptances (id, reseller_id, terms_version, locale, text_sha256, accepted_by)
  VALUES (uuidv7(), p_reseller, p_version, p_locale, p_sha, p_user) ON CONFLICT (reseller_id, terms_version) DO NOTHING;
  PERFORM app_reseller_event(p_reseller, p_user, 'reseller.agreement_accepted', p_version::text, NULL, jsonb_build_object('locale', p_locale, 'sha256', p_sha));
  RETURN true;
END
$$;

-- Everything attribution needs to decide, as one record (the decision itself is TypeScript, ADR 0071).
CREATE FUNCTION app_reseller_tag_context(p_customer uuid, p_code text)
  RETURNS TABLE (existing_reseller uuid, existing_source text, code_reseller uuid, code_valid boolean, customer_created_at timestamptz, owner_user_ids uuid[], owner_domains text[],
                 registrations jsonb, principals jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    WITH owners AS (
      SELECT m.user_id, lower(split_part(u.email, '@', 2)) AS domain FROM organization_memberships m JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = p_customer AND m.status = 'ACTIVE' AND m.role IN ('ORG_OWNER', 'ORG_ADMIN')
    ), coded AS (
      SELECT r.id, (r.code_status = 'ACTIVE' AND r.standing = 'ACTIVE') AS valid FROM resellers r WHERE p_code IS NOT NULL AND r.code = upper(btrim(p_code))
    ), regs AS (
      SELECT g.* FROM reseller_deal_registrations g WHERE g.status = 'APPROVED' AND g.prospect_domain IN (SELECT domain FROM owners)
    ), involved AS (
      SELECT id FROM coded UNION SELECT reseller_id FROM regs
    )
    SELECT a.reseller_id, a.source, (SELECT id FROM coded), (SELECT valid FROM coded), o.created_at,
           coalesce((SELECT array_agg(user_id) FROM owners), ARRAY[]::uuid[]), coalesce((SELECT array_agg(DISTINCT domain) FROM owners), ARRAY[]::text[]),
           coalesce((SELECT jsonb_agg(jsonb_build_object('id', g.id, 'resellerId', g.reseller_id, 'status', g.status, 'prospectDomain', g.prospect_domain, 'approvedAt', g.decided_at, 'expiresAt', g.expires_at)) FROM regs g), '[]'),
           coalesce((SELECT jsonb_agg(jsonb_build_object('resellerId', i.id,
              'userIds', coalesce((SELECT jsonb_agg(mm.user_id) FROM reseller_members mm WHERE mm.reseller_id = i.id), '[]'),
              'organizationIds', coalesce((SELECT jsonb_agg(DISTINCT om.organization_id) FROM reseller_members mm JOIN organization_memberships om ON om.user_id = mm.user_id AND om.status = 'ACTIVE' AND om.role IN ('ORG_OWNER', 'ORG_ADMIN') WHERE mm.reseller_id = i.id), '[]')))
              FROM involved i), '[]')
      FROM organizations o LEFT JOIN reseller_attributions a ON a.customer_org_id = o.id
     WHERE o.id = p_customer
  $$;

-- The first valid tag wins and locks; a second call never re-tags.
CREATE FUNCTION app_reseller_tag(p_customer uuid, p_reseller uuid, p_source text, p_registration uuid, p_self_dealing boolean, p_actor uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_terms integer;
  v_inserted boolean;
BEGIN
  SELECT r.terms_version INTO v_terms FROM resellers r WHERE r.id = p_reseller;
  INSERT INTO reseller_attributions (customer_org_id, reseller_id, source, registration_id, terms_version, self_dealing)
  VALUES (p_customer, p_reseller, p_source, p_registration, v_terms, p_self_dealing) ON CONFLICT (customer_org_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted THEN
    PERFORM app_reseller_event(p_reseller, p_actor, 'reseller.customer_tagged', p_customer::text, CASE WHEN p_self_dealing THEN 'SELF_DEALING' END, jsonb_build_object('source', p_source));
  END IF;
  RETURN v_inserted;
END
$$;

CREATE FUNCTION app_reseller_flag(p_reseller uuid, p_actor uuid, p_flag text, p_target text, p_detail jsonb) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ SELECT app_reseller_event(p_reseller, p_actor, 'reseller.flagged', p_target, p_flag, p_detail) $$;

-- The organization's tag, for checkout (the discount) and for its billing page.
CREATE FUNCTION app_reseller_attribution_of(p_customer uuid)
  RETURNS TABLE (reseller_id uuid, reseller_name text, source text, self_dealing boolean, first_collected_at timestamptz, terms_version integer, standing text, standing_changed_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT a.reseller_id, r.name, a.source, a.self_dealing, a.first_collected_at, a.terms_version, r.standing, r.standing_changed_at
      FROM reseller_attributions a JOIN resellers r ON r.id = a.reseller_id WHERE a.customer_org_id = p_customer
  $$;

-- Record what Stripe collected from a tagged customer, once per reference. Null when untagged or a replay.
CREATE FUNCTION app_reseller_payment_record(p_customer uuid, p_reference text, p_intent text, p_amount numeric, p_currency text, p_at timestamptz)
  RETURNS TABLE (payment_id uuid, reseller_id uuid, first_collected_at timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE
  v_attr reseller_attributions%ROWTYPE;
  v_id uuid := uuidv7();
BEGIN
  SELECT * INTO v_attr FROM reseller_attributions a WHERE a.customer_org_id = p_customer FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO reseller_payments (id, reference, payment_intent_id, customer_org_id, reseller_id, amount, currency, collected_at)
  VALUES (v_id, p_reference, p_intent, p_customer, v_attr.reseller_id, p_amount, upper(p_currency), p_at) ON CONFLICT (reference) DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_attr.first_collected_at IS NULL OR p_at < v_attr.first_collected_at THEN
    UPDATE reseller_attributions SET first_collected_at = p_at WHERE customer_org_id = p_customer;
  END IF;
  RETURN QUERY SELECT v_id, v_attr.reseller_id, coalesce(least(v_attr.first_collected_at, p_at), p_at);
END
$$;

-- A refund's cumulative total against a payment; returns the delta (nothing when nothing new).
CREATE FUNCTION app_reseller_refund_record(p_intent text, p_refunded numeric)
  RETURNS TABLE (payment_id uuid, reseller_id uuid, delta text, currency text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE
  v_payment reseller_payments%ROWTYPE;
BEGIN
  SELECT * INTO v_payment FROM reseller_payments p WHERE p.payment_intent_id = p_intent ORDER BY p.collected_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR least(p_refunded, v_payment.amount) <= v_payment.refunded THEN RETURN; END IF;
  UPDATE reseller_payments SET refunded = least(p_refunded, amount) WHERE id = v_payment.id;
  RETURN QUERY SELECT v_payment.id, v_payment.reseller_id, (least(p_refunded, v_payment.amount) - v_payment.refunded)::text, v_payment.currency::text;
END
$$;

CREATE FUNCTION app_reseller_ledger_add(p_reseller uuid, p_payment uuid, p_kind text, p_year integer, p_rate numeric, p_amount numeric, p_currency text, p_state text,
                                        p_at timestamptz, p_clears timestamptz, p_source_key text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid := uuidv7();
BEGIN
  INSERT INTO reseller_ledger (id, reseller_id, payment_id, kind, customer_year, rate, amount, currency, state, at, clears_at, source_key)
  VALUES (v_id, p_reseller, p_payment, p_kind, p_year, p_rate, p_amount, upper(p_currency), p_state, p_at, p_clears, p_source_key) ON CONFLICT (source_key) DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM app_reseller_event(p_reseller, NULL, 'reseller.ledger_' || lower(p_kind), v_id::text, NULL, jsonb_build_object('state', p_state, 'amount', p_amount::text, 'currency', upper(p_currency)));
  RETURN true;
END
$$;

-- Ledger rows for a payment (to reverse), and for a reseller (balances and the statement: whole set, never listed raw).
CREATE FUNCTION app_reseller_ledger(p_reseller uuid, p_payment uuid)
  RETURNS TABLE (id uuid, kind text, payment_id uuid, customer_org_id uuid, customer_name text, customer_year integer, rate text, amount text, currency text, state text,
                 at timestamptz, clears_at timestamptz, payout_id uuid, charge text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT l.id, l.kind, l.payment_id, p.customer_org_id, o.name, l.customer_year, trim_scale(l.rate)::text, l.amount::text, l.currency::text, l.state, l.at, l.clears_at, l.payout_id, p.amount::text
      FROM reseller_ledger l JOIN reseller_payments p ON p.id = l.payment_id JOIN organizations o ON o.id = p.customer_org_id
     WHERE l.reseller_id = p_reseller AND (p_payment IS NULL OR l.payment_id = p_payment)
     ORDER BY l.at, l.id
  $$;

-- Move commissions whose payment cleared its refund-risk window to payable; each move recorded.
CREATE FUNCTION app_reseller_clear(p_now timestamptz) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_count integer := 0;
  v_row record;
BEGIN
  FOR v_row IN UPDATE reseller_ledger SET state = 'PAYABLE' WHERE state = 'ACCRUED' AND clears_at <= p_now RETURNING id, reseller_id LOOP
    PERFORM app_reseller_event(v_row.reseller_id, NULL, 'reseller.ledger_cleared', v_row.id::text);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END
$$;

CREATE FUNCTION app_reseller_payout_begin(p_user uuid, p_reseller uuid, p_currency text, p_amount numeric, p_entries uuid[]) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid := uuidv7();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM reseller_members m WHERE m.user_id = p_user AND m.reseller_id = p_reseller) THEN RETURN NULL; END IF;
  -- The entries must still be payable, and sum to the amount: what the plan saw is what is paid.
  IF (SELECT coalesce(sum(amount), 0) FROM reseller_ledger WHERE id = ANY (p_entries) AND reseller_id = p_reseller AND state = 'PAYABLE' AND currency = upper(p_currency)) <> p_amount
     OR (SELECT count(*) FROM reseller_ledger WHERE id = ANY (p_entries) AND reseller_id = p_reseller AND state = 'PAYABLE') <> cardinality(p_entries) THEN
    RETURN NULL;
  END IF;
  INSERT INTO reseller_payouts (id, reseller_id, amount, currency, requested_by) VALUES (v_id, p_reseller, p_amount, upper(p_currency), p_user) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM app_reseller_event(p_reseller, p_user, 'reseller.payout_requested', v_id::text, NULL, jsonb_build_object('amount', p_amount::text, 'currency', upper(p_currency)));
  RETURN v_id;
END
$$;

CREATE FUNCTION app_reseller_payout_finish(p_payout uuid, p_entries uuid[], p_transfer text, p_payout_amount numeric, p_payout_currency text, p_rate numeric, p_rate_date date, p_failed boolean)
  RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_payout reseller_payouts%ROWTYPE;
BEGIN
  SELECT * INTO v_payout FROM reseller_payouts WHERE id = p_payout AND status = 'PENDING' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_failed THEN
    UPDATE reseller_payouts SET status = 'FAILED', settled_at = now() WHERE id = p_payout;
    PERFORM app_reseller_event(v_payout.reseller_id, NULL, 'reseller.payout_failed', p_payout::text);
    RETURN true;
  END IF;
  UPDATE reseller_payouts SET status = 'PAID', transfer_id = p_transfer, payout_amount = p_payout_amount, payout_currency = upper(p_payout_currency), fx_rate = p_rate, fx_date = p_rate_date, settled_at = now()
   WHERE id = p_payout;
  UPDATE reseller_ledger SET state = 'PAID', payout_id = p_payout WHERE id = ANY (p_entries) AND reseller_id = v_payout.reseller_id AND state = 'PAYABLE';
  PERFORM app_reseller_event(v_payout.reseller_id, NULL, 'reseller.payout_paid', p_payout::text, NULL,
    jsonb_build_object('amount', v_payout.amount::text, 'currency', v_payout.currency, 'payoutAmount', p_payout_amount::text, 'payoutCurrency', upper(p_payout_currency), 'rate', p_rate::text, 'rateDate', p_rate_date));
  RETURN true;
END
$$;

CREATE FUNCTION app_reseller_payouts(p_reseller uuid)
  RETURNS TABLE (id uuid, amount text, currency text, payout_amount text, payout_currency text, fx_rate text, fx_date date, status text, requested_at timestamptz, settled_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT p.id, p.amount::text, p.currency::text, p.payout_amount::text, p.payout_currency::text, trim_scale(p.fx_rate)::text, p.fx_date, p.status, p.requested_at, p.settled_at
      FROM reseller_payouts p WHERE p.reseller_id = p_reseller ORDER BY p.requested_at DESC, p.id DESC LIMIT 200
  $$;

-- A reseller's tagged customers: commerce metadata only (name, when tagged, first payment, totals).
CREATE FUNCTION app_reseller_customers_page(p_reseller uuid, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (customer_org_id uuid, name text, source text, self_dealing boolean, tagged_at timestamptz, first_collected_at timestamptz, collected jsonb, total bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT a.customer_org_id, o.name, a.source, a.self_dealing, a.tagged_at, a.first_collected_at,
           coalesce((SELECT jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', x.net::text)) FROM (SELECT p.currency, sum(p.amount - p.refunded) AS net FROM reseller_payments p WHERE p.customer_org_id = a.customer_org_id GROUP BY p.currency) x), '[]'),
           count(*) OVER ()
      FROM reseller_attributions a JOIN organizations o ON o.id = a.customer_org_id
     WHERE a.reseller_id = p_reseller AND (p_after_at IS NULL OR (a.tagged_at, a.customer_org_id) < (p_after_at, p_after_id))
     ORDER BY a.tagged_at DESC, a.customer_org_id DESC LIMIT p_limit
  $$;

CREATE FUNCTION app_reseller_connect_set(p_reseller uuid, p_account text, p_ready boolean) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  UPDATE resellers SET connect_account_id = coalesce(connect_account_id, p_account), connect_ready = p_ready WHERE id = p_reseller;
  PERFORM app_reseller_event(p_reseller, NULL, CASE WHEN p_ready THEN 'reseller.connect_ready' ELSE 'reseller.connect_started' END, p_reseller::text);
END
$$;

-- Deal registration (Part 5): the reseller registers a named prospect; an operator approves or denies.
CREATE FUNCTION app_reseller_registration_create(p_user uuid, p_reseller uuid, p_name text, p_domain text, p_note text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid := uuidv7();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM reseller_members m JOIN resellers r ON r.id = m.reseller_id WHERE m.user_id = p_user AND m.reseller_id = p_reseller AND r.standing = 'ACTIVE') THEN RETURN NULL; END IF;
  INSERT INTO reseller_deal_registrations (id, reseller_id, prospect_name, prospect_domain, note, created_by) VALUES (v_id, p_reseller, btrim(p_name), lower(btrim(p_domain)), coalesce(p_note, ''), p_user);
  PERFORM app_reseller_event(p_reseller, p_user, 'reseller.registration_created', v_id::text);
  RETURN v_id;
END
$$;

CREATE FUNCTION app_reseller_registrations_page(p_actor uuid, p_reseller uuid, p_status text, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, reseller_id uuid, reseller_name text, prospect_name text, prospect_domain text, note text, status text, created_at timestamptz, decided_at timestamptz,
                 expires_at timestamptz, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  -- An operator sees all; a reseller only their own (p_actor null, p_reseller set by the service from their membership).
  IF p_actor IS NOT NULL THEN PERFORM app_ops_require(p_actor); END IF;
  IF p_actor IS NULL AND p_reseller IS NULL THEN RETURN; END IF;
  RETURN QUERY
    SELECT g.id, g.reseller_id, r.name, g.prospect_name, g.prospect_domain, g.note, g.status, g.created_at, g.decided_at, g.expires_at, count(*) OVER ()
      FROM reseller_deal_registrations g JOIN resellers r ON r.id = g.reseller_id
     WHERE (p_reseller IS NULL OR g.reseller_id = p_reseller) AND (p_status IS NULL OR g.status = p_status)
       AND (p_after_at IS NULL OR (g.created_at, g.id) < (p_after_at, p_after_id))
     ORDER BY g.created_at DESC, g.id DESC LIMIT p_limit;
END
$$;

CREATE FUNCTION app_reseller_registration_decide(p_actor uuid, p_id uuid, p_approve boolean, p_days integer) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_reseller uuid;
BEGIN
  PERFORM app_ops_require(p_actor);
  UPDATE reseller_deal_registrations SET status = CASE WHEN p_approve THEN 'APPROVED' ELSE 'DENIED' END, decided_by = p_actor, decided_at = now(),
         expires_at = CASE WHEN p_approve THEN now() + make_interval(days => p_days) END
   WHERE id = p_id AND status = 'PENDING' RETURNING reseller_id INTO v_reseller;
  IF v_reseller IS NULL THEN RETURN false; END IF;
  PERFORM app_reseller_event(v_reseller, p_actor, CASE WHEN p_approve THEN 'reseller.registration_approved' ELSE 'reseller.registration_denied' END, p_id::text);
  RETURN true;
END
$$;

-- Operator: resellers, standing (termination rules), code revocation, reassignment, flags.
CREATE FUNCTION app_reseller_admin_page(p_actor uuid, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, name text, code text, code_status text, tier text, standing text, country text, language text, payout_currency text, connect_ready boolean,
                 customers bigint, created_at timestamptz, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT r.id, r.name, r.code, r.code_status, r.tier, r.standing, r.country::text, r.language, r.payout_currency::text, r.connect_ready,
           (SELECT count(*) FROM reseller_attributions a WHERE a.reseller_id = r.id), r.created_at, count(*) OVER ()
      FROM resellers r WHERE p_after_at IS NULL OR (r.created_at, r.id) < (p_after_at, p_after_id)
     ORDER BY r.created_at DESC, r.id DESC LIMIT p_limit;
END
$$;

CREATE FUNCTION app_reseller_set_standing(p_actor uuid, p_reseller uuid, p_standing text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  UPDATE resellers SET standing = p_standing, standing_changed_at = now(), code_status = CASE WHEN p_standing = 'ACTIVE' THEN code_status ELSE 'REVOKED' END
   WHERE id = p_reseller AND standing <> p_standing;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM app_reseller_event(p_reseller, p_actor, 'reseller.standing_' || lower(p_standing), p_reseller::text);
  RETURN true;
END
$$;

CREATE FUNCTION app_reseller_reassign(p_actor uuid, p_customer uuid, p_to uuid, p_reason text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_from uuid;
BEGIN
  PERFORM app_ops_require(p_actor);
  SELECT reseller_id INTO v_from FROM reseller_attributions WHERE customer_org_id = p_customer FOR UPDATE;
  IF v_from IS NULL OR v_from = p_to OR length(btrim(coalesce(p_reason, ''))) < 3 THEN RETURN false; END IF;
  UPDATE reseller_attributions SET reseller_id = p_to, source = 'REASSIGNED', reassigned_from = v_from, reassign_reason = btrim(p_reason) WHERE customer_org_id = p_customer;
  -- Both resellers see it happen: never a silent re-tag.
  PERFORM app_reseller_event(v_from, p_actor, 'reseller.customer_reassigned_away', p_customer::text, NULL, jsonb_build_object('reason', btrim(p_reason)));
  PERFORM app_reseller_event(p_to, p_actor, 'reseller.customer_reassigned_to', p_customer::text, NULL, jsonb_build_object('reason', btrim(p_reason)));
  RETURN true;
END
$$;

CREATE FUNCTION app_reseller_flags_page(p_actor uuid, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, reseller_id uuid, reseller_name text, flag text, target text, detail jsonb, at timestamptz, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT e.id, e.reseller_id, r.name, e.flag, e.target, e.detail, e.at, count(*) OVER ()
      FROM reseller_events e LEFT JOIN resellers r ON r.id = e.reseller_id
     WHERE e.flag IS NOT NULL AND e.reviewed_at IS NULL AND (p_after_at IS NULL OR (e.at, e.id) < (p_after_at, p_after_id))
     ORDER BY e.at DESC, e.id DESC LIMIT p_limit;
END
$$;

-- What the reseller sees happen to them (reassignments, standing, payouts): their own trail, newest first.
CREATE FUNCTION app_reseller_events_page(p_reseller uuid, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, action text, target text, detail jsonb, at timestamptz, total bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT e.id, e.action, e.target, e.detail - 'sha256', e.at, count(*) OVER () FROM reseller_events e
     WHERE e.reseller_id = p_reseller AND e.flag IS NULL AND (p_after_at IS NULL OR (e.at, e.id) < (p_after_at, p_after_id))
     ORDER BY e.at DESC, e.id DESC LIMIT p_limit
  $$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_reseller_event(uuid, uuid, text, text, text, jsonb)', 'app_reseller_terms(integer)', 'app_reseller_terms_set_promotion(integer, text)',
    'app_reseller_apply(text, text, text, text, text, text, text, text, text, text)',
    'app_reseller_applications_page(uuid, text, text, timestamptz, uuid, integer)', 'app_reseller_application_decide(uuid, uuid, text, text, text, text, text)',
    'app_reseller_claim(text, uuid)', 'app_reseller_of_user(uuid)', 'app_reseller_accept(uuid, uuid, integer, text, text)',
    'app_reseller_tag_context(uuid, text)', 'app_reseller_tag(uuid, uuid, text, uuid, boolean, uuid)', 'app_reseller_flag(uuid, uuid, text, text, jsonb)',
    'app_reseller_attribution_of(uuid)', 'app_reseller_payment_record(uuid, text, text, numeric, text, timestamptz)', 'app_reseller_refund_record(text, numeric)',
    'app_reseller_ledger_add(uuid, uuid, text, integer, numeric, numeric, text, text, timestamptz, timestamptz, text)', 'app_reseller_ledger(uuid, uuid)',
    'app_reseller_clear(timestamptz)', 'app_reseller_payout_begin(uuid, uuid, text, numeric, uuid[])',
    'app_reseller_payout_finish(uuid, uuid[], text, numeric, text, numeric, date, boolean)', 'app_reseller_payouts(uuid)',
    'app_reseller_customers_page(uuid, timestamptz, uuid, integer)', 'app_reseller_connect_set(uuid, text, boolean)',
    'app_reseller_registration_create(uuid, uuid, text, text, text)', 'app_reseller_registrations_page(uuid, uuid, text, timestamptz, uuid, integer)',
    'app_reseller_registration_decide(uuid, uuid, boolean, integer)', 'app_reseller_admin_page(uuid, timestamptz, uuid, integer)',
    'app_reseller_set_standing(uuid, uuid, text)', 'app_reseller_reassign(uuid, uuid, uuid, text)', 'app_reseller_flags_page(uuid, timestamptz, uuid, integer)',
    'app_reseller_events_page(uuid, timestamptz, uuid, integer)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_billing', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    IF fn NOT LIKE 'app_reseller_event(%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
    END IF;
  END LOOP;
END
$$;
