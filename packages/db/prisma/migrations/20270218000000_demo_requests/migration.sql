-- T-214g (site review item 21): the website's Book a demo form. A visitor leaves a work email, a name, a
-- company, whether they are buying, selling or advising, an industry and an optional note; Pactlab is told
-- and replies. These people are not tenants: the rows carry no organization. Expand-only: two new tables
-- and their functions, re-runnable. Rollback: drop the app_demo_request_* and app_ops_demo_requests_page
-- functions, then both tables.
--
-- Signed-out visitors reach the tables only through SECURITY DEFINER functions owned by `pactlab_public`
-- (as guide requests do, ADR 0077); operators read through `app_ops_demo_requests_page`, owned by
-- `pactlab_ops`. The runtime role has no table privileges at all.
-- Stored: only what the form asks for, plus keyed hashes of the address and the client address (for the
-- rate limits) and the page language. Retention: a request is deleted 12 months after it was made.
BEGIN;

CREATE TABLE IF NOT EXISTS "demo_requests" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "email_hash" CHAR(64) NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "industry" TEXT,
    "note" TEXT,
    "locale" TEXT NOT NULL,
    "ip_hash" CHAR(64) NOT NULL,
    "notified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "demo_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "demo_requests_role_check" CHECK ("role" IN ('BUYING', 'SELLING', 'ADVISING')),
    CONSTRAINT "demo_requests_locale_check" CHECK ("locale" IN ('en', 'de', 'fr', 'ja')),
    CONSTRAINT "demo_requests_text_check" CHECK (
      "email" = lower("email") AND "email" ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length("email") <= 254
      AND length(btrim("name")) BETWEEN 1 AND 120
      AND length(btrim("company")) BETWEEN 1 AND 200
      AND ("industry" IS NULL OR "industry" ~ '^[a-z0-9-]{2,60}$')
      AND ("note" IS NULL OR length("note") BETWEEN 1 AND 1000))
);
CREATE INDEX IF NOT EXISTS "demo_requests_created_idx" ON "demo_requests"("created_at", "id");

-- Each submission, hashed only, for the rate limits (5 a client address an hour, 3 an email a day). Kept a day.
CREATE TABLE IF NOT EXISTS "demo_request_filings" (
    "id" UUID NOT NULL,
    "ip_hash" CHAR(64) NOT NULL,
    "email_hash" CHAR(64) NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "demo_request_filings_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "demo_request_filings_ip_idx" ON "demo_request_filings"("ip_hash", "at");
CREATE INDEX IF NOT EXISTS "demo_request_filings_email_idx" ON "demo_request_filings"("email_hash", "at");

-- Row-level security: forced, and no policy for the runtime role. Only the function owners reach rows.
ALTER TABLE demo_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE demo_request_filings ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_request_filings FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON demo_requests TO pactlab_public;
GRANT SELECT, INSERT, DELETE ON demo_request_filings TO pactlab_public;
GRANT SELECT ON demo_requests TO pactlab_ops;
DROP POLICY IF EXISTS demo_requests_public ON demo_requests;
CREATE POLICY demo_requests_public ON demo_requests FOR ALL TO pactlab_public USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS demo_request_filings_public ON demo_request_filings;
CREATE POLICY demo_request_filings_public ON demo_request_filings FOR ALL TO pactlab_public USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS demo_requests_ops ON demo_requests;
CREATE POLICY demo_requests_ops ON demo_requests FOR SELECT TO pactlab_ops USING (true);

-- Housekeeping, run by every submission: requests after 12 months, filings after a day.
CREATE OR REPLACE FUNCTION app_demo_request_purge() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM demo_requests r WHERE r.created_at < now() - interval '12 months';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  DELETE FROM demo_request_filings f WHERE f.at < now() - interval '1 day';
  RETURN v_deleted;
END
$$;

-- Record a request. True when stored (the caller tells Pactlab); false when rate limited.
CREATE OR REPLACE FUNCTION app_demo_request_file(p_id uuid, p_email text, p_email_hash text, p_name text, p_company text, p_role text,
                                                 p_industry text, p_note text, p_locale text, p_ip_hash text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_demo_request_purge();
  IF (SELECT count(*) FROM demo_request_filings f WHERE f.ip_hash = p_ip_hash AND f.at > now() - interval '1 hour') >= 5
     OR (SELECT count(*) FROM demo_request_filings f WHERE f.email_hash = p_email_hash AND f.at > now() - interval '1 day') >= 3 THEN
    RETURN false;
  END IF;
  INSERT INTO demo_request_filings (id, ip_hash, email_hash) VALUES (uuidv7(), p_ip_hash, p_email_hash);
  INSERT INTO demo_requests (id, email, email_hash, name, company, role, industry, note, locale, ip_hash)
  VALUES (p_id, lower(btrim(p_email)), p_email_hash, btrim(p_name), btrim(p_company), p_role, NULLIF(p_industry, ''),
          NULLIF(btrim(coalesce(p_note, '')), ''), p_locale, p_ip_hash);
  RETURN true;
END
$$;

-- Pactlab was told (the team email went out).
CREATE OR REPLACE FUNCTION app_demo_request_notified(p_id uuid) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ UPDATE demo_requests SET notified_at = now() WHERE id = p_id AND notified_at IS NULL $$;

-- Operators: the requests, newest first, a page at a time.
CREATE OR REPLACE FUNCTION app_ops_demo_requests_page(p_actor uuid, p_before_at timestamptz, p_before_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, email text, name text, company text, role text, industry text, note text, locale text, notified_at timestamptz,
                 created_at timestamptz, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT r.id, r.email, r.name, r.company, r.role, r.industry, r.note, r.locale, r.notified_at::timestamptz, r.created_at::timestamptz, count(*) OVER ()
      FROM demo_requests r
     WHERE (p_before_at IS NULL OR (r.created_at, r.id) < (p_before_at, p_before_id))
     ORDER BY r.created_at DESC, r.id DESC LIMIT p_limit;
END
$$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_demo_request_purge()',
    'app_demo_request_file(uuid, text, text, text, text, text, text, text, text, text)',
    'app_demo_request_notified(uuid)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_public', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
  END LOOP;
  EXECUTE 'ALTER FUNCTION app_ops_demo_requests_page(uuid, timestamptz, uuid, integer) OWNER TO pactlab_ops';
  EXECUTE 'REVOKE ALL ON FUNCTION app_ops_demo_requests_page(uuid, timestamptz, uuid, integer) FROM PUBLIC';
  EXECUTE 'GRANT EXECUTE ON FUNCTION app_ops_demo_requests_page(uuid, timestamptz, uuid, integer) TO pactlab_app';
END
$$;

COMMIT;
