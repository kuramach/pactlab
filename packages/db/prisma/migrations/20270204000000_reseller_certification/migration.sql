-- T-191 (ADR 0073): reseller certification. Tutorial modules, the exam, and the gate on commerce.
-- Expand only: new columns with defaults on resellers, new tables and functions; one existing function
-- (app_reseller_tag_context) is replaced with the same signature so the gate holds in the attribution path
-- itself, for every release calling it.
--
-- The exam bank (with its answers) is repo content read by the API; the database stores only which bank
-- versions are published (with their digest), each attempt's draw (question ids and option order), the
-- answers given and the score. Nothing here returns a correct answer.
--
-- Lifecycle (extends T-093): an application is the applicant; an approved reseller starts IN_TRAINING,
-- passes to CERTIFIED, falls to RECERT_REQUIRED when a new exam version is published, and an operator may
-- set REVOKED (and reinstate). Only CERTIFIED activates commerce: the code and link attribute, deal
-- registrations tag, the kit unlocks. Existing attributions and their commissions are never touched.
-- Resellers created before this migration start IN_TRAINING: they certify before attributing again.
--
-- Rollback: drop the functions created here and restore app_reseller_tag_context from
-- 20270201000000_reseller_program; drop the tables reseller_exam_attempts, reseller_module_progress,
-- reseller_training_videos, reseller_exam_versions; drop the new resellers columns and the policy
-- audit_events_billing_reseller_insert.

ALTER TABLE "resellers"
    ADD COLUMN "certification_state" TEXT NOT NULL DEFAULT 'IN_TRAINING',
    ADD COLUMN "certified_exam_version" INTEGER,
    ADD COLUMN "certified_at" TIMESTAMPTZ(3),
    ADD COLUMN "certified_attempt_id" UUID,
    ADD COLUMN "certification_exempt_version" INTEGER,
    ADD COLUMN "certification_note" TEXT,
    ADD COLUMN "certification_changed_at" TIMESTAMPTZ(3),
    ADD CONSTRAINT "resellers_certification_state_check" CHECK ("certification_state" IN ('IN_TRAINING', 'CERTIFIED', 'RECERT_REQUIRED', 'REVOKED')),
    ADD CONSTRAINT "resellers_certified_check" CHECK ("certification_state" <> 'CERTIFIED' OR "certified_exam_version" IS NOT NULL);

-- A published bank version: its digest is recorded so a published bank is never silently edited.
CREATE TABLE "reseller_exam_versions" (
    "version" INTEGER NOT NULL,
    "bank_sha256" CHAR(64) NOT NULL,
    "published_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_by" UUID,
    CONSTRAINT "reseller_exam_versions_pkey" PRIMARY KEY ("version"),
    CONSTRAINT "reseller_exam_versions_version_check" CHECK ("version" >= 1),
    CONSTRAINT "reseller_exam_versions_sha_check" CHECK ("bank_sha256" ~ '^[0-9a-f]{64}$')
);

-- Only the embed ids live here (Kumar records and uploads; re-recording changes a row, never a deploy).
CREATE TABLE "reseller_training_videos" (
    "module" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "embed_id" TEXT NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reseller_training_videos_pkey" PRIMARY KEY ("module"),
    CONSTRAINT "reseller_training_videos_module_check" CHECK ("module" BETWEEN 1 AND 4),
    CONSTRAINT "reseller_training_videos_embed_check" CHECK (
      ("provider" = 'VIMEO' AND "embed_id" ~ '^[0-9]{1,12}$') OR ("provider" = 'YOUTUBE' AND "embed_id" ~ '^[A-Za-z0-9_-]{11}$'))
);

CREATE TABLE "reseller_module_progress" (
    "reseller_id" UUID NOT NULL,
    "module" INTEGER NOT NULL,
    "via" TEXT NOT NULL,
    "watched_by" UUID NOT NULL,
    "watched_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "reseller_module_progress_pkey" PRIMARY KEY ("reseller_id", "module"),
    CONSTRAINT "reseller_module_progress_reseller_fkey" FOREIGN KEY ("reseller_id") REFERENCES "resellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_module_progress_module_check" CHECK ("module" BETWEEN 1 AND 4),
    CONSTRAINT "reseller_module_progress_via_check" CHECK ("via" IN ('PLAYER', 'MANUAL'))
);

-- Every attempt, kept for audit: the draw, the answers, the score and when. Never shared across resellers.
CREATE TABLE "reseller_exam_attempts" (
    "id" UUID NOT NULL,
    "reseller_id" UUID NOT NULL,
    "exam_version" INTEGER NOT NULL,
    "started_by" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "deadline_at" TIMESTAMPTZ(3) NOT NULL,
    "draw" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "answers" JSONB,
    "score" INTEGER,
    "total" INTEGER,
    "pass_mark" INTEGER,
    "restudy" JSONB,
    "finished_by" UUID,
    "finished_at" TIMESTAMPTZ(3),
    CONSTRAINT "reseller_exam_attempts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reseller_exam_attempts_reseller_fkey" FOREIGN KEY ("reseller_id") REFERENCES "resellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_exam_attempts_version_fkey" FOREIGN KEY ("exam_version") REFERENCES "reseller_exam_versions"("version") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reseller_exam_attempts_status_check" CHECK ("status" IN ('OPEN', 'PASSED', 'FAILED', 'EXPIRED')),
    CONSTRAINT "reseller_exam_attempts_finished_check" CHECK (("status" = 'OPEN') = ("finished_at" IS NULL)),
    CONSTRAINT "reseller_exam_attempts_draw_check" CHECK (jsonb_typeof("draw") = 'array')
);
CREATE UNIQUE INDEX "reseller_exam_attempts_open_key" ON "reseller_exam_attempts"("reseller_id") WHERE "status" = 'OPEN';
CREATE INDEX "reseller_exam_attempts_reseller_idx" ON "reseller_exam_attempts"("reseller_id", "started_at", "id");

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['reseller_exam_versions', 'reseller_training_videos', 'reseller_module_progress', 'reseller_exam_attempts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO pactlab_billing', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO pactlab_billing USING (true) WITH CHECK (true)', t || '_billing', t);
  END LOOP;
END
$$;
GRANT DELETE ON reseller_training_videos TO pactlab_billing;
CREATE POLICY audit_events_billing_reseller_insert ON audit_events FOR INSERT TO pactlab_billing WITH CHECK (action LIKE 'reseller.certification_%');

-- Bank version 1 as filed with T-191 (apps/api/src/resellers/certification/banks/v1.json). Its digest is
-- pinned here and by a test, so the file can never change under the record.
INSERT INTO reseller_exam_versions (version, bank_sha256) VALUES (1, '9f56e478a78898536e3e78958b4bde7b75f49108cad5651cf0ccc192b8121608');

-- ---------------------------------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------------------------------

CREATE FUNCTION app_reseller_exam_current() RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ SELECT max(version) FROM reseller_exam_versions $$;

-- An operator's certification action is audited under the operator's own organization (as pricing's are).
CREATE FUNCTION app_reseller_ops_audit(p_actor uuid, p_action text, p_target_type text, p_target text) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT app_billing_audit(m.organization_id, p_actor, p_action, p_target_type, p_target)
      FROM organization_memberships m WHERE m.user_id = p_actor AND m.status = 'ACTIVE' ORDER BY m.organization_id LIMIT 1
  $$;

CREATE FUNCTION app_reseller_is_member(p_user uuid, p_reseller uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ SELECT EXISTS (SELECT 1 FROM reseller_members m WHERE m.user_id = p_user AND m.reseller_id = p_reseller) $$;

-- An attempt left open past its limit (and a minute's grace) is closed as expired: a failure, at its deadline.
CREATE FUNCTION app_reseller_attempts_expire(p_reseller uuid, p_now timestamptz) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid;
  v_count integer := 0;
BEGIN
  FOR v_id IN
    UPDATE reseller_exam_attempts SET status = 'EXPIRED', finished_at = deadline_at
     WHERE reseller_id = p_reseller AND status = 'OPEN' AND p_now > deadline_at + interval '1 minute' RETURNING id
  LOOP
    PERFORM app_reseller_event(p_reseller, NULL, 'reseller.certification_expired', v_id::text);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END
$$;

-- The reseller's certification as one record: state, versions, the cooldown's start, the open attempt.
CREATE FUNCTION app_reseller_certification(p_reseller uuid)
  RETURNS TABLE (state text, certified_version integer, certified_at timestamptz, certified_attempt uuid, exempt_version integer, note text,
                 current_version integer, last_failed_at timestamptz, open_attempt uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT r.certification_state, r.certified_exam_version, r.certified_at, r.certified_attempt_id, r.certification_exempt_version, r.certification_note,
           app_reseller_exam_current(),
           -- The cooldown runs from the latest finished attempt when it was not a pass.
           (SELECT CASE WHEN x.status = 'PASSED' THEN NULL ELSE x.finished_at END
              FROM (SELECT a.status, a.finished_at FROM reseller_exam_attempts a WHERE a.reseller_id = r.id AND a.status <> 'OPEN'
                     ORDER BY a.finished_at DESC, a.id DESC LIMIT 1) x),
           (SELECT a.id FROM reseller_exam_attempts a WHERE a.reseller_id = r.id AND a.status = 'OPEN')
      FROM resellers r WHERE r.id = p_reseller
  $$;

-- The four modules: the embed (when Kumar has uploaded it) and whether the reseller has watched it.
CREATE FUNCTION app_reseller_training(p_reseller uuid)
  RETURNS TABLE (module integer, provider text, embed_id text, watched_at timestamptz, via text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT g.n, v.provider, v.embed_id, p.watched_at, p.via
      FROM generate_series(1, 4) AS g(n)
      LEFT JOIN reseller_training_videos v ON v.module = g.n
      LEFT JOIN reseller_module_progress p ON p.reseller_id = p_reseller AND p.module = g.n
     ORDER BY g.n
  $$;

-- Mark a module watched, in sequence: module N+1 only once module N is. Watching again changes nothing.
CREATE FUNCTION app_reseller_module_watched(p_user uuid, p_reseller uuid, p_module integer, p_via text, p_now timestamptz) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_inserted boolean;
BEGIN
  IF NOT app_reseller_is_member(p_user, p_reseller) OR p_module NOT BETWEEN 1 AND 4 OR p_via NOT IN ('PLAYER', 'MANUAL') THEN RETURN false; END IF;
  IF p_module > 1 AND NOT EXISTS (SELECT 1 FROM reseller_module_progress p WHERE p.reseller_id = p_reseller AND p.module = p_module - 1) THEN RETURN false; END IF;
  INSERT INTO reseller_module_progress (reseller_id, module, via, watched_by, watched_at) VALUES (p_reseller, p_module, p_via, p_user, p_now) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted THEN
    PERFORM app_reseller_event(p_reseller, p_user, 'reseller.certification_module_watched', p_module::text, NULL, jsonb_build_object('via', p_via));
  END IF;
  RETURN true;
END
$$;

-- Start an attempt on the current version with the draw the API made. The API decides eligibility
-- (@pactlab/domain examEligibility); this re-checks it under the reseller's row lock. Null when refused.
CREATE FUNCTION app_reseller_attempt_start(p_user uuid, p_reseller uuid, p_version integer, p_draw jsonb, p_minutes integer, p_cooldown_hours integer, p_now timestamptz) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_reseller resellers%ROWTYPE;
  v_last reseller_exam_attempts%ROWTYPE;
  v_id uuid := uuidv7();
BEGIN
  IF NOT app_reseller_is_member(p_user, p_reseller) THEN RETURN NULL; END IF;
  SELECT r.* INTO v_reseller FROM resellers r WHERE r.id = p_reseller FOR UPDATE;
  PERFORM app_reseller_attempts_expire(p_reseller, p_now);
  IF p_version IS DISTINCT FROM app_reseller_exam_current() OR v_reseller.certification_state = 'REVOKED'
     OR (v_reseller.certification_state = 'CERTIFIED' AND v_reseller.certified_exam_version = p_version)
     OR (SELECT count(*) FROM reseller_module_progress p WHERE p.reseller_id = p_reseller) < 4
     OR EXISTS (SELECT 1 FROM reseller_exam_attempts a WHERE a.reseller_id = p_reseller AND a.status = 'OPEN') THEN
    RETURN NULL;
  END IF;
  SELECT a.* INTO v_last FROM reseller_exam_attempts a WHERE a.reseller_id = p_reseller AND a.status <> 'OPEN' ORDER BY a.finished_at DESC, a.id DESC LIMIT 1;
  IF FOUND AND v_last.status <> 'PASSED' AND p_now < v_last.finished_at + make_interval(hours => p_cooldown_hours) THEN RETURN NULL; END IF;
  INSERT INTO reseller_exam_attempts (id, reseller_id, exam_version, started_by, started_at, deadline_at, draw)
  VALUES (v_id, p_reseller, p_version, p_user, p_now, p_now + make_interval(mins => p_minutes), p_draw);
  PERFORM app_reseller_event(p_reseller, p_user, 'reseller.certification_attempt_started', v_id::text, NULL, jsonb_build_object('version', p_version));
  RETURN v_id;
END
$$;

-- One attempt of the reseller's (the draw is read by the API to render and grade it; never the answers key).
CREATE FUNCTION app_reseller_attempt(p_reseller uuid, p_attempt uuid)
  RETURNS TABLE (id uuid, exam_version integer, status text, started_at timestamptz, deadline_at timestamptz, draw jsonb, score integer, total integer, pass_mark integer,
                 restudy jsonb, finished_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT a.id, a.exam_version, a.status, a.started_at, a.deadline_at, a.draw, a.score, a.total, a.pass_mark, a.restudy, a.finished_at
      FROM reseller_exam_attempts a WHERE a.reseller_id = p_reseller AND a.id = p_attempt
  $$;

-- Record the graded answers once. A pass on the current version certifies (stamped with the version and
-- the date); a pass on a version superseded during the attempt leaves re-certification required.
CREATE FUNCTION app_reseller_attempt_finish(p_user uuid, p_reseller uuid, p_attempt uuid, p_answers jsonb, p_score integer, p_total integer, p_pass_mark integer,
                                            p_restudy jsonb, p_status text, p_now timestamptz) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_attempt reseller_exam_attempts%ROWTYPE;
  v_state text;
BEGIN
  IF NOT app_reseller_is_member(p_user, p_reseller) OR p_status NOT IN ('PASSED', 'FAILED', 'EXPIRED') THEN RETURN false; END IF;
  PERFORM 1 FROM resellers r WHERE r.id = p_reseller FOR UPDATE;
  SELECT a.* INTO v_attempt FROM reseller_exam_attempts a WHERE a.id = p_attempt AND a.reseller_id = p_reseller AND a.status = 'OPEN' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE reseller_exam_attempts
     SET status = p_status, answers = p_answers, score = p_score, total = p_total, pass_mark = p_pass_mark, restudy = p_restudy, finished_by = p_user,
         finished_at = CASE WHEN p_status = 'EXPIRED' THEN deadline_at ELSE p_now END
   WHERE id = p_attempt;
  IF p_status = 'PASSED' THEN
    SELECT CASE WHEN v_attempt.exam_version = app_reseller_exam_current() THEN 'CERTIFIED' ELSE 'RECERT_REQUIRED' END INTO v_state;
    UPDATE resellers
       SET certification_state = v_state, certified_exam_version = v_attempt.exam_version, certified_at = p_now, certified_attempt_id = p_attempt,
           certification_exempt_version = NULL, certification_note = NULL, certification_changed_at = p_now
     WHERE id = p_reseller AND certification_state IN ('IN_TRAINING', 'RECERT_REQUIRED');
  END IF;
  PERFORM app_reseller_event(p_reseller, p_user, 'reseller.certification_' || lower(p_status), p_attempt::text, NULL,
                             jsonb_build_object('version', v_attempt.exam_version, 'score', p_score, 'total', p_total));
  RETURN true;
END
$$;

-- Attempt history, newest first, without draws or answers. Bounded (a reseller rarely sits more than a few).
CREATE FUNCTION app_reseller_attempts(p_reseller uuid, p_limit integer)
  RETURNS TABLE (id uuid, exam_version integer, status text, started_at timestamptz, finished_at timestamptz, score integer, total integer, pass_mark integer, restudy jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT a.id, a.exam_version, a.status, a.started_at, a.finished_at, a.score, a.total, a.pass_mark, a.restudy
      FROM reseller_exam_attempts a WHERE a.reseller_id = p_reseller ORDER BY a.started_at DESC, a.id DESC LIMIT least(greatest(p_limit, 1), 100)
  $$;

-- The published versions, newest first (a handful over the program's life).
CREATE FUNCTION app_reseller_exam_versions()
  RETURNS TABLE (version integer, bank_sha256 text, published_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ SELECT v.version, v.bank_sha256::text, v.published_at FROM reseller_exam_versions v ORDER BY v.version DESC LIMIT 100 $$;

-- Operator: publish the next bank version. Every CERTIFIED reseller moves to RECERT_REQUIRED (new-client
-- attribution pauses until they pass it; existing clients and commissions are untouched). Returns how many
-- moved, or null when the version is not the next one.
CREATE FUNCTION app_reseller_exam_publish(p_actor uuid, p_version integer, p_sha text, p_now timestamptz) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_id uuid;
  v_count integer := 0;
BEGIN
  PERFORM app_ops_require(p_actor);
  LOCK TABLE reseller_exam_versions IN EXCLUSIVE MODE;
  IF p_version <= coalesce(app_reseller_exam_current(), 0) THEN RETURN NULL; END IF;
  INSERT INTO reseller_exam_versions (version, bank_sha256, published_at, published_by) VALUES (p_version, p_sha, p_now, p_actor);
  FOR v_id IN
    UPDATE resellers SET certification_state = 'RECERT_REQUIRED', certification_exempt_version = NULL, certification_note = NULL, certification_changed_at = p_now
     WHERE certification_state = 'CERTIFIED' RETURNING id
  LOOP
    PERFORM app_reseller_event(v_id, p_actor, 'reseller.certification_recert_required', p_version::text);
    v_count := v_count + 1;
  END LOOP;
  PERFORM app_reseller_ops_audit(p_actor, 'reseller.certification_published', 'reseller_exam_version', p_version::text);
  RETURN v_count;
END
$$;

-- Operator: revoke, reinstate, or exempt one reseller from re-certification, always with a reason.
-- Returns the new state, or null when the action does not apply. Audited and on the reseller's own trail.
CREATE FUNCTION app_reseller_certification_set(p_actor uuid, p_reseller uuid, p_action text, p_reason text, p_now timestamptz) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_reseller resellers%ROWTYPE;
  v_current integer := app_reseller_exam_current();
  v_state text;
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  PERFORM app_ops_require(p_actor);
  IF length(v_reason) < 3 OR p_action NOT IN ('REVOKE', 'REINSTATE', 'EXEMPT') THEN RETURN NULL; END IF;
  SELECT r.* INTO v_reseller FROM resellers r WHERE r.id = p_reseller FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_action = 'REVOKE' THEN
    IF v_reseller.certification_state = 'REVOKED' THEN RETURN NULL; END IF;
    v_state := 'REVOKED';
    UPDATE resellers SET certification_state = v_state, certification_note = v_reason, certification_changed_at = p_now WHERE id = p_reseller;
  ELSIF p_action = 'REINSTATE' THEN
    IF v_reseller.certification_state <> 'REVOKED' THEN RETURN NULL; END IF;
    v_state := CASE
      WHEN v_reseller.certified_exam_version IS NOT NULL AND (v_reseller.certified_exam_version = v_current OR v_reseller.certification_exempt_version = v_current) THEN 'CERTIFIED'
      WHEN v_reseller.certified_exam_version IS NOT NULL THEN 'RECERT_REQUIRED'
      ELSE 'IN_TRAINING' END;
    UPDATE resellers SET certification_state = v_state, certification_note = v_reason, certification_changed_at = p_now WHERE id = p_reseller;
  ELSE
    IF v_reseller.certification_state <> 'RECERT_REQUIRED' THEN RETURN NULL; END IF;
    v_state := 'CERTIFIED';
    UPDATE resellers SET certification_state = v_state, certification_exempt_version = v_current, certification_note = v_reason, certification_changed_at = p_now WHERE id = p_reseller;
  END IF;
  PERFORM app_reseller_event(p_reseller, p_actor, 'reseller.certification_' || CASE p_action WHEN 'REVOKE' THEN 'revoked' WHEN 'REINSTATE' THEN 'reinstated' ELSE 'exempted' END,
                             p_reseller::text, NULL, jsonb_build_object('reason', v_reason, 'state', v_state));
  PERFORM app_reseller_ops_audit(p_actor, 'reseller.certification_' || CASE p_action WHEN 'REVOKE' THEN 'revoked' WHEN 'REINSTATE' THEN 'reinstated' ELSE 'exempted' END,
                                 'reseller', p_reseller::text);
  RETURN v_state;
END
$$;

-- Operator: resellers by certification state, with their latest attempt and how many they sat.
CREATE FUNCTION app_reseller_certification_admin_page(p_actor uuid, p_state text, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, name text, code text, state text, certified_version integer, certified_at timestamptz, exempt_version integer, note text,
                 attempts bigint, last_status text, last_score integer, last_total integer, last_at timestamptz, created_at timestamptz, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT r.id, r.name, r.code, r.certification_state, r.certified_exam_version, r.certified_at, r.certification_exempt_version, r.certification_note,
           (SELECT count(*) FROM reseller_exam_attempts a WHERE a.reseller_id = r.id), l.status, l.score, l.total, l.started_at, r.created_at, count(*) OVER ()
      FROM resellers r
      LEFT JOIN LATERAL (SELECT a.status, a.score, a.total, a.started_at FROM reseller_exam_attempts a WHERE a.reseller_id = r.id ORDER BY a.started_at DESC, a.id DESC LIMIT 1) l ON true
     WHERE (p_state IS NULL OR r.certification_state = p_state) AND (p_after_at IS NULL OR (r.created_at, r.id) < (p_after_at, p_after_id))
     ORDER BY r.created_at DESC, r.id DESC LIMIT p_limit;
END
$$;

CREATE FUNCTION app_reseller_attempts_admin(p_actor uuid, p_reseller uuid, p_limit integer)
  RETURNS TABLE (id uuid, exam_version integer, status text, started_at timestamptz, finished_at timestamptz, score integer, total integer, pass_mark integer, restudy jsonb)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY SELECT * FROM app_reseller_attempts(p_reseller, p_limit);
END
$$;

-- Operator: a module's embed (provider and id only), or none. Re-recording a module is a new id here.
CREATE FUNCTION app_reseller_training_video_set(p_actor uuid, p_module integer, p_provider text, p_embed text, p_now timestamptz) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  IF p_module NOT BETWEEN 1 AND 4 THEN RETURN false; END IF;
  IF p_provider IS NULL THEN
    DELETE FROM reseller_training_videos WHERE module = p_module;
  ELSE
    INSERT INTO reseller_training_videos (module, provider, embed_id, updated_by, updated_at) VALUES (p_module, p_provider, p_embed, p_actor, p_now)
    ON CONFLICT (module) DO UPDATE SET provider = excluded.provider, embed_id = excluded.embed_id, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  END IF;
  PERFORM app_reseller_ops_audit(p_actor, 'reseller.certification_video_set', 'reseller_training_module', p_module::text);
  RETURN true;
END
$$;

-- The referral link (/r/<code>) resolves only for a code that attributes now. Says nothing else.
CREATE FUNCTION app_reseller_code_active(p_code text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT EXISTS (SELECT 1 FROM resellers r WHERE r.code = upper(btrim(p_code)) AND r.code_status = 'ACTIVE' AND r.standing = 'ACTIVE' AND r.certification_state = 'CERTIFIED')
  $$;

-- The gate in the attribution path itself (T-191): a code is valid only for a certified reseller, and a
-- registration carries whether its reseller may attribute now. Same signature as T-093's.
CREATE OR REPLACE FUNCTION app_reseller_tag_context(p_customer uuid, p_code text)
  RETURNS TABLE (existing_reseller uuid, existing_source text, code_reseller uuid, code_valid boolean, customer_created_at timestamptz, owner_user_ids uuid[], owner_domains text[],
                 registrations jsonb, principals jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    WITH owners AS (
      SELECT m.user_id, lower(split_part(u.email, '@', 2)) AS domain FROM organization_memberships m JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = p_customer AND m.status = 'ACTIVE' AND m.role IN ('ORG_OWNER', 'ORG_ADMIN')
    ), coded AS (
      SELECT r.id, (r.code_status = 'ACTIVE' AND r.standing = 'ACTIVE' AND r.certification_state = 'CERTIFIED') AS valid FROM resellers r WHERE p_code IS NOT NULL AND r.code = upper(btrim(p_code))
    ), regs AS (
      SELECT g.*, (r.certification_state = 'CERTIFIED') AS active FROM reseller_deal_registrations g JOIN resellers r ON r.id = g.reseller_id
       WHERE g.status = 'APPROVED' AND g.prospect_domain IN (SELECT domain FROM owners)
    ), involved AS (
      SELECT id FROM coded UNION SELECT reseller_id FROM regs
    )
    SELECT a.reseller_id, a.source, (SELECT id FROM coded), (SELECT valid FROM coded), o.created_at,
           coalesce((SELECT array_agg(user_id) FROM owners), ARRAY[]::uuid[]), coalesce((SELECT array_agg(DISTINCT domain) FROM owners), ARRAY[]::text[]),
           coalesce((SELECT jsonb_agg(jsonb_build_object('id', g.id, 'resellerId', g.reseller_id, 'status', g.status, 'prospectDomain', g.prospect_domain, 'approvedAt', g.decided_at, 'expiresAt', g.expires_at, 'active', g.active)) FROM regs g), '[]'),
           coalesce((SELECT jsonb_agg(jsonb_build_object('resellerId', i.id,
              'userIds', coalesce((SELECT jsonb_agg(mm.user_id) FROM reseller_members mm WHERE mm.reseller_id = i.id), '[]'),
              'organizationIds', coalesce((SELECT jsonb_agg(DISTINCT om.organization_id) FROM reseller_members mm JOIN organization_memberships om ON om.user_id = mm.user_id AND om.status = 'ACTIVE' AND om.role IN ('ORG_OWNER', 'ORG_ADMIN') WHERE mm.reseller_id = i.id), '[]')))
              FROM involved i), '[]')
      FROM organizations o LEFT JOIN reseller_attributions a ON a.customer_org_id = o.id
     WHERE o.id = p_customer
  $$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_reseller_exam_current()', 'app_reseller_ops_audit(uuid, text, text, text)', 'app_reseller_is_member(uuid, uuid)',
    'app_reseller_attempts_expire(uuid, timestamptz)', 'app_reseller_certification(uuid)', 'app_reseller_training(uuid)',
    'app_reseller_module_watched(uuid, uuid, integer, text, timestamptz)',
    'app_reseller_attempt_start(uuid, uuid, integer, jsonb, integer, integer, timestamptz)', 'app_reseller_attempt(uuid, uuid)',
    'app_reseller_attempt_finish(uuid, uuid, uuid, jsonb, integer, integer, integer, jsonb, text, timestamptz)',
    'app_reseller_attempts(uuid, integer)', 'app_reseller_exam_versions()', 'app_reseller_exam_publish(uuid, integer, text, timestamptz)',
    'app_reseller_certification_set(uuid, uuid, text, text, timestamptz)',
    'app_reseller_certification_admin_page(uuid, text, timestamptz, uuid, integer)', 'app_reseller_attempts_admin(uuid, uuid, integer)',
    'app_reseller_training_video_set(uuid, integer, text, text, timestamptz)', 'app_reseller_code_active(text)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_billing', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    IF fn NOT LIKE 'app_reseller_ops_audit(%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
    END IF;
  END LOOP;
END
$$;
