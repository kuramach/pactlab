-- Team and Firm as a volume discount on the per-pact formula (T-215, ADR 0025 addendum "T-215"). Each price
-- book version carries its plans: percent off the fixed fee and off the size fee, the yearly commitment in
-- pacts, and its prepayment, in the book's own currency. Expand-only: one table, two functions replaced with
-- the same signatures, and the standard plans (Team 20% off, 10 pacts; Firm 30% off, 30 pacts; each prepaid at
-- the commitment × the discounted fixed fee) filled in once on every market's live version. As T-195 filled in
-- the market, the guard is lifted for that one insert: plans change no single-pact price, so every quote already
-- made on a live version still re-shows as it was. From here on a version's plans are frozen with it.
--
-- Rollback: restore app_pricing_book_json and app_pricing_draft_save from 20270205000000_market_price_books;
-- drop price_book_plans (with its trigger). Single-pact quotes are unaffected either way.

CREATE TABLE "price_book_plans" (
  "version_id" UUID NOT NULL,
  "plan" TEXT NOT NULL,
  "fixed_discount_pct" DECIMAL(5,2) NOT NULL,
  "variable_discount_pct" DECIMAL(5,2) NOT NULL,
  "included_pacts" INTEGER NOT NULL,
  "prepaid_amount" DECIMAL(21,6) NOT NULL,
  CONSTRAINT "price_book_plans_pkey" PRIMARY KEY ("version_id", "plan"),
  CONSTRAINT "price_book_plans_plan" CHECK ("plan" IN ('TEAM', 'FIRM')),
  CONSTRAINT "price_book_plans_fixed_pct" CHECK ("fixed_discount_pct" >= 0 AND "fixed_discount_pct" < 100),
  CONSTRAINT "price_book_plans_variable_pct" CHECK ("variable_discount_pct" >= 0 AND "variable_discount_pct" < 100),
  CONSTRAINT "price_book_plans_included" CHECK ("included_pacts" BETWEEN 1 AND 1000),
  CONSTRAINT "price_book_plans_prepaid" CHECK ("prepaid_amount" >= 0)
);
ALTER TABLE "price_book_plans" ADD CONSTRAINT "price_book_plans_version_fkey" FOREIGN KEY ("version_id") REFERENCES "price_book_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A published version's plans never change, as its bands never do (the bands' guard reads version_id).
CREATE TRIGGER price_book_plans_guard BEFORE INSERT OR UPDATE OR DELETE ON price_book_plans FOR EACH ROW EXECUTE FUNCTION app_price_book_band_guard();

ALTER TABLE price_book_plans ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON price_book_plans TO pactlab_billing;
CREATE POLICY price_book_plans_billing ON price_book_plans FOR ALL TO pactlab_billing USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION app_pricing_book_json(p_id uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT jsonb_build_object(
             'id', v.id, 'market', v.market, 'currency', v.currency, 'version', v.version, 'status', v.status, 'effectiveFrom', v.effective_from,
             'fixedFee', v.fixed_fee::text, 'variableCap', v.variable_cap::text, 'pilotFlat', v.pilot_flat::text, 'rounding', v.rounding::text,
             'baseIncludes', jsonb_build_object('documents', v.base_documents, 'aiBudget', v.base_ai_budget::text),
             'bands', coalesce((SELECT jsonb_agg(jsonb_build_object('upTo', b.up_to::text, 'bps', b.bps::text,
                                                                   'includes', jsonb_build_object('documents', b.documents, 'aiBudget', b.ai_budget::text)) ORDER BY b.position)
                                  FROM price_book_bands b WHERE b.version_id = v.id), '[]'::jsonb),
             'plans', coalesce((SELECT jsonb_agg(jsonb_build_object('plan', p.plan, 'fixedDiscountPct', p.fixed_discount_pct::text,
                                                                   'variableDiscountPct', p.variable_discount_pct::text, 'includedPacts', p.included_pacts,
                                                                   'prepaidAmount', p.prepaid_amount::text) ORDER BY CASE p.plan WHEN 'TEAM' THEN 0 ELSE 1 END)
                                  FROM price_book_plans p WHERE p.version_id = v.id), '[]'::jsonb),
             'basedOnVersionId', v.based_on_version_id, 'suggestedFrom', v.suggested_from, 'seededFrom', v.seeded_from,
             'createdBy', v.created_by, 'createdAt', v.created_at, 'publishedBy', v.published_by, 'publishedAt', v.published_at,
             'firstQuotedAt', v.first_quoted_at)
      FROM price_book_versions v WHERE v.id = p_id
  $$;

-- As 20270205000000_market_price_books, and the draft's plans written beside its bands (absent: none).
CREATE OR REPLACE FUNCTION app_pricing_draft_save(p_actor uuid, p_id uuid, p_book jsonb, p_based_on uuid, p_suggested jsonb) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid := p_id;
  v_currency text := p_book->>'currency';
  v_market text := coalesce(p_book->>'market', app_pricing_currency_market(p_book->>'currency'));
  v_status text;
  v_band jsonb;
  v_plan jsonb;
  v_position integer := 0;
BEGIN
  PERFORM app_ops_require(p_actor);
  IF p_based_on IS NOT NULL AND NOT EXISTS (SELECT 1 FROM price_book_versions b WHERE b.id = p_based_on AND b.market = v_market) THEN
    RAISE EXCEPTION 'NO_SUCH_VERSION' USING ERRCODE = 'P0002';
  END IF;
  IF v_id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('pactlab-price-book:' || v_market));
    IF EXISTS (SELECT 1 FROM price_book_versions d WHERE d.market = v_market AND d.status = 'DRAFT') THEN
      RAISE EXCEPTION 'DRAFT_EXISTS' USING ERRCODE = 'P0001';
    END IF;
    v_id := uuidv7();
    INSERT INTO price_book_versions (id, market, currency, version, fixed_fee, variable_cap, pilot_flat, rounding, base_documents, base_ai_budget, based_on_version_id, suggested_from, created_by)
    VALUES (v_id, v_market, v_currency, coalesce((SELECT max(x.version) FROM price_book_versions x WHERE x.market = v_market), 0) + 1,
            (p_book->>'fixedFee')::numeric, (p_book->>'variableCap')::numeric, (p_book->>'pilotFlat')::numeric, (p_book->>'rounding')::numeric,
            (p_book->'baseIncludes'->>'documents')::integer, (p_book->'baseIncludes'->>'aiBudget')::numeric, p_based_on, p_suggested, p_actor);
    PERFORM app_pricing_ops_audit(p_actor, 'pricing.book_drafted', 'price_book_version', v_id::text);
  ELSE
    SELECT v.status INTO v_status FROM price_book_versions v WHERE v.id = v_id AND v.market = v_market AND v.currency = v_currency FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NO_SUCH_VERSION' USING ERRCODE = 'P0002'; END IF;
    IF v_status = 'PUBLISHED' THEN RAISE EXCEPTION 'VERSION_PUBLISHED' USING ERRCODE = 'P0001'; END IF;
    UPDATE price_book_versions SET fixed_fee = (p_book->>'fixedFee')::numeric, variable_cap = (p_book->>'variableCap')::numeric,
           pilot_flat = (p_book->>'pilotFlat')::numeric, rounding = (p_book->>'rounding')::numeric,
           base_documents = (p_book->'baseIncludes'->>'documents')::integer, base_ai_budget = (p_book->'baseIncludes'->>'aiBudget')::numeric
     WHERE id = v_id;
    DELETE FROM price_book_bands WHERE version_id = v_id;
    DELETE FROM price_book_plans WHERE version_id = v_id;
    PERFORM app_pricing_ops_audit(p_actor, 'pricing.book_draft_updated', 'price_book_version', v_id::text);
  END IF;
  FOR v_band IN SELECT value FROM jsonb_array_elements(p_book->'bands') LOOP
    INSERT INTO price_book_bands (version_id, position, up_to, bps, documents, ai_budget)
    VALUES (v_id, v_position, nullif(v_band->>'upTo', '')::numeric, (v_band->>'bps')::numeric,
            (v_band->'includes'->>'documents')::integer, (v_band->'includes'->>'aiBudget')::numeric);
    v_position := v_position + 1;
  END LOOP;
  FOR v_plan IN SELECT value FROM jsonb_array_elements(coalesce(p_book->'plans', '[]'::jsonb)) LOOP
    INSERT INTO price_book_plans (version_id, plan, fixed_discount_pct, variable_discount_pct, included_pacts, prepaid_amount)
    VALUES (v_id, v_plan->>'plan', (v_plan->>'fixedDiscountPct')::numeric, (v_plan->>'variableDiscountPct')::numeric,
            (v_plan->>'includedPacts')::integer, (v_plan->>'prepaidAmount')::numeric);
  END LOOP;
  RETURN v_id;
END
$$;

ALTER FUNCTION app_pricing_book_json(uuid) OWNER TO pactlab_billing;
ALTER FUNCTION app_pricing_draft_save(uuid, uuid, jsonb, uuid, jsonb) OWNER TO pactlab_billing;
REVOKE ALL ON FUNCTION app_pricing_book_json(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_pricing_draft_save(uuid, uuid, jsonb, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_pricing_draft_save(uuid, uuid, jsonb, uuid, jsonb) TO pactlab_app;

-- ---------------------------------------------------------------------------
-- The seed: the standard plans on every market's live version (Kumar, 2026-12-02). The prepayment is the
-- commitment at the discounted fixed fee, the fee rounded to the book's unit first, in the book's own currency.
-- Kumar confirms or edits each book's plans from the console; an edit publishes as the next version.
-- ---------------------------------------------------------------------------
ALTER TABLE price_book_plans DISABLE TRIGGER price_book_plans_guard;
INSERT INTO price_book_plans (version_id, plan, fixed_discount_pct, variable_discount_pct, included_pacts, prepaid_amount)
SELECT live.id, p.plan, p.pct, p.pct, p.included, round(live.fixed_fee * (100 - p.pct) / 100 / live.rounding) * live.rounding * p.included
  FROM (SELECT DISTINCT ON (v.market) v.id, v.fixed_fee, v.rounding
          FROM price_book_versions v
         WHERE v.status = 'PUBLISHED' AND v.effective_from <= now()
         ORDER BY v.market, v.effective_from DESC, v.version DESC) AS live
 CROSS JOIN (VALUES ('TEAM', 20::numeric, 10), ('FIRM', 30::numeric, 30)) AS p(plan, pct, included);
ALTER TABLE price_book_plans ENABLE TRIGGER price_book_plans_guard;

ALTER TABLE price_book_plans FORCE ROW LEVEL SECURITY;
