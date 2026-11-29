-- A refunded quote purchase voids its promo redemption (T-177c, following T-087b). Expand-only: two
-- nullable columns on pact_quotes, a unique index, a four-argument consume (the three-argument form stays
-- for older code), one new function, the consumed check loosened for voided quotes, and the quote guard replaced so a consumed quote may move once to
-- VOIDED. A voided redemption no longer counts against the code's caps or in its reporting.
--
-- Rollback: drop app_pricing_quote_void_refunded(text) and app_pricing_quote_consume(uuid, uuid, uuid, text),
-- restore app_pact_quote_guard() and the pact_quotes_consumed check from 20270120000000_pricing_storage (after
-- moving any refund-VOIDED quote's consumed_at aside), then drop pact_quotes_voided, the index and both columns.

-- The Stripe payment intent that paid for the quote, so its refund can find it.
ALTER TABLE "pact_quotes" ADD COLUMN "stripe_payment_intent_id" TEXT;
-- When a refund voided the purchase: the row, its lines and its audit stay.
ALTER TABLE "pact_quotes" ADD COLUMN "voided_at" TIMESTAMPTZ(3);
ALTER TABLE "pact_quotes" ADD CONSTRAINT "pact_quotes_voided" CHECK ("voided_at" IS NULL OR ("status" = 'VOIDED' AND "consumed_at" IS NOT NULL AND "deal_id" IS NOT NULL));
-- A refunded quote keeps when it was consumed: consumed_at is now set on CONSUMED and on refund-VOIDED quotes.
ALTER TABLE "pact_quotes" DROP CONSTRAINT "pact_quotes_consumed";
ALTER TABLE "pact_quotes" ADD CONSTRAINT "pact_quotes_consumed" CHECK (
  ("status" <> 'CONSUMED' OR ("consumed_at" IS NOT NULL AND "deal_id" IS NOT NULL))
  AND ("consumed_at" IS NULL OR "status" = 'CONSUMED' OR "voided_at" IS NOT NULL));
-- One payment pays for at most one quote.
CREATE UNIQUE INDEX "pact_quotes_payment_intent_key" ON "pact_quotes"("stripe_payment_intent_id");

-- Lines never change. A quote moves forward only: OPEN to CONSUMED, EXPIRED or VOIDED; CONSUMED to VOIDED
-- once, by a refund (voided_at set). Its pact and consumed time are set once; its payment intent once, on a
-- consumed quote.
CREATE OR REPLACE FUNCTION app_pact_quote_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF TG_TABLE_NAME = 'pact_quote_lines' THEN
    IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM pact_quotes q WHERE q.id = NEW.quote_id AND q.status <> 'OPEN') THEN
      RAISE EXCEPTION 'QUOTE_FROZEN' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'QUOTE_FROZEN' USING ERRCODE = 'P0001'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'QUOTE_FROZEN' USING ERRCODE = 'P0001'; END IF;
  IF NOT (
       (OLD.status = 'OPEN' AND NEW.status IN ('OPEN', 'CONSUMED', 'EXPIRED', 'VOIDED') AND NEW.voided_at IS NULL)
    OR (OLD.status = 'CONSUMED' AND NEW.status = 'CONSUMED' AND NEW.voided_at IS NULL)
    OR (OLD.status = 'CONSUMED' AND NEW.status = 'VOIDED' AND NEW.voided_at IS NOT NULL)
  )
     OR (OLD.deal_id IS NOT NULL AND NEW.deal_id IS DISTINCT FROM OLD.deal_id)
     OR (OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at)
     OR (NEW.stripe_payment_intent_id IS DISTINCT FROM OLD.stripe_payment_intent_id
         AND (OLD.stripe_payment_intent_id IS NOT NULL OR NEW.status <> 'CONSUMED'))
     OR (to_jsonb(NEW) - 'status' - 'deal_id' - 'consumed_at' - 'stripe_payment_intent_id' - 'voided_at')
        <> (to_jsonb(OLD) - 'status' - 'deal_id' - 'consumed_at' - 'stripe_payment_intent_id' - 'voided_at') THEN
    RAISE EXCEPTION 'QUOTE_FROZEN' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$;

-- The pact is bought on this quote, paid by this payment intent: as the three-argument form, and the
-- payment intent recorded on the quote so a refund can void it.
CREATE FUNCTION app_pricing_quote_consume(p_org uuid, p_id uuid, p_deal uuid, p_payment_intent text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_result text;
BEGIN
  v_result := app_pricing_quote_consume(p_org, p_id, p_deal);
  IF v_result = 'CONSUMED' AND p_payment_intent IS NOT NULL THEN
    UPDATE pact_quotes SET stripe_payment_intent_id = p_payment_intent WHERE id = p_id AND stripe_payment_intent_id IS NULL;
  END IF;
  RETURN v_result;
END
$$;

-- A fully refunded quote purchase (charge.refunded): the quote becomes VOIDED and its promo redemption is
-- voided, so the code's caps and reporting no longer count it. The pact it paid for keeps its live period
-- (T-087b). VOIDED (now or before: a replay changes nothing) or NONE (no quote was paid by that payment).
CREATE FUNCTION app_pricing_quote_void_refunded(p_payment_intent text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  q pact_quotes%ROWTYPE;
  v_redemption uuid;
BEGIN
  IF p_payment_intent IS NULL THEN
    RETURN 'NONE';
  END IF;
  SELECT * INTO q FROM pact_quotes x WHERE x.stripe_payment_intent_id = p_payment_intent FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'NONE';
  END IF;
  IF q.status = 'VOIDED' THEN
    RETURN 'VOIDED';
  END IF;
  UPDATE pact_quotes SET status = 'VOIDED', voided_at = now() WHERE id = q.id;
  PERFORM app_billing_audit(q.organization_id, NULL, 'pricing.quote_voided', 'pact_quote', q.id::text, 'SUCCEEDED', q.deal_id);
  UPDATE pricing_promo_redemptions SET voided_at = now() WHERE quote_id = q.id AND voided_at IS NULL RETURNING id INTO v_redemption;
  IF v_redemption IS NOT NULL THEN
    PERFORM app_billing_audit(q.organization_id, NULL, 'pricing.promo_redemption_voided', 'pricing_promo_redemption', v_redemption::text, 'SUCCEEDED', q.deal_id);
  END IF;
  RETURN 'VOIDED';
END
$$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['app_pricing_quote_consume(uuid, uuid, uuid, text)', 'app_pricing_quote_void_refunded(text)'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_billing', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
  END LOOP;
END
$$;
