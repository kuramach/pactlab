-- Price books keyed by market, and the local market books seeded (T-195, ADR 0061 addendum).
--
-- A book was keyed by currency alone; Germany and France share the euro and keep different books
-- (French diligence fees run 20-30% below German ones), so a book is now keyed by market: an ISO 3166
-- country, with the currency an attribute of the market. Every version of a market charges in one
-- currency. Quotes, promos and checkout are unchanged apart from the selection key.
--
-- Expand-only and backward-compatible with the running release:
--   * two columns (market NOT NULL, backfilled; attribution, nullable);
--   * every function keeps its signature. A function that took a currency now takes a market or a
--     currency: a two-letter key is a market, a three-letter one is read as its first two letters
--     (the ISO 4217 country prefix: USD → US, GBP → GB). The euro has no single market, so a request
--     that names only EUR finds no book and is refused, never priced off Germany's or France's.
--   * a version inserted without a market (the running release's draft save) takes its currency's.
-- Then the seven researched books (docs/pricing-research.md, "Local market price books (researched,
-- approved 2026-11-28)") become version 1 of their markets through the same draft-and-publish
-- functions an operator uses, attributed to that research and audited.
--
-- Rollback: a market with no other versions can have its seeded version removed only by disabling
-- price_book_versions_guard (a published version never changes); quotes made on it keep it alive, so
-- prefer publishing a corrected version 2. To undo the schema: restore the functions below from
-- 20270120000000_pricing_storage, drop the triggers price_book_versions_market and the function
-- app_price_book_market_default, recreate the (currency, version) unique index and the per-currency
-- draft and live indexes, and drop the columns market and attribution (only after every market but one
-- per currency is gone, or the old unique index will not hold).

-- ---------------------------------------------------------------------------
-- The market key.
-- ---------------------------------------------------------------------------
-- A two-letter key is a market; a three-letter one (a currency, from callers before T-195) is its prefix.
CREATE FUNCTION app_pricing_market_of(p_key text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public
  AS $$ SELECT CASE WHEN p_key ~ '^[A-Z]{2}$' THEN p_key WHEN p_key ~ '^[A-Z]{3}$' THEN left(p_key, 2) END $$;

ALTER TABLE "price_book_versions" ADD COLUMN "market" CHAR(2), ADD COLUMN "attribution" TEXT;

-- Existing versions take their currency's market. A published version never changes, so the guard is
-- set aside for this one backfill only.
ALTER TABLE "price_book_versions" DISABLE TRIGGER price_book_versions_guard;
UPDATE "price_book_versions" SET "market" = app_pricing_market_of("currency");
ALTER TABLE "price_book_versions" ENABLE TRIGGER price_book_versions_guard;

ALTER TABLE "price_book_versions" ALTER COLUMN "market" SET NOT NULL;
ALTER TABLE "price_book_versions" ADD CONSTRAINT "price_book_versions_market" CHECK ("market" ~ '^[A-Z]{2}$');
ALTER TABLE "price_book_versions" ADD CONSTRAINT "price_book_versions_attribution" CHECK ("attribution" IS NULL OR length("attribution") BETWEEN 1 AND 500);

DROP INDEX "price_book_versions_currency_version_key";
DROP INDEX "price_book_versions_one_draft_key";
DROP INDEX "price_book_versions_live_idx";
CREATE UNIQUE INDEX "price_book_versions_market_version_key" ON "price_book_versions"("market", "version");
CREATE UNIQUE INDEX "price_book_versions_one_draft_key" ON "price_book_versions"("market") WHERE "status" = 'DRAFT';
CREATE INDEX "price_book_versions_live_idx" ON "price_book_versions"("market", "effective_from" DESC, "version" DESC) WHERE "status" = 'PUBLISHED';

-- A version inserted without a market takes its currency's; a market charges in one currency.
CREATE FUNCTION app_price_book_market_default() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  NEW.market := coalesce(NEW.market, app_pricing_market_of(NEW.currency));
  IF EXISTS (SELECT 1 FROM price_book_versions v WHERE v.market = NEW.market AND v.currency <> NEW.currency) THEN
    RAISE EXCEPTION 'MARKET_CURRENCY' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER price_book_versions_market BEFORE INSERT ON price_book_versions FOR EACH ROW EXECUTE FUNCTION app_price_book_market_default();

-- A published version and its bands never change; a draft keeps its market, currency and number.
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

-- ---------------------------------------------------------------------------
-- The functions, same signatures, keyed by market.
-- ---------------------------------------------------------------------------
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
             'basedOnVersionId', v.based_on_version_id, 'suggestedFrom', v.suggested_from, 'attribution', v.attribution,
             'createdBy', v.created_by, 'createdAt', v.created_at, 'publishedBy', v.published_by, 'publishedAt', v.published_at,
             'firstQuotedAt', v.first_quoted_at)
      FROM price_book_versions v WHERE v.id = p_id
  $$;

-- The version that prices a quote made now in this market (or a currency's one market); null when none.
CREATE OR REPLACE FUNCTION app_pricing_live_book(p_currency text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT app_pricing_book_json(v.id) FROM price_book_versions v
     WHERE v.market = app_pricing_market_of(p_currency) AND v.status = 'PUBLISHED' AND v.effective_from <= now()
     ORDER BY v.effective_from DESC, v.version DESC LIMIT 1
  $$;

-- Version history, newest first, a page at a time (T-126); optionally one market.
CREATE OR REPLACE FUNCTION app_pricing_book_page(p_actor uuid, p_currency text, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (book jsonb, created_at timestamptz, id uuid, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT app_pricing_book_json(v.id), v.created_at::timestamptz, v.id,
           (SELECT count(*) FROM price_book_versions c WHERE p_currency IS NULL OR c.market = app_pricing_market_of(p_currency))
      FROM price_book_versions v
     WHERE (p_currency IS NULL OR v.market = app_pricing_market_of(p_currency))
       AND (p_after_at IS NULL OR (v.created_at, v.id) < (p_after_at, p_after_id))
     ORDER BY v.created_at DESC, v.id DESC
     LIMIT least(greatest(p_limit, 1), 101);
END
$$;

-- Create a draft (p_id null) or replace one, one open draft per market. The book names its market
-- (else its currency's). An attribution is kept only from the schema owner (a seed), never an operator.
CREATE OR REPLACE FUNCTION app_pricing_draft_save(p_actor uuid, p_id uuid, p_book jsonb, p_based_on uuid, p_suggested jsonb) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid := p_id;
  v_currency text := p_book->>'currency';
  v_market text := coalesce(p_book->>'market', app_pricing_market_of(p_book->>'currency'));
  v_status text;
  v_band jsonb;
  v_position integer := 0;
BEGIN
  PERFORM app_ops_require(p_actor);
  IF v_market IS NULL OR v_market !~ '^[A-Z]{2}$' THEN RAISE EXCEPTION 'INVALID_BOOK' USING ERRCODE = 'P0001'; END IF;
  IF p_based_on IS NOT NULL AND NOT EXISTS (SELECT 1 FROM price_book_versions b WHERE b.id = p_based_on AND b.market = v_market AND b.currency = v_currency) THEN
    RAISE EXCEPTION 'NO_SUCH_VERSION' USING ERRCODE = 'P0002';
  END IF;
  IF v_id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('pactlab-price-book:' || v_market));
    IF EXISTS (SELECT 1 FROM price_book_versions d WHERE d.market = v_market AND d.status = 'DRAFT') THEN
      RAISE EXCEPTION 'DRAFT_EXISTS' USING ERRCODE = 'P0001';
    END IF;
    v_id := uuidv7();
    INSERT INTO price_book_versions (id, market, currency, version, fixed_fee, variable_cap, pilot_flat, rounding, base_documents, base_ai_budget, based_on_version_id, suggested_from, attribution, created_by)
    VALUES (v_id, v_market, v_currency, coalesce((SELECT max(x.version) FROM price_book_versions x WHERE x.market = v_market), 0) + 1,
            (p_book->>'fixedFee')::numeric, (p_book->>'variableCap')::numeric, (p_book->>'pilotFlat')::numeric, (p_book->>'rounding')::numeric,
            (p_book->'baseIncludes'->>'documents')::integer, (p_book->'baseIncludes'->>'aiBudget')::numeric, p_based_on, p_suggested,
            CASE WHEN p_actor IS NULL THEN p_book->>'attribution' END, p_actor);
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

-- Store a quote the engine produced, re-checking that the version is the live one in its market.
CREATE OR REPLACE FUNCTION app_pricing_quote_record(p_org uuid, p_actor uuid, p jsonb) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid := uuidv7();
  v price_book_versions%ROWTYPE;
  v_live uuid;
  v_currency text := p->>'currency';
  v_market text := coalesce(p->>'market', app_pricing_market_of(p->>'currency'));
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

  -- Promo markets stay currencies (T-177a): a JPY-scoped code is valid in the yen market.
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

-- A stored quote, only to its own organization, with the market of the version that priced it.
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

-- ---------------------------------------------------------------------------
-- The seed: version 1 of each local market book, exactly the researched numbers (Kumar, 2026-11-28).
-- What each band includes keeps the USD book's document counts; the AI budget is the USD allowance at
-- the 28 Nov 2026 snapshot (£1 = $1.310, €1 = $1.094, $1 = ¥159.5, $1 = ₹93.0, $1 = C$1.425, A$1 = $0.665),
-- because it pays for AI spend priced in dollars. A market that already has a version (an operator
-- authored one first) is left alone and named in a notice; its book is then Kumar's to edit in the console.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_attribution constant text := 'Local market price books (researched, approved 2026-11-28), docs/pricing-research.md';
  v_book jsonb;
  v_id uuid;
  -- The seed is a system action: audited under the platform operators' organization, as the AI deployment
  -- sync's are. With no operator yet (a fresh database), the version's attribution is the record.
  v_operators uuid := (SELECT m.organization_id FROM organization_memberships m JOIN users u ON u.id = m.user_id
                        WHERE u.platform_operator AND m.status = 'ACTIVE' ORDER BY m.organization_id LIMIT 1);
BEGIN
  FOR v_book IN SELECT value FROM jsonb_array_elements($books$[
    {"market": "GB", "currency": "GBP", "fixedFee": "4000", "variableCap": "40000", "pilotFlat": "4000", "rounding": "0.01",
     "baseIncludes": {"documents": 500, "aiBudget": "38"},
     "bands": [{"upTo": "20000000", "bps": "5", "includes": {"documents": 1000, "aiBudget": "76"}},
               {"upTo": "80000000", "bps": "2", "includes": {"documents": 2500, "aiBudget": "191"}},
               {"upTo": null, "bps": "1", "includes": {"documents": 5000, "aiBudget": "382"}}]},
    {"market": "DE", "currency": "EUR", "fixedFee": "4500", "variableCap": "45000", "pilotFlat": "4500", "rounding": "0.01",
     "baseIncludes": {"documents": 500, "aiBudget": "46"},
     "bands": [{"upTo": "25000000", "bps": "5", "includes": {"documents": 1000, "aiBudget": "91"}},
               {"upTo": "100000000", "bps": "2", "includes": {"documents": 2500, "aiBudget": "229"}},
               {"upTo": null, "bps": "1", "includes": {"documents": 5000, "aiBudget": "457"}}]},
    {"market": "FR", "currency": "EUR", "fixedFee": "3500", "variableCap": "35000", "pilotFlat": "3500", "rounding": "0.01",
     "baseIncludes": {"documents": 500, "aiBudget": "46"},
     "bands": [{"upTo": "25000000", "bps": "5", "includes": {"documents": 1000, "aiBudget": "91"}},
               {"upTo": "100000000", "bps": "2", "includes": {"documents": 2500, "aiBudget": "229"}},
               {"upTo": null, "bps": "1", "includes": {"documents": 5000, "aiBudget": "457"}}]},
    {"market": "JP", "currency": "JPY", "fixedFee": "750000", "variableCap": "7500000", "pilotFlat": "750000", "rounding": "1",
     "baseIncludes": {"documents": 500, "aiBudget": "7975"},
     "bands": [{"upTo": "3000000000", "bps": "5", "includes": {"documents": 1000, "aiBudget": "15950"}},
               {"upTo": "15000000000", "bps": "2", "includes": {"documents": 2500, "aiBudget": "39875"}},
               {"upTo": null, "bps": "1", "includes": {"documents": 5000, "aiBudget": "79750"}}]},
    {"market": "IN", "currency": "INR", "fixedFee": "200000", "variableCap": "2000000", "pilotFlat": "100000", "rounding": "0.01",
     "baseIncludes": {"documents": 500, "aiBudget": "4650"},
     "bands": [{"upTo": "2000000000", "bps": "5", "includes": {"documents": 1000, "aiBudget": "9300"}},
               {"upTo": "8000000000", "bps": "2", "includes": {"documents": 2500, "aiBudget": "23250"}},
               {"upTo": null, "bps": "1", "includes": {"documents": 5000, "aiBudget": "46500"}}]},
    {"market": "CA", "currency": "CAD", "fixedFee": "7500", "variableCap": "70000", "pilotFlat": "7500", "rounding": "0.01",
     "baseIncludes": {"documents": 500, "aiBudget": "71"},
     "bands": [{"upTo": "35000000", "bps": "5", "includes": {"documents": 1000, "aiBudget": "143"}},
               {"upTo": "140000000", "bps": "2", "includes": {"documents": 2500, "aiBudget": "356"}},
               {"upTo": null, "bps": "1", "includes": {"documents": 5000, "aiBudget": "713"}}]},
    {"market": "AU", "currency": "AUD", "fixedFee": "7500", "variableCap": "75000", "pilotFlat": "7500", "rounding": "0.01",
     "baseIncludes": {"documents": 500, "aiBudget": "75"},
     "bands": [{"upTo": "40000000", "bps": "5", "includes": {"documents": 1000, "aiBudget": "150"}},
               {"upTo": "150000000", "bps": "2", "includes": {"documents": 2500, "aiBudget": "376"}},
               {"upTo": null, "bps": "1", "includes": {"documents": 5000, "aiBudget": "752"}}]}
  ]$books$::jsonb) LOOP
    IF EXISTS (SELECT 1 FROM price_book_versions x WHERE x.market = v_book->>'market') THEN
      RAISE NOTICE 'price book % already has a version; not seeded', v_book->>'market';
      CONTINUE;
    END IF;
    v_id := app_pricing_draft_save(NULL, NULL, v_book || jsonb_build_object('attribution', v_attribution), NULL, NULL);
    PERFORM app_pricing_publish(NULL, v_id, NULL);
    IF v_operators IS NOT NULL THEN
      PERFORM app_billing_audit(v_operators, NULL, 'pricing.book_seeded', 'price_book_version', v_id::text);
    END IF;
  END LOOP;
END
$$;
