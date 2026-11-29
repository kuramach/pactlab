-- Price books keyed by market, and the local market books (T-195, ADR 0061 addendum). Germany and France
-- share the euro and hold different books, so a book's key is its market (ISO 3166-1 alpha-2) and its
-- currency is an attribute of the market. Expand-only: two columns, the unique keys moved from currency to
-- market, the pricing functions replaced with the same signatures (a currency still selects the one market
-- it names, so the release before this one keeps working during the rollout), and version 1 of seven books
-- seeded from the research Kumar approved on 2026-11-28 (docs/pricing-research.md).
--
-- Rollback: delete the seeded versions (seeded_from IS NOT NULL) that have not quoted; drop the indexes
-- price_book_versions_market_version_key and price_book_versions_one_draft_key and recreate the
-- currency-keyed ones from 20270120000000_pricing_storage (this fails while two markets share a currency
-- and version: retire one first); restore the functions from that migration; drop app_pricing_currency_market
-- and the columns market and seeded_from.

-- The market a currency names when only a currency is given (the release before this one, and every row
-- before this migration). The euro names Germany: the one euro book there was until now.
CREATE FUNCTION app_pricing_currency_market(p_currency text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public
  AS $$
    SELECT CASE upper(p_currency)
             WHEN 'USD' THEN 'US' WHEN 'GBP' THEN 'GB' WHEN 'EUR' THEN 'DE' WHEN 'JPY' THEN 'JP'
             WHEN 'INR' THEN 'IN' WHEN 'CAD' THEN 'CA' WHEN 'AUD' THEN 'AU'
             ELSE left(upper(p_currency), 2) END
  $$;

ALTER TABLE "price_book_versions" ADD COLUMN "market" CHAR(2);
ALTER TABLE "price_book_versions" ADD COLUMN "seeded_from" JSONB;

-- The tables force row-level security, which binds the migration role too: lifted for the backfill and
-- the seed below, and forced again at the end.
ALTER TABLE "price_book_versions" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "price_book_bands" NO FORCE ROW LEVEL SECURITY;

-- Published versions are frozen by their trigger; the market is filled in once, here, beside it.
ALTER TABLE "price_book_versions" DISABLE TRIGGER price_book_versions_guard;
UPDATE "price_book_versions" SET "market" = app_pricing_currency_market("currency");
ALTER TABLE "price_book_versions" ENABLE TRIGGER price_book_versions_guard;

ALTER TABLE "price_book_versions" ALTER COLUMN "market" SET NOT NULL;
ALTER TABLE "price_book_versions" ADD CONSTRAINT "price_book_versions_market" CHECK ("market" ~ '^[A-Z]{2}$');
ALTER TABLE "price_book_versions" ADD CONSTRAINT "price_book_versions_seeded" CHECK ("seeded_from" IS NULL OR ("seeded_from" ->> 'kind') IS NOT NULL);

DROP INDEX "price_book_versions_currency_version_key";
CREATE UNIQUE INDEX "price_book_versions_market_version_key" ON "price_book_versions"("market", "version");
DROP INDEX "price_book_versions_one_draft_key";
CREATE UNIQUE INDEX "price_book_versions_one_draft_key" ON "price_book_versions"("market") WHERE "status" = 'DRAFT';
DROP INDEX "price_book_versions_live_idx";
CREATE INDEX "price_book_versions_live_idx" ON "price_book_versions"("market", "effective_from" DESC, "version" DESC) WHERE "status" = 'PUBLISHED';

-- A version keeps its market, currency and number; published, it never changes.
CREATE OR REPLACE FUNCTION app_price_book_version_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'PUBLISHED' THEN RAISE EXCEPTION 'VERSION_PUBLISHED' USING ERRCODE = 'P0001'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'PUBLISHED' THEN
    IF OLD.first_quoted_at IS NULL AND NEW.first_quoted_at IS NOT NULL
       AND (to_jsonb(NEW) - 'first_quoted_at') = (to_jsonb(OLD) - 'first_quoted_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'VERSION_PUBLISHED' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.market <> OLD.market OR NEW.currency <> OLD.currency OR NEW.version <> OLD.version THEN
    RAISE EXCEPTION 'a version keeps its market and number' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$;

-- A market (two letters) as given, or the one market a currency (three) names.
CREATE FUNCTION app_pricing_market_of(p_key text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public
  AS $$
    SELECT CASE WHEN length(p_key) = 2 THEN upper(p_key) ELSE app_pricing_currency_market(p_key) END
  $$;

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
             'basedOnVersionId', v.based_on_version_id, 'suggestedFrom', v.suggested_from, 'seededFrom', v.seeded_from,
             'createdBy', v.created_by, 'createdAt', v.created_at, 'publishedBy', v.published_by, 'publishedAt', v.published_at,
             'firstQuotedAt', v.first_quoted_at)
      FROM price_book_versions v WHERE v.id = p_id
  $$;

-- The version that prices a quote made now in a market (or the market a currency names); null when it has no book.
CREATE OR REPLACE FUNCTION app_pricing_live_book(p_currency text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT app_pricing_book_json(v.id) FROM price_book_versions v
     WHERE v.market = app_pricing_market_of(p_currency) AND v.status = 'PUBLISHED' AND v.effective_from <= now()
     ORDER BY v.effective_from DESC, v.version DESC LIMIT 1
  $$;

-- Version history, newest first, a page at a time (T-126); optionally one market (or a currency's markets).
CREATE OR REPLACE FUNCTION app_pricing_book_page(p_actor uuid, p_currency text, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (book jsonb, created_at timestamptz, id uuid, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT app_pricing_book_json(v.id), v.created_at::timestamptz, v.id,
           (SELECT count(*) FROM price_book_versions c WHERE p_currency IS NULL OR c.market = p_currency OR c.currency = p_currency)
      FROM price_book_versions v
     WHERE (p_currency IS NULL OR v.market = p_currency OR v.currency = p_currency)
       AND (p_after_at IS NULL OR (v.created_at, v.id) < (p_after_at, p_after_id))
     ORDER BY v.created_at DESC, v.id DESC
     LIMIT least(greatest(p_limit, 1), 101);
END
$$;

-- Create a draft (p_id null) or replace one. The book names its market (else the market its currency
-- names); versions count up per market, and a market holds at most one open draft.
CREATE OR REPLACE FUNCTION app_pricing_draft_save(p_actor uuid, p_id uuid, p_book jsonb, p_based_on uuid, p_suggested jsonb) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid := p_id;
  v_currency text := p_book->>'currency';
  v_market text := coalesce(p_book->>'market', app_pricing_currency_market(p_book->>'currency'));
  v_status text;
  v_band jsonb;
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
    PERFORM app_pricing_ops_audit(p_actor, 'pricing.book_draft_updated', 'price_book_version', v_id::text);
  END IF;
  FOR v_band IN SELECT value FROM jsonb_array_elements(p_book->'bands') LOOP
    INSERT INTO price_book_bands (version_id, position, up_to, bps, documents, ai_budget)
    VALUES (v_id, v_position, nullif(v_band->>'upTo', '')::numeric, (v_band->>'bps')::numeric,
            (v_band->'includes'->>'documents')::integer, (v_band->'includes'->>'aiBudget')::numeric);
    v_position := v_position + 1;
  END LOOP;
  RETURN v_id;
END
$$;

-- Store a quote the engine produced (unchanged from T-177a but for the key): the version must be the
-- live one in the quote's market, and in the quote's currency.
CREATE OR REPLACE FUNCTION app_pricing_quote_record(p_org uuid, p_actor uuid, p jsonb) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid := uuidv7();
  v price_book_versions%ROWTYPE;
  v_live uuid;
  v_currency text := p->>'currency';
  v_market text := coalesce(p->>'market', app_pricing_currency_market(p->>'currency'));
  v_pilot boolean := (p->>'pilot')::boolean;
  v_fixed numeric;
  v_expected_fixed numeric;
  v_bands numeric;
  v_discounts numeric;
  v_subtotal numeric := (p->>'subtotal')::numeric;
  v_total numeric := (p->>'total')::numeric;
  v_promo pricing_promos%ROWTYPE;
  v_line jsonb;
  v_position integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = p_org AND m.user_id = p_actor AND m.status = 'ACTIVE' AND m.role IN ('ORG_OWNER', 'ORG_ADMIN')) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v FROM price_book_versions x WHERE x.id = (p->>'versionId')::uuid;
  SELECT x.id INTO v_live FROM price_book_versions x
   WHERE x.market = v_market AND x.status = 'PUBLISHED' AND x.effective_from <= now() ORDER BY x.effective_from DESC, x.version DESC LIMIT 1;
  IF v.id IS NULL OR v.market <> v_market OR v.currency <> v_currency OR v_live IS DISTINCT FROM v.id THEN RAISE EXCEPTION 'NOT_LIVE_BOOK' USING ERRCODE = 'P0001'; END IF;
  IF v_pilot IS DISTINCT FROM coalesce((SELECT f.pilot_mode FROM organization_flags f WHERE f.organization_id = p_org), false) THEN
    RAISE EXCEPTION 'PILOT_MISMATCH' USING ERRCODE = 'P0001';
  END IF;
  IF p->>'dealId' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.id = (p->>'dealId')::uuid AND d.organization_id = p_org) THEN
    RAISE EXCEPTION 'NO_SUCH_PACT' USING ERRCODE = 'P0002';
  END IF;

  SELECT coalesce(sum((l->>'amount')::numeric) FILTER (WHERE l->>'kind' = 'FIXED'), 0),
         coalesce(sum((l->>'amount')::numeric) FILTER (WHERE l->>'kind' = 'BAND'), 0),
         coalesce(sum((l->>'amount')::numeric) FILTER (WHERE l->>'kind' IN ('PROMO', 'RESELLER') AND coalesce((l->>'applied')::boolean, true)), 0)
    INTO v_fixed, v_bands, v_discounts FROM jsonb_array_elements(p->'lines') l;
  v_expected_fixed := CASE WHEN v_pilot THEN v.pilot_flat ELSE v.fixed_fee END;
  IF v_fixed <> v_expected_fixed
     OR (v_pilot AND v_bands <> 0)
     OR v_subtotal <> v_fixed + least(v_bands, v.variable_cap)
     OR v_total <> v_subtotal - v_discounts OR v_total < 0 THEN
    RAISE EXCEPTION 'QUOTE_DOES_NOT_FOOT' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p->'lines') l WHERE l->>'kind' = 'PROMO' AND coalesce((l->>'applied')::boolean, true)) THEN
    SELECT * INTO v_promo FROM pricing_promos x WHERE x.id = (p->>'promoId')::uuid AND x.code = upper(btrim(p->>'promoCode'));
    IF v_promo.id IS NULL OR v_promo.status <> 'ACTIVE' OR v_promo.valid_from > now() OR (v_promo.valid_until IS NOT NULL AND v_promo.valid_until <= now())
       OR (cardinality(v_promo.markets) > 0 AND NOT v_currency = ANY (v_promo.markets))
       OR (v_promo.scope = 'PILOT_ONLY' AND NOT v_pilot) OR (v_promo.scope = 'ORGANIZATIONS' AND NOT p_org = ANY (v_promo.organization_ids)) THEN
      RAISE EXCEPTION 'PROMO_NOT_VALID' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO pact_quotes (id, organization_id, deal_id, currency, book_version_id, enterprise_value, pilot, promo_code, promo_id, promo_refusal,
                           partner_code, reseller_percent, subtotal, total, applied, includes, engine_version, created_by, expires_at)
  VALUES (v_id, p_org, (p->>'dealId')::uuid, v_currency, v.id, (p->>'enterpriseValue')::numeric, v_pilot, upper(btrim(p->>'promoCode')),
          (p->>'promoId')::uuid, p->>'promoRefusal', upper(btrim(p->>'partnerCode')), (p->>'resellerPercent')::numeric, v_subtotal, v_total,
          p->>'applied', p->'includes', p->>'engineVersion', p_actor, now() + interval '30 days');
  FOR v_line IN SELECT value FROM jsonb_array_elements(p->'lines') LOOP
    INSERT INTO pact_quote_lines (quote_id, position, kind, "from", up_to, bps, slice, percent, amount, applied)
    VALUES (v_id, v_position, v_line->>'kind', (v_line->>'from')::numeric, (v_line->>'upTo')::numeric, (v_line->>'bps')::numeric,
            (v_line->>'slice')::numeric, (v_line->>'percent')::numeric, (v_line->>'amount')::numeric, coalesce((v_line->>'applied')::boolean, true));
    v_position := v_position + 1;
  END LOOP;
  UPDATE price_book_versions SET first_quoted_at = now() WHERE id = v.id AND first_quoted_at IS NULL;
  PERFORM app_billing_audit(p_org, p_actor, 'pricing.quote_created', 'pact_quote', v_id::text);
  RETURN v_id;
END
$$;

-- A stored quote, only to its own organization, with the market of the book that priced it.
CREATE OR REPLACE FUNCTION app_pricing_quote_get(p_org uuid, p_id uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT jsonb_build_object(
             'id', q.id, 'organizationId', q.organization_id, 'dealId', q.deal_id, 'market', v.market, 'currency', q.currency, 'bookVersionId', q.book_version_id,
             'bookVersion', v.version, 'variableCap', v.variable_cap::text, 'enterpriseValue', q.enterprise_value::text, 'pilot', q.pilot,
             'promoCode', q.promo_code, 'promoId', q.promo_id, 'promoRefusal', q.promo_refusal, 'partnerCode', q.partner_code,
             'resellerPercent', q.reseller_percent::text, 'subtotal', q.subtotal::text, 'total', q.total::text, 'applied', q.applied,
             'includes', q.includes, 'engineVersion', q.engine_version, 'createdBy', q.created_by, 'createdAt', q.created_at, 'expiresAt', q.expires_at,
             'status', CASE WHEN q.status = 'OPEN' AND q.expires_at <= now() THEN 'EXPIRED' ELSE q.status END, 'consumedAt', q.consumed_at,
             'lines', (SELECT jsonb_agg(jsonb_build_object('kind', l.kind, 'from', l."from"::text, 'upTo', l.up_to::text, 'bps', l.bps::text, 'slice', l.slice::text,
                                                           'percent', l.percent::text, 'amount', l.amount::text, 'applied', l.applied) ORDER BY l.position)
                         FROM pact_quote_lines l WHERE l.quote_id = q.id))
      FROM pact_quotes q JOIN price_book_versions v ON v.id = q.book_version_id
     WHERE q.id = p_id AND q.organization_id = p_org
  $$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_pricing_currency_market(text)', 'app_pricing_market_of(text)', 'app_pricing_book_json(uuid)', 'app_pricing_live_book(text)',
    'app_pricing_book_page(uuid, text, timestamptz, uuid, integer)', 'app_pricing_draft_save(uuid, uuid, jsonb, uuid, jsonb)',
    'app_pricing_quote_record(uuid, uuid, jsonb)', 'app_pricing_quote_get(uuid, uuid)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_billing', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    -- The JSON shaper and the two key helpers are internal: only the functions above call them.
    IF fn NOT LIKE 'app_pricing_book_json%' AND fn NOT LIKE 'app_pricing_currency_market%' AND fn NOT LIKE 'app_pricing_market_of%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
    END IF;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- The seed: version 1 of the seven local market books, exactly the research's numbers (approved
-- 2026-11-28; packages/domain/src/pricing/research-books.ts holds the same record and the worked totals,
-- and a test checks these rows against it). Written as a draft with its bands, then published: the same
-- path an operator takes, attributed to the research instead of an operator. Kumar edits them from here
-- like any other version. The allowances (documents and AI budget) are not the research's: documents are
-- the USD book's, the AI budget the USD book's at the research's FX snapshot, in whole units.
-- ---------------------------------------------------------------------------
CREATE TEMPORARY TABLE seed_books (id uuid, market char(2), currency char(3), fixed_fee numeric, variable_cap numeric, pilot_flat numeric,
                                   rounding numeric, band_1 numeric, band_2 numeric, ai_0 numeric, ai_1 numeric, ai_2 numeric, ai_3 numeric);
INSERT INTO seed_books VALUES
  ('019ac000-0000-7000-8000-000000000101', 'GB', 'GBP', 4000, 40000, 4000, 0.01, 20000000, 80000000, 38, 76, 191, 382),
  ('019ac000-0000-7000-8000-000000000102', 'DE', 'EUR', 4500, 45000, 4500, 0.01, 25000000, 100000000, 46, 91, 229, 457),
  ('019ac000-0000-7000-8000-000000000103', 'FR', 'EUR', 3500, 35000, 3500, 0.01, 25000000, 100000000, 46, 91, 229, 457),
  ('019ac000-0000-7000-8000-000000000104', 'JP', 'JPY', 750000, 7500000, 750000, 1, 3000000000, 15000000000, 7975, 15950, 39875, 79750),
  ('019ac000-0000-7000-8000-000000000105', 'IN', 'INR', 200000, 2000000, 100000, 1, 2000000000, 8000000000, 4650, 9300, 23250, 46500),
  ('019ac000-0000-7000-8000-000000000106', 'CA', 'CAD', 7500, 70000, 7500, 0.01, 35000000, 140000000, 71, 142, 356, 712),
  ('019ac000-0000-7000-8000-000000000107', 'AU', 'AUD', 7500, 75000, 7500, 0.01, 40000000, 150000000, 75, 150, 376, 752);

-- An earlier version a console edit made in the same market stays in its history; this one follows it.
-- A market with an open draft is left alone (one draft per market): its operator publishes their own.
INSERT INTO price_book_versions (id, market, currency, version, fixed_fee, variable_cap, pilot_flat, rounding, base_documents, base_ai_budget, seeded_from)
SELECT s.id, s.market, s.currency, coalesce((SELECT max(x.version) FROM price_book_versions x WHERE x.market = s.market), 0) + 1,
       s.fixed_fee, s.variable_cap, s.pilot_flat, s.rounding, 500, s.ai_0,
       jsonb_build_object('kind', 'RESEARCH', 'approvedOn', '2026-11-28', 'source', 'docs/pricing-research.md')
  FROM seed_books s
 WHERE NOT EXISTS (SELECT 1 FROM price_book_versions d WHERE d.market = s.market AND d.status = 'DRAFT');
INSERT INTO price_book_bands (version_id, position, up_to, bps, documents, ai_budget)
SELECT s.id, b.position, b.up_to, b.bps, b.documents, b.ai_budget
  FROM seed_books s JOIN price_book_versions v ON v.id = s.id
 CROSS JOIN LATERAL (VALUES (0, s.band_1, 5, 1000, s.ai_1), (1, s.band_2, 2, 2500, s.ai_2), (2, NULL::numeric, 1, 5000, s.ai_3)) AS b(position, up_to, bps, documents, ai_budget);
UPDATE price_book_versions SET status = 'PUBLISHED', effective_from = CURRENT_TIMESTAMP, published_at = CURRENT_TIMESTAMP
 WHERE id IN (SELECT s.id FROM seed_books s);
DROP TABLE seed_books;

ALTER TABLE "price_book_versions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "price_book_bands" FORCE ROW LEVEL SECURITY;
