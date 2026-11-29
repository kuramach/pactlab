-- Billing follow-ups (T-087b). Expand-only: two nullable columns on pact_credits, one new function
-- overload, one new function, and four functions replaced with the same signatures so that a voided
-- credit no longer counts as open. Older code keeps calling the three-argument grant, which still works.

-- A one-time purchase remembers the Stripe payment intent that paid for it, so its refund can find it.
ALTER TABLE "pact_credits" ADD COLUMN "stripe_payment_intent_id" TEXT;
-- A refunded purchase's unused credit is voided, never deleted: the row and its audit stay.
ALTER TABLE "pact_credits" ADD COLUMN "voided_at" TIMESTAMPTZ(3);
ALTER TABLE "pact_credits" ADD CONSTRAINT "pact_credits_void_unused" CHECK ("voided_at" IS NULL OR "consumed_at" IS NULL);
-- One checkout's payment intent grants at most one credit.
CREATE UNIQUE INDEX "pact_credits_payment_intent_key" ON "pact_credits"("stripe_payment_intent_id");

-- A purchase, with the payment intent that paid for it (T-087b). The three-argument form stays for older code.
CREATE FUNCTION app_billing_grant_purchase(p_org uuid, p_plan text, p_event_id text, p_payment_intent text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_kind text := (SELECT p.grants FROM billing_plans p WHERE p.key = p_plan AND p.kind = 'ONE_TIME');
BEGIN
  IF v_kind IS NULL OR NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_org) THEN
    RETURN false;
  END IF;
  INSERT INTO pact_credits (id, organization_id, kind, source, stripe_event_id, stripe_payment_intent_id) VALUES (uuidv7(), p_org, v_kind, 'PURCHASE', p_event_id, p_payment_intent)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE billing_accounts SET pending_promo_id = NULL, updated_at = now() WHERE organization_id = p_org;
  PERFORM app_billing_audit(p_org, NULL, 'billing.credit_granted', 'pact_credit', p_plan);
  RETURN true;
END
$$;

-- A fully refunded one-time purchase (charge.refunded): void its credit if it is still unused.
-- VOIDED (now or before: a replay changes nothing), USED (it already paid for a pact, which keeps its
-- live period; audited once for support), or NONE (no credit came from that payment).
CREATE FUNCTION app_billing_void_refunded(p_payment_intent text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_credit pact_credits%ROWTYPE;
BEGIN
  IF p_payment_intent IS NULL THEN
    RETURN 'NONE';
  END IF;
  SELECT * INTO v_credit FROM pact_credits c WHERE c.stripe_payment_intent_id = p_payment_intent AND c.source = 'PURCHASE' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'NONE';
  END IF;
  IF v_credit.voided_at IS NOT NULL THEN
    RETURN 'VOIDED';
  END IF;
  IF v_credit.consumed_at IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM audit_events e WHERE e.organization_id = v_credit.organization_id AND e.action = 'billing.refund_after_use' AND e.target_id = v_credit.id::text) THEN
      PERFORM app_billing_audit(v_credit.organization_id, NULL, 'billing.refund_after_use', 'pact_credit', v_credit.id::text, 'SUCCEEDED', v_credit.consumed_deal_id);
    END IF;
    RETURN 'USED';
  END IF;
  UPDATE pact_credits SET voided_at = now() WHERE id = v_credit.id;
  PERFORM app_billing_audit(v_credit.organization_id, NULL, 'billing.credit_voided', 'pact_credit', v_credit.id::text);
  RETURN 'VOIDED';
END
$$;

-- The same four functions as before, now leaving voided credits out of what is open.
CREATE OR REPLACE FUNCTION app_billing_state(p_org uuid, p_user uuid)
  RETURNS TABLE (stripe_customer_id text, plan_key text, status text, period_start timestamptz, period_end timestamptz, pacts_used integer,
                 pacts_included integer, pilot boolean, credits jsonb, pending_promo text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT a.stripe_customer_id, a.plan_key, coalesce(a.status, 'NONE'), a.period_start, a.period_end, coalesce(a.pacts_used, 0),
           p.pacts_included, coalesce(f.pilot_mode, false),
           coalesce((SELECT jsonb_agg(jsonb_build_object('kind', c.kind, 'source', c.source, 'packs', c.packs) ORDER BY c.granted_at)
                       FROM pact_credits c WHERE c.organization_id = o.id AND c.consumed_at IS NULL AND c.voided_at IS NULL), '[]'::jsonb),
           (SELECT pc.code FROM promo_codes pc WHERE pc.id = a.pending_promo_id)
      FROM organizations o
      LEFT JOIN billing_accounts a ON a.organization_id = o.id
      LEFT JOIN billing_plans p ON p.key = a.plan_key
      LEFT JOIN organization_flags f ON f.organization_id = o.id
     WHERE o.id = p_org
       AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = p_org AND m.user_id = p_user AND m.status = 'ACTIVE')
  $$;

CREATE OR REPLACE FUNCTION app_billing_consume(p_org uuid, p_deal uuid, p_kind text, p_company_type text, p_enforce boolean) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_account billing_accounts%ROWTYPE;
  v_plan billing_plans%ROWTYPE;
  v_credit uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM deals d WHERE d.id = p_deal AND d.organization_id = p_org) THEN
    RAISE EXCEPTION 'no such pact' USING ERRCODE = 'P0002';
  END IF;
  -- Every pact gets its live period (12 months; 6 for a sale), however it is paid for.
  UPDATE deals SET live_until = now() + make_interval(months => CASE WHEN p_kind = 'SELL_SIDE' THEN 6 ELSE 12 END)
   WHERE id = p_deal AND live_until IS NULL;
  IF coalesce((SELECT f.pilot_mode FROM organization_flags f WHERE f.organization_id = p_org), false) THEN
    RETURN 'PILOT';
  END IF;
  SELECT * INTO v_account FROM billing_accounts a WHERE a.organization_id = p_org FOR UPDATE;
  SELECT * INTO v_plan FROM billing_plans p WHERE p.key = v_account.plan_key;
  -- A subscription in good standing covers its kind, within its allowance (NULL: unlimited).
  IF FOUND AND v_account.status = 'ACTIVE' AND v_plan.grants = p_kind AND (v_account.period_end IS NULL OR v_account.period_end > now())
     AND (v_plan.pacts_included IS NULL OR v_account.pacts_used < v_plan.pacts_included) THEN
    UPDATE billing_accounts SET pacts_used = pacts_used + 1, updated_at = now() WHERE organization_id = p_org;
    PERFORM app_billing_audit(p_org, NULL, 'billing.credit_consumed', 'deal', p_deal::text, 'SUCCEEDED', p_deal);
    RETURN 'ALLOWANCE';
  END IF;
  -- Otherwise an unused, unvoided credit of this kind, for this pack (or any pack). Oldest first.
  SELECT c.id INTO v_credit FROM pact_credits c
   WHERE c.organization_id = p_org AND c.kind = p_kind AND c.consumed_at IS NULL AND c.voided_at IS NULL
     AND (cardinality(c.packs) = 0 OR p_company_type = ANY (c.packs))
   ORDER BY c.granted_at LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF v_credit IS NOT NULL THEN
    UPDATE pact_credits SET consumed_deal_id = p_deal, consumed_at = now() WHERE id = v_credit;
    PERFORM app_billing_audit(p_org, NULL, 'billing.credit_consumed', 'deal', p_deal::text, 'SUCCEEDED', p_deal);
    RETURN 'CREDIT';
  END IF;
  IF NOT p_enforce THEN
    RETURN 'FREE';
  END IF;
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION app_billing_admin_accounts(p_actor uuid)
  RETURNS TABLE (organization_id uuid, plan_key text, status text, period_end timestamptz, pacts_used integer, open_credits integer, stripe_customer_id text, subscription_id text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT o.id, a.plan_key, coalesce(a.status, 'NONE'), a.period_end, coalesce(a.pacts_used, 0),
           (SELECT count(*)::int FROM pact_credits c WHERE c.organization_id = o.id AND c.consumed_at IS NULL AND c.voided_at IS NULL),
           a.stripe_customer_id, a.subscription_id
      FROM organizations o LEFT JOIN billing_accounts a ON a.organization_id = o.id;
END
$$;

CREATE OR REPLACE FUNCTION app_billing_admin_accounts_for(p_actor uuid, p_orgs uuid[])
  RETURNS TABLE (organization_id uuid, plan_key text, status text, period_end timestamptz, pacts_used integer, open_credits integer, stripe_customer_id text, subscription_id text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  IF cardinality(p_orgs) > 100 THEN RAISE EXCEPTION 'at most 100 organizations' USING ERRCODE = '22023'; END IF;
  RETURN QUERY
    SELECT o.id, a.plan_key, coalesce(a.status, 'NONE'), a.period_end, coalesce(a.pacts_used, 0),
           (SELECT count(*)::int FROM pact_credits c WHERE c.organization_id = o.id AND c.consumed_at IS NULL AND c.voided_at IS NULL),
           a.stripe_customer_id, a.subscription_id
      FROM organizations o LEFT JOIN billing_accounts a ON a.organization_id = o.id
     WHERE o.id = ANY (p_orgs);
END
$$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['app_billing_grant_purchase(uuid, text, text, text)', 'app_billing_void_refunded(text)'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_billing', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
  END LOOP;
END
$$;
