-- T-172b (ADR 0064): the reader's language, stored so it follows the person across devices, and an
-- organization default for members who have not chosen one.
--
-- users.locale: the person's own choice (`en | de | fr | ja`); null follows the organization's default.
--   Written only through app_user_locale_set(text), a SECURITY DEFINER function owned by `pactlab_auth`
--   that acts on the signed-in person (`app_current_user_id()`), never on a user id the caller passes,
--   and audits the change (`user.locale_set`) in the organization they are signed in to.
-- organizations.default_locale: the organization's default; null is English. Owners and admins set it
--   (PUT /v1/organization/locale, audited `organization.locale_set`); the existing
--   organizations_admin_update policy checks the role again in the database.
--
-- Expand-only: two nullable columns, their checks, one function and one audit policy; old code ignores them.
-- Rollback: drop app_user_locale_set(text) and the policies users_auth_locale and audit_events_auth_locale,
-- revoke the grants below, then drop the two columns (and checks).

-- Re-runnable (live, 2026-11-28: it deadlocked with live traffic and may have applied in part): one transaction, every
-- statement safe to repeat, and a short lock wait so a busy table fails fast and the deploy retries, not deadlocks.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE users ADD COLUMN IF NOT EXISTS locale text;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_locale_check;
ALTER TABLE users ADD CONSTRAINT users_locale_check CHECK (locale IS NULL OR locale IN ('en', 'de', 'fr', 'ja'));

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS default_locale text;
ALTER TABLE organizations DROP CONSTRAINT IF EXISTS organizations_default_locale_check;
ALTER TABLE organizations ADD CONSTRAINT organizations_default_locale_check CHECK (default_locale IS NULL OR default_locale IN ('en', 'de', 'fr', 'ja'));

-- Organization owners and admins set the default; the API checks the role, organizations_admin_update checks it again.
GRANT UPDATE ("default_locale") ON organizations TO pactlab_app;

-- The person's own choice: the function below is the only writer.
GRANT SELECT ("locale"), UPDATE ("locale") ON users TO pactlab_auth;
DROP POLICY IF EXISTS users_auth_locale ON users;
CREATE POLICY users_auth_locale ON users FOR UPDATE TO pactlab_auth USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS audit_events_auth_locale ON audit_events;
CREATE POLICY audit_events_auth_locale ON audit_events FOR INSERT TO pactlab_auth
  WITH CHECK (deal_id IS NULL AND target_type = 'user' AND action = 'user.locale_set');

-- Set (or clear, with null) the signed-in person's language. Returns the stored value; refuses without a
-- signed-in person in an organization, or a language outside the launch set.
CREATE OR REPLACE FUNCTION app_user_locale_set(p_locale text, p_request_id text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_user uuid := app_current_user_id();
  v_org uuid := app_current_organization_id();
BEGIN
  IF v_user IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'no signed-in person' USING ERRCODE = '42501';
  END IF;
  IF p_locale IS NOT NULL AND p_locale NOT IN ('en', 'de', 'fr', 'ja') THEN
    RAISE EXCEPTION 'unsupported locale' USING ERRCODE = '22023';
  END IF;
  UPDATE users u SET locale = p_locale WHERE u.id = v_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no signed-in person' USING ERRCODE = '42501';
  END IF;
  INSERT INTO audit_events (id, organization_id, deal_id, actor_user_id, action, target_type, target_id, outcome, request_id)
  VALUES (uuidv7(), v_org, NULL, v_user, 'user.locale_set', 'user', v_user::text, 'SUCCEEDED', left(p_request_id, 200));
  RETURN p_locale;
END
$$;
ALTER FUNCTION app_user_locale_set(text, text) OWNER TO pactlab_auth;
REVOKE ALL ON FUNCTION app_user_locale_set(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_user_locale_set(text, text) TO pactlab_app;

COMMIT;
