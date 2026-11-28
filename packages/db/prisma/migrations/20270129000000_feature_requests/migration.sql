-- T-176: feature requests from chat become triageable proposals. Expand only.
--
-- A proposal is product feedback, never pact data. Like the bug inbox (T-072) the tables are reached
-- only through SECURITY DEFINER functions owned by `pactlab_ops`; the runtime role has no table grants.
-- Requesters (a signed-in person, or a site visitor who gave an email) are rows in
-- `feature_request_supporters`, so a near-duplicate attaches to one proposal instead of making a new one.

CREATE SEQUENCE "feature_request_number_seq";

CREATE TABLE "feature_requests" (
    "id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "excerpt" JSONB NOT NULL DEFAULT '[]',
    "tokens" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    -- Suggested by similarity at submit time; only a triager's merge acts on it.
    "similar_to" UUID,
    "merged_into" UUID,
    "decision_reason" TEXT,
    "info_question" TEXT,
    "info_reply" TEXT,
    "task_draft" JSONB,
    "task_id" TEXT,
    "task_file" TEXT,
    "pr_url" TEXT,
    "whats_new_url" TEXT,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feature_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "feature_requests_surface_check" CHECK ("surface" IN ('SITE', 'APP')),
    CONSTRAINT "feature_requests_status_check" CHECK ("status" IN ('SUBMITTED', 'IN_TRIAGE', 'NEEDS_INFO', 'APPROVAL_PENDING', 'APPROVED', 'DECLINED', 'MERGED', 'SHIPPED')),
    CONSTRAINT "feature_requests_title_check" CHECK (length("title") BETWEEN 3 AND 200),
    CONSTRAINT "feature_requests_description_check" CHECK (length("description") <= 4000),
    CONSTRAINT "feature_requests_reason_check" CHECK ("decision_reason" IS NULL OR length("decision_reason") <= 500),
    CONSTRAINT "feature_requests_similar_fkey" FOREIGN KEY ("similar_to") REFERENCES "feature_requests"("id") ON DELETE SET NULL,
    CONSTRAINT "feature_requests_merged_fkey" FOREIGN KEY ("merged_into") REFERENCES "feature_requests"("id") ON DELETE SET NULL
);
CREATE UNIQUE INDEX "feature_requests_number_key" ON "feature_requests"("number");
CREATE INDEX "feature_requests_status_idx" ON "feature_requests"("status", "created_at");

CREATE TABLE "feature_request_supporters" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "user_id" UUID,
    "organization_id" UUID,
    "email" TEXT,
    "locale" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feature_request_supporters_pkey" PRIMARY KEY ("id"),
    -- Anonymous drive-by requests are not stored: a person or a follow-up address is required.
    CONSTRAINT "feature_request_supporters_who_check" CHECK ("user_id" IS NOT NULL OR "email" IS NOT NULL),
    CONSTRAINT "feature_request_supporters_request_fkey" FOREIGN KEY ("request_id") REFERENCES "feature_requests"("id") ON DELETE CASCADE,
    CONSTRAINT "feature_request_supporters_organization_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "feature_request_supporters_user_key" ON "feature_request_supporters"("request_id", "user_id") WHERE "user_id" IS NOT NULL;
CREATE UNIQUE INDEX "feature_request_supporters_email_key" ON "feature_request_supporters"("request_id", "email") WHERE "user_id" IS NULL;
CREATE INDEX "feature_request_supporters_user_idx" ON "feature_request_supporters"("user_id", "created_at");

ALTER TABLE feature_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE feature_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE feature_request_supporters ENABLE ROW LEVEL SECURITY;
ALTER TABLE feature_request_supporters FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON feature_requests TO pactlab_ops;
GRANT SELECT, INSERT, UPDATE, DELETE ON feature_request_supporters TO pactlab_ops;
GRANT USAGE ON SEQUENCE feature_request_number_seq TO pactlab_ops;
CREATE POLICY feature_requests_ops ON feature_requests FOR ALL TO pactlab_ops USING (true) WITH CHECK (true);
CREATE POLICY feature_request_supporters_ops ON feature_request_supporters FOR ALL TO pactlab_ops USING (true) WITH CHECK (true);

DROP POLICY audit_events_ops ON audit_events;
CREATE POLICY audit_events_ops ON audit_events FOR ALL TO pactlab_ops USING (true)
  WITH CHECK (actor_user_id IS NULL OR action LIKE 'org.%' OR action LIKE 'member.%' OR action LIKE 'bug.%' OR action LIKE 'operator.%' OR action LIKE 'demo.%' OR action LIKE 'feature_request.%');

-- Similarity ------------------------------------------------------------------

CREATE FUNCTION app_feature_request_tokens(p_text text) RETURNS text[]
  LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public
  AS $$
    SELECT coalesce(array_agg(DISTINCT t), ARRAY[]::text[])
      FROM unnest(regexp_split_to_array(lower(coalesce(p_text, '')), '[^[:alnum:]]+')) AS t
     WHERE length(t) > 2
       AND t <> ALL (ARRAY['the','and','for','with','that','this','you','your','can','could','would','should','please','want','like','able','have','has','need','add','allow','also','more','have','into','from','when','where','what','make','use','using','there'])
$$;

CREATE FUNCTION app_feature_request_similarity(p_a text[], p_b text[]) RETURNS numeric
  LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public
  AS $$
    SELECT CASE WHEN cardinality(p_a) = 0 OR cardinality(p_b) = 0 THEN 0::numeric
      ELSE (SELECT count(*) FROM (SELECT unnest(p_a) INTERSECT SELECT unnest(p_b)) i)::numeric
         / (SELECT count(*) FROM (SELECT unnest(p_a) UNION SELECT unnest(p_b)) u) END
$$;

-- Emails of everyone attached to a proposal: a visitor's address, or a signed-in person's own.
CREATE FUNCTION app_feature_request_emails(p_id uuid) RETURNS text[]
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT coalesce(array_agg(DISTINCT lower(e)) FILTER (WHERE e IS NOT NULL), ARRAY[]::text[])
      FROM (SELECT coalesce(u.email, s.email) AS e FROM feature_request_supporters s LEFT JOIN users u ON u.id = s.user_id WHERE s.request_id = p_id) x
$$;

-- Submit (the chat hand-off) ---------------------------------------------------

-- The same requester asking again returns their proposal; a similar proposal of someone else is only
-- *suggested* (similar_to) for the triager to confirm. A decline with its reason comes back so the
-- earlier decision resurfaces.
CREATE FUNCTION app_feature_request_submit(
  p_surface text, p_locale text, p_page text, p_title text, p_description text, p_excerpt jsonb, p_user uuid, p_org uuid, p_email text
) RETURNS TABLE (id uuid, number integer, created boolean, similar_to uuid, earlier_status text, earlier_reason text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_tokens text[] := app_feature_request_tokens(p_title || ' ' || p_description);
  v_same feature_requests%ROWTYPE;
  v_near feature_requests%ROWTYPE;
  v_id uuid := uuidv7();
  v_number integer;
BEGIN
  IF p_user IS NULL AND v_email IS NULL THEN RAISE EXCEPTION 'a requester is required' USING ERRCODE = '22023'; END IF;
  IF p_user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = p_org AND m.user_id = p_user) THEN
    RAISE EXCEPTION 'requester is not a member' USING ERRCODE = '42501';
  END IF;

  SELECT r.* INTO v_same FROM feature_requests r JOIN feature_request_supporters s ON s.request_id = r.id
   WHERE r.status <> 'MERGED' AND ((p_user IS NOT NULL AND s.user_id = p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.email = v_email))
     AND app_feature_request_similarity(r.tokens, v_tokens) >= 0.6
   ORDER BY r.created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN QUERY SELECT v_same.id, v_same.number, false, v_same.similar_to,
      CASE WHEN v_same.status IN ('DECLINED', 'APPROVED', 'SHIPPED') THEN v_same.status END, v_same.decision_reason;
    RETURN;
  END IF;

  SELECT r.* INTO v_near FROM feature_requests r
   WHERE r.status <> 'MERGED' AND app_feature_request_similarity(r.tokens, v_tokens) >= 0.45
   ORDER BY app_feature_request_similarity(r.tokens, v_tokens) DESC, r.created_at LIMIT 1;

  v_number := nextval('feature_request_number_seq');
  INSERT INTO feature_requests (id, number, title, description, surface, locale, page, excerpt, tokens, similar_to)
  VALUES (v_id, v_number, p_title, p_description, p_surface, p_locale, p_page, coalesce(p_excerpt, '[]'::jsonb), v_tokens, v_near.id);
  INSERT INTO feature_request_supporters (id, request_id, user_id, organization_id, email, locale)
  VALUES (uuidv7(), v_id, p_user, CASE WHEN p_user IS NULL THEN NULL ELSE p_org END, CASE WHEN p_user IS NULL THEN v_email END, p_locale);
  IF p_user IS NOT NULL THEN PERFORM app_ops_audit(p_user, p_org, 'feature_request.submitted', 'feature_request', v_id); END IF;
  RETURN QUERY SELECT v_id, v_number, true, v_near.id,
    CASE WHEN v_near.status IN ('DECLINED', 'APPROVED', 'SHIPPED') THEN v_near.status END, v_near.decision_reason;
END
$$;

-- Operators -------------------------------------------------------------------

CREATE FUNCTION app_feature_request_page(p_actor uuid, p_status text, p_query text, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, number integer, title text, surface text, locale text, page text, status text, supporters bigint, similar_to uuid,
                 similar_number integer, similar_status text, similar_reason text, decision_reason text, task_id text, created_at timestamptz, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    WITH matching AS (
      SELECT r.* FROM feature_requests r
       WHERE (p_status IS NULL OR r.status = p_status)
         AND (p_query IS NULL OR r.title ILIKE '%' || p_query || '%' OR r.description ILIKE '%' || p_query || '%' OR r.decision_reason ILIKE '%' || p_query || '%')
    )
    SELECT r.id, r.number, r.title, r.surface, r.locale, r.page, r.status,
           (SELECT count(*) FROM feature_request_supporters s WHERE s.request_id = r.id),
           r.similar_to, o.number, o.status, o.decision_reason, r.decision_reason, r.task_id, r.created_at::timestamptz, (SELECT count(*) FROM matching)
      FROM matching r LEFT JOIN feature_requests o ON o.id = r.similar_to
     WHERE p_after_at IS NULL OR (r.created_at, r.id) < (p_after_at, p_after_id)
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT least(greatest(coalesce(p_limit, 51), 1), 101);
END
$$;

CREATE FUNCTION app_feature_request_get(p_actor uuid, p_id uuid)
  RETURNS TABLE (id uuid, number integer, title text, description text, surface text, locale text, page text, excerpt jsonb, status text, similar_to uuid,
                 merged_into uuid, decision_reason text, info_question text, info_reply text, task_draft jsonb, task_id text, task_file text, pr_url text,
                 whats_new_url text, created_at timestamptz, updated_at timestamptz)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT r.id, r.number, r.title, r.description, r.surface, r.locale, r.page, r.excerpt, r.status, r.similar_to, r.merged_into, r.decision_reason,
           r.info_question, r.info_reply, r.task_draft, r.task_id, r.task_file, r.pr_url, r.whats_new_url, r.created_at::timestamptz, r.updated_at::timestamptz
      FROM feature_requests r WHERE r.id = p_id;
END
$$;

-- bounded: one proposal's own requesters, capped at 200
CREATE FUNCTION app_feature_request_supporters(p_actor uuid, p_id uuid)
  RETURNS TABLE (user_id uuid, organization_name text, email text, locale text, created_at timestamptz)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY
    SELECT s.user_id, o.name, coalesce(u.email, s.email), s.locale, s.created_at::timestamptz
      FROM feature_request_supporters s LEFT JOIN organizations o ON o.id = s.organization_id LEFT JOIN users u ON u.id = s.user_id
     WHERE s.request_id = p_id ORDER BY s.created_at, s.id LIMIT 200;
END
$$;

-- start (-> IN_TRIAGE), reject (-> DECLINED, reason optional), ask (-> NEEDS_INFO, the question), reopen (a reply received -> IN_TRIAGE).
CREATE FUNCTION app_feature_request_decide(p_actor uuid, p_id uuid, p_action text, p_text text)
  RETURNS TABLE (outcome text, number integer, title text, emails text[])
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE
  v_r feature_requests%ROWTYPE;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v_to text;
BEGIN
  PERFORM app_ops_require(p_actor);
  IF p_action NOT IN ('start', 'reject', 'ask', 'reopen') THEN RAISE EXCEPTION 'bad action' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_r FROM feature_requests r WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not-found'::text, NULL::integer, NULL::text, ARRAY[]::text[]; RETURN; END IF;
  IF p_action = 'ask' AND v_text IS NULL THEN RAISE EXCEPTION 'a question is required' USING ERRCODE = '22023'; END IF;
  IF v_r.status <> ALL (CASE p_action WHEN 'start' THEN ARRAY['SUBMITTED', 'NEEDS_INFO'] WHEN 'reject' THEN ARRAY['SUBMITTED', 'IN_TRIAGE', 'NEEDS_INFO']
                                       WHEN 'ask' THEN ARRAY['SUBMITTED', 'IN_TRIAGE'] ELSE ARRAY['NEEDS_INFO'] END) THEN
    RETURN QUERY SELECT 'invalid-state'::text, v_r.number, v_r.title, ARRAY[]::text[]; RETURN;
  END IF;
  v_to := CASE p_action WHEN 'start' THEN 'IN_TRIAGE' WHEN 'reopen' THEN 'IN_TRIAGE' WHEN 'reject' THEN 'DECLINED' ELSE 'NEEDS_INFO' END;
  UPDATE feature_requests r SET status = v_to, updated_at = now(),
         decision_reason = CASE WHEN p_action = 'reject' THEN v_text ELSE r.decision_reason END,
         decided_by = CASE WHEN p_action = 'reject' THEN p_actor ELSE r.decided_by END,
         decided_at = CASE WHEN p_action = 'reject' THEN now() ELSE r.decided_at END,
         info_question = CASE WHEN p_action = 'ask' THEN v_text ELSE r.info_question END,
         info_reply = CASE WHEN p_action = 'reopen' THEN v_text ELSE r.info_reply END
   WHERE r.id = p_id;
  PERFORM app_feature_request_audit(p_actor, p_id, 'feature_request.' || CASE p_action WHEN 'start' THEN 'triage_started' WHEN 'reject' THEN 'declined' WHEN 'ask' THEN 'info_requested' ELSE 'reopened' END);
  RETURN QUERY SELECT 'changed'::text, v_r.number, v_r.title, CASE WHEN p_action IN ('reject', 'ask') THEN app_feature_request_emails(p_id) ELSE ARRAY[]::text[] END;
END
$$;

-- Audit under the first attached organization (a site-only request has none: the operator's own).
CREATE FUNCTION app_feature_request_audit(p_actor uuid, p_id uuid, p_action text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE v_org uuid;
BEGIN
  SELECT s.organization_id INTO v_org FROM feature_request_supporters s WHERE s.request_id = p_id AND s.organization_id IS NOT NULL ORDER BY s.created_at LIMIT 1;
  IF v_org IS NULL AND p_actor IS NOT NULL THEN
    SELECT m.organization_id INTO v_org FROM organization_memberships m WHERE m.user_id = p_actor ORDER BY m.created_at LIMIT 1;
  END IF;
  IF v_org IS NOT NULL THEN PERFORM app_ops_audit(p_actor, v_org, p_action, 'feature_request', p_id); END IF;
END
$$;

-- Fold a duplicate into the proposal the triager confirms: its requesters are attached, never lost.
CREATE FUNCTION app_feature_request_merge(p_actor uuid, p_id uuid, p_into uuid)
  RETURNS TABLE (outcome text, supporters bigint)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE
  v_from feature_requests%ROWTYPE;
  v_to feature_requests%ROWTYPE;
BEGIN
  PERFORM app_ops_require(p_actor);
  IF p_id = p_into THEN RETURN QUERY SELECT 'invalid-state'::text, 0::bigint; RETURN; END IF;
  SELECT * INTO v_from FROM feature_requests r WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not-found'::text, 0::bigint; RETURN; END IF;
  SELECT * INTO v_to FROM feature_requests r WHERE r.id = p_into FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not-found'::text, 0::bigint; RETURN; END IF;
  IF v_from.status IN ('MERGED', 'APPROVAL_PENDING', 'APPROVED', 'SHIPPED') OR v_to.status = 'MERGED' THEN RETURN QUERY SELECT 'invalid-state'::text, 0::bigint; RETURN; END IF;
  INSERT INTO feature_request_supporters (id, request_id, user_id, organization_id, email, locale, created_at)
    SELECT uuidv7(), p_into, s.user_id, s.organization_id, s.email, s.locale, s.created_at FROM feature_request_supporters s WHERE s.request_id = p_id
    ON CONFLICT DO NOTHING;
  DELETE FROM feature_request_supporters WHERE request_id = p_id;
  UPDATE feature_requests r SET status = 'MERGED', merged_into = p_into, updated_at = now() WHERE r.id = p_id;
  UPDATE feature_requests r SET updated_at = now() WHERE r.id = p_into;
  PERFORM app_feature_request_audit(p_actor, p_into, 'feature_request.merged');
  RETURN QUERY SELECT 'changed'::text, (SELECT count(*) FROM feature_request_supporters s WHERE s.request_id = p_into);
END
$$;

-- Approval records Kumar's decision and the task he edited; the task file is written by the repository's
-- triage-to-task workflow, and only that makes the proposal APPROVED (a task exists).
CREATE FUNCTION app_feature_request_approve(p_actor uuid, p_id uuid, p_draft jsonb)
  RETURNS TABLE (outcome text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE v_status text;
BEGIN
  PERFORM app_ops_require(p_actor);
  SELECT r.status INTO v_status FROM feature_requests r WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not-found'::text; RETURN; END IF;
  IF v_status NOT IN ('SUBMITTED', 'IN_TRIAGE', 'NEEDS_INFO', 'APPROVAL_PENDING') THEN RETURN QUERY SELECT 'invalid-state'::text; RETURN; END IF;
  UPDATE feature_requests r SET status = 'APPROVAL_PENDING', task_draft = p_draft, decided_by = p_actor, decided_at = now(), updated_at = now() WHERE r.id = p_id;
  PERFORM app_feature_request_audit(p_actor, p_id, 'feature_request.approved');
  RETURN QUERY SELECT 'changed'::text;
END
$$;

-- The workflow's callback (the API checks its signature): the task now exists. Idempotent.
CREATE FUNCTION app_feature_request_task_filed(p_id uuid, p_task_id text, p_task_file text)
  RETURNS TABLE (outcome text, number integer, title text, emails text[])
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE v_r feature_requests%ROWTYPE;
BEGIN
  IF p_task_id !~ '^T-[0-9]{3,5}[a-z]?$' OR p_task_file !~ '^tasks/[a-z]+/T-[0-9]{3,5}[a-z]?\.md$' THEN RAISE EXCEPTION 'bad task reference' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_r FROM feature_requests r WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not-found'::text, NULL::integer, NULL::text, ARRAY[]::text[]; RETURN; END IF;
  IF v_r.status <> 'APPROVAL_PENDING' THEN RETURN QUERY SELECT 'unchanged'::text, v_r.number, v_r.title, ARRAY[]::text[]; RETURN; END IF;
  UPDATE feature_requests r SET status = 'APPROVED', task_id = p_task_id, task_file = p_task_file, updated_at = now() WHERE r.id = p_id;
  PERFORM app_feature_request_audit(NULL, p_id, 'feature_request.task_filed');
  RETURN QUERY SELECT 'changed'::text, v_r.number, v_r.title, app_feature_request_emails(p_id);
END
$$;

-- An operator records the task by hand (the callback is optional).
CREATE FUNCTION app_feature_request_link_task(p_actor uuid, p_id uuid, p_task_id text, p_task_file text)
  RETURNS TABLE (outcome text, number integer, title text, emails text[])
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN QUERY SELECT * FROM app_feature_request_task_filed(p_id, p_task_id, p_task_file);
END
$$;

-- The PR and, once built, the What's-new card; shipping needs an approved proposal.
CREATE FUNCTION app_feature_request_ship(p_actor uuid, p_id uuid, p_pr_url text, p_whats_new_url text, p_ship boolean)
  RETURNS TABLE (outcome text, number integer, title text, emails text[])
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
DECLARE v_r feature_requests%ROWTYPE;
BEGIN
  PERFORM app_ops_require(p_actor);
  SELECT * INTO v_r FROM feature_requests r WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not-found'::text, NULL::integer, NULL::text, ARRAY[]::text[]; RETURN; END IF;
  IF v_r.status NOT IN ('APPROVED', 'SHIPPED') THEN RETURN QUERY SELECT 'invalid-state'::text, v_r.number, v_r.title, ARRAY[]::text[]; RETURN; END IF;
  UPDATE feature_requests r SET pr_url = coalesce(p_pr_url, r.pr_url), whats_new_url = coalesce(p_whats_new_url, r.whats_new_url),
         status = CASE WHEN p_ship THEN 'SHIPPED' ELSE r.status END, updated_at = now() WHERE r.id = p_id;
  IF p_ship AND v_r.status <> 'SHIPPED' THEN
    PERFORM app_feature_request_audit(p_actor, p_id, 'feature_request.shipped');
    RETURN QUERY SELECT 'changed'::text, v_r.number, v_r.title, app_feature_request_emails(p_id);
  ELSE
    RETURN QUERY SELECT 'changed'::text, v_r.number, v_r.title, ARRAY[]::text[];
  END IF;
END
$$;

-- Requesters ------------------------------------------------------------------

-- The caller's own requests (as a requester or an attached supporter), newest first. Never reasons for
-- anything but a decline, never the excerpt or other requesters.
CREATE FUNCTION app_feature_request_mine_page(p_actor uuid, p_after_at timestamptz, p_after_id uuid, p_limit integer)
  RETURNS TABLE (id uuid, number integer, title text, description text, status text, decision_reason text, info_question text, task_id text,
                 pr_url text, whats_new_url text, created_at timestamptz, updated_at timestamptz, total bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
    WITH matching AS (
      SELECT r.id, r.number, r.title, r.description, r.status, r.decision_reason, r.info_question, r.task_id, r.pr_url, r.whats_new_url, s.created_at AS asked_at, r.updated_at
        FROM feature_requests r JOIN feature_request_supporters s ON s.request_id = r.id
       WHERE s.user_id = p_actor
    )
    SELECT m.id, m.number, m.title, m.description,
           -- An approved proposal waiting for its task file still reads as in triage: "approved" means a task exists.
           CASE m.status WHEN 'APPROVAL_PENDING' THEN 'IN_TRIAGE' ELSE m.status END,
           CASE WHEN m.status = 'DECLINED' THEN m.decision_reason END,
           CASE WHEN m.status = 'NEEDS_INFO' THEN m.info_question END,
           m.task_id, m.pr_url, CASE WHEN m.status = 'SHIPPED' THEN m.whats_new_url END, m.asked_at::timestamptz, m.updated_at::timestamptz, (SELECT count(*) FROM matching)
      FROM matching m
     WHERE p_after_at IS NULL OR (m.asked_at, m.id) < (p_after_at, p_after_id)
     ORDER BY m.asked_at DESC, m.id DESC
     LIMIT least(greatest(coalesce(p_limit, 51), 1), 101);
END
$$;

-- A requester's answer to the team's question reopens the proposal.
CREATE FUNCTION app_feature_request_reply(p_actor uuid, p_id uuid, p_text text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM feature_request_supporters s WHERE s.request_id = p_id AND s.user_id = p_actor) THEN RETURN false; END IF;
  UPDATE feature_requests r SET status = 'IN_TRIAGE', info_reply = left(btrim(p_text), 2000), updated_at = now() WHERE r.id = p_id AND r.status = 'NEEDS_INFO';
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM app_feature_request_audit(p_actor, p_id, 'feature_request.replied');
  RETURN true;
END
$$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_feature_request_tokens(text)', 'app_feature_request_similarity(text[], text[])', 'app_feature_request_emails(uuid)',
    'app_feature_request_submit(text, text, text, text, text, jsonb, uuid, uuid, text)',
    'app_feature_request_page(uuid, text, text, timestamptz, uuid, integer)', 'app_feature_request_get(uuid, uuid)',
    'app_feature_request_supporters(uuid, uuid)', 'app_feature_request_decide(uuid, uuid, text, text)', 'app_feature_request_audit(uuid, uuid, text)',
    'app_feature_request_merge(uuid, uuid, uuid)', 'app_feature_request_approve(uuid, uuid, jsonb)',
    'app_feature_request_task_filed(uuid, text, text)', 'app_feature_request_link_task(uuid, uuid, text, text)',
    'app_feature_request_ship(uuid, uuid, text, text, boolean)', 'app_feature_request_mine_page(uuid, timestamptz, uuid, integer)',
    'app_feature_request_reply(uuid, uuid, text)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_ops', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
  END LOOP;
END
$$;
