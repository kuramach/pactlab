-- T-088 (ADR 0077): marketing leads. Someone who asks for a guide on the website (a lead magnet) and
-- confirms their address gets the guide and, once marketing is switched on, a short nurture series.
-- These people are not tenants: the rows carry no organization. Expand-only: two new tables and their
-- functions, re-runnable. Rollback: drop the app_lead_* and app_ops_leads_* functions, then both tables.
--
-- Signed-out visitors and the nurture sweep reach the tables only through SECURITY DEFINER functions
-- owned by `pactlab_public` (as the listing requests are); operators read counts and the export through
-- functions owned by `pactlab_ops`. The runtime role has no table privileges at all.
-- Retention: an unconfirmed lead goes after 7 days; a confirmed one keeps its address until 12 months
-- after the last email, and loses it at once on unsubscribe. The keyed email hash stays as suppression.
BEGIN;

CREATE TABLE IF NOT EXISTS "marketing_leads" (
    "id" UUID NOT NULL,
    -- Blanked (with the name) at unsubscribe or at the end of retention; the hash stays.
    "email" TEXT,
    "email_hash" CHAR(64) NOT NULL,
    "name" TEXT,
    "segment" TEXT NOT NULL,
    "magnet" TEXT NOT NULL,
    "source_path" TEXT,
    "ip_hash" CHAR(64) NOT NULL,
    "confirm_token_hash" CHAR(64),
    "confirm_sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(3),
    "nurture_step" INTEGER NOT NULL DEFAULT 0,
    "next_send_at" TIMESTAMPTZ(3),
    "lease_until" TIMESTAMPTZ(3),
    "last_sent_at" TIMESTAMPTZ(3),
    "unsubscribe_token_hash" CHAR(64) NOT NULL,
    "unsubscribed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purge_after" TIMESTAMPTZ(3),

    CONSTRAINT "marketing_leads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "marketing_leads_segment_check" CHECK ("segment" IN ('PE', 'CORP_DEV', 'FOUNDER')),
    CONSTRAINT "marketing_leads_magnet_check" CHECK ("magnet" IN ('PRE_DILIGENCE_SCREENING', 'POST_CLOSE_PRESERVATION', 'RAISE_READINESS')),
    CONSTRAINT "marketing_leads_text_check" CHECK (
      ("email" IS NULL OR ("email" = lower("email") AND "email" ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length("email") <= 254))
      AND ("name" IS NULL OR length(btrim("name")) BETWEEN 1 AND 120)
      AND ("source_path" IS NULL OR ("source_path" ~ '^/[A-Za-z0-9/_-]*$' AND length("source_path") <= 200))),
    CONSTRAINT "marketing_leads_step_check" CHECK ("nurture_step" BETWEEN 0 AND 10),
    -- No address, nothing to send: an unsubscribed or purged lead is never due.
    CONSTRAINT "marketing_leads_due_check" CHECK ("next_send_at" IS NULL OR ("email" IS NOT NULL AND "confirmed_at" IS NOT NULL AND "unsubscribed_at" IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "marketing_leads_email_hash_key" ON "marketing_leads"("email_hash");
CREATE UNIQUE INDEX IF NOT EXISTS "marketing_leads_confirm_token_key" ON "marketing_leads"("confirm_token_hash");
CREATE UNIQUE INDEX IF NOT EXISTS "marketing_leads_unsubscribe_token_key" ON "marketing_leads"("unsubscribe_token_hash");
CREATE INDEX IF NOT EXISTS "marketing_leads_due_idx" ON "marketing_leads"("next_send_at") WHERE "next_send_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "marketing_leads_created_idx" ON "marketing_leads"("created_at", "id");

-- Each request for a guide, hashed only, for the rate limits (5 a client address an hour, 3 an email a day).
-- Kept one day.
CREATE TABLE IF NOT EXISTS "marketing_lead_filings" (
    "id" UUID NOT NULL,
    "ip_hash" CHAR(64) NOT NULL,
    "email_hash" CHAR(64) NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "marketing_lead_filings_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "marketing_lead_filings_ip_idx" ON "marketing_lead_filings"("ip_hash", "at");
CREATE INDEX IF NOT EXISTS "marketing_lead_filings_email_idx" ON "marketing_lead_filings"("email_hash", "at");

-- Row-level security: forced, and no policy for the runtime role. Only the function owners reach rows.
ALTER TABLE marketing_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_leads FORCE ROW LEVEL SECURITY;
ALTER TABLE marketing_lead_filings ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_lead_filings FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON marketing_leads TO pactlab_public;
GRANT SELECT, INSERT, DELETE ON marketing_lead_filings TO pactlab_public;
GRANT SELECT ON marketing_leads TO pactlab_ops;
DROP POLICY IF EXISTS marketing_leads_public ON marketing_leads;
CREATE POLICY marketing_leads_public ON marketing_leads FOR ALL TO pactlab_public USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS marketing_lead_filings_public ON marketing_lead_filings;
CREATE POLICY marketing_lead_filings_public ON marketing_lead_filings FOR ALL TO pactlab_public USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS marketing_leads_ops ON marketing_leads;
CREATE POLICY marketing_leads_ops ON marketing_leads FOR SELECT TO pactlab_ops USING (true);

-- Housekeeping, run by every request and every sweep: unconfirmed leads after 7 days, addresses 12 months
-- after the last email, filings after a day. Returns how many leads were deleted or blanked.
CREATE OR REPLACE FUNCTION app_lead_purge() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_deleted integer;
  v_blanked integer;
BEGIN
  DELETE FROM marketing_leads l WHERE l.confirmed_at IS NULL AND l.confirm_sent_at < now() - interval '7 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  UPDATE marketing_leads l SET email = NULL, name = NULL, next_send_at = NULL, lease_until = NULL, confirm_token_hash = NULL, updated_at = now()
   WHERE l.email IS NOT NULL AND l.purge_after IS NOT NULL AND l.purge_after < now();
  GET DIAGNOSTICS v_blanked = ROW_COUNT;
  DELETE FROM marketing_lead_filings f WHERE f.at < now() - interval '1 day';
  RETURN v_deleted + v_blanked;
END
$$;

-- Ask for a guide. True when the caller should email the confirmation link (the download); false when
-- rate limited. A repeat request from the same address refreshes its link and the guide it asked for;
-- nothing is stored twice, and an earlier unsubscribe stands.
CREATE OR REPLACE FUNCTION app_lead_file(p_id uuid, p_email text, p_email_hash text, p_name text, p_segment text, p_magnet text, p_source_path text,
                                         p_ip_hash text, p_confirm_token_hash text, p_unsubscribe_token_hash text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_lead_purge();
  IF (SELECT count(*) FROM marketing_lead_filings f WHERE f.ip_hash = p_ip_hash AND f.at > now() - interval '1 hour') >= 5
     OR (SELECT count(*) FROM marketing_lead_filings f WHERE f.email_hash = p_email_hash AND f.at > now() - interval '1 day') >= 3 THEN
    RETURN false;
  END IF;
  INSERT INTO marketing_lead_filings (id, ip_hash, email_hash) VALUES (uuidv7(), p_ip_hash, p_email_hash);
  INSERT INTO marketing_leads (id, email, email_hash, name, segment, magnet, source_path, ip_hash, confirm_token_hash, unsubscribe_token_hash)
  VALUES (p_id, lower(btrim(p_email)), p_email_hash, NULLIF(btrim(coalesce(p_name, '')), ''), p_segment, p_magnet, p_source_path, p_ip_hash,
          p_confirm_token_hash, p_unsubscribe_token_hash)
  ON CONFLICT (email_hash) DO UPDATE SET
    email = EXCLUDED.email,
    name = coalesce(EXCLUDED.name, marketing_leads.name),
    segment = EXCLUDED.segment,
    magnet = EXCLUDED.magnet,
    source_path = EXCLUDED.source_path,
    ip_hash = EXCLUDED.ip_hash,
    confirm_token_hash = EXCLUDED.confirm_token_hash,
    confirm_sent_at = now(),
    -- The address is fresh again: a confirmed lead keeps it 12 months from now; an unconfirmed one until it confirms.
    purge_after = CASE WHEN marketing_leads.confirmed_at IS NOT NULL THEN now() + interval '12 months' END,
    updated_at = now();
  RETURN true;
END
$$;

-- Confirm an address from the emailed link (valid 7 days from the latest request; it may be opened again
-- in that time, as it is also the download). The first confirmation starts the nurture series when the
-- caller says sending is on; it is never started for an address that unsubscribed. The guide, or no row.
CREATE OR REPLACE FUNCTION app_lead_confirm(p_token_hash text, p_start_nurture boolean) RETURNS TABLE (magnet text, segment text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE
  v_lead marketing_leads%ROWTYPE;
BEGIN
  SELECT * INTO v_lead FROM marketing_leads l WHERE l.confirm_token_hash = p_token_hash AND l.confirm_sent_at > now() - interval '7 days' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_lead.confirmed_at IS NULL THEN
    UPDATE marketing_leads SET confirmed_at = now(), purge_after = now() + interval '12 months', updated_at = now(),
           next_send_at = CASE WHEN p_start_nurture AND v_lead.unsubscribed_at IS NULL AND v_lead.nurture_step = 0 THEN now() END
     WHERE id = v_lead.id;
  END IF;
  RETURN QUERY SELECT v_lead.magnet, v_lead.segment;
END
$$;

-- Unsubscribe (the emailed link and the RFC 8058 one-click POST). The address and name go at once; the
-- hash stays so the address is never mailed again. True when the token is known (again: still true).
CREATE OR REPLACE FUNCTION app_lead_unsubscribe(p_token_hash text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  UPDATE marketing_leads l SET unsubscribed_at = coalesce(l.unsubscribed_at, now()), email = NULL, name = NULL, next_send_at = NULL,
         lease_until = NULL, confirm_token_hash = NULL, updated_at = now()
   WHERE l.unsubscribe_token_hash = p_token_hash;
  RETURN FOUND;
END
$$;

-- The nurture emails due now, leased for p_lease_seconds so concurrent sweeps (several API tasks) never
-- take the same lead. A lease that lapses (a crashed task) makes the lead due again.
CREATE OR REPLACE FUNCTION app_lead_claim_due(p_limit integer, p_lease_seconds integer)
  RETURNS TABLE (id uuid, email text, name text, segment text, magnet text, nurture_step integer, confirmed_at timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  RETURN QUERY
    WITH due AS (
      SELECT l.id FROM marketing_leads l
       WHERE l.next_send_at IS NOT NULL AND l.next_send_at <= now() AND (l.lease_until IS NULL OR l.lease_until < now())
       ORDER BY l.next_send_at, l.id
       LIMIT p_limit
       FOR UPDATE SKIP LOCKED
    )
    UPDATE marketing_leads l SET lease_until = now() + make_interval(secs => p_lease_seconds)
      FROM due WHERE l.id = due.id
    RETURNING l.id, l.email, l.name, l.segment, l.magnet, l.nurture_step, l.confirmed_at::timestamptz;
END
$$;

-- A nurture email went out: the lead moves from p_step - 1 to p_step, due again at p_next (null: the
-- series is done). Only from the step it was claimed at, so a replay changes nothing.
CREATE OR REPLACE FUNCTION app_lead_advance(p_id uuid, p_step integer, p_next timestamptz) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  UPDATE marketing_leads l SET nurture_step = p_step, next_send_at = CASE WHEN l.unsubscribed_at IS NULL THEN p_next END, lease_until = NULL,
         last_sent_at = now(), purge_after = now() + interval '12 months', updated_at = now()
   WHERE l.id = p_id AND l.nurture_step = p_step - 1;
  RETURN FOUND;
END
$$;

-- Stop a lead's series without sending (the address is on the do-not-send list, or its step has no email).
CREATE OR REPLACE FUNCTION app_lead_stop(p_id uuid) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ UPDATE marketing_leads SET next_send_at = NULL, lease_until = NULL, updated_at = now() WHERE id = p_id $$;

-- Operators: counts by segment, guide and step (at most 3 x 3 x 11 x 2 x 2 rows). Addresses never.
CREATE OR REPLACE FUNCTION app_ops_leads_summary(p_actor uuid)
  RETURNS TABLE (segment text, magnet text, nurture_step integer, confirmed boolean, unsubscribed boolean, leads bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT l.segment, l.magnet, l.nurture_step, l.confirmed_at IS NOT NULL, l.unsubscribed_at IS NOT NULL, count(*)
      FROM marketing_leads l
     GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5;
END
$$;

-- Operators: confirmed leads that still have an address, for the pipeline table's import, a page at a time
-- (oldest first). The caller audits the export.
CREATE OR REPLACE FUNCTION app_ops_leads_export_page(p_actor uuid, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, email text, name text, segment text, magnet text, nurture_step integer, created_at timestamptz, confirmed_at timestamptz,
                 last_sent_at timestamptz, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT l.id, l.email, l.name, l.segment, l.magnet, l.nurture_step, l.created_at::timestamptz, l.confirmed_at::timestamptz, l.last_sent_at::timestamptz, count(*) OVER ()
      FROM marketing_leads l
     WHERE l.confirmed_at IS NOT NULL AND l.email IS NOT NULL
       AND (p_after_at IS NULL OR (l.created_at, l.id) > (p_after_at, p_after_id))
     ORDER BY l.created_at, l.id LIMIT p_limit;
END
$$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_lead_purge()',
    'app_lead_file(uuid, text, text, text, text, text, text, text, text, text)',
    'app_lead_confirm(text, boolean)',
    'app_lead_unsubscribe(text)',
    'app_lead_claim_due(integer, integer)',
    'app_lead_advance(uuid, integer, timestamptz)',
    'app_lead_stop(uuid)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_public', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['app_ops_leads_summary(uuid)', 'app_ops_leads_export_page(uuid, timestamptz, uuid, integer)'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_ops', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
  END LOOP;
END
$$;

COMMIT;
