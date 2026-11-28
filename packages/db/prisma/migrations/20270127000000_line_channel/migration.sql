-- LINE as a message channel (T-182, ADR 0069), on the T-180 contact tables.
--   * Connect LINE: a single-use LINE verification (only the state token's hash stored) starts LINE Login;
--     the callback gives the person's LINE user id and whether they have added the Pactlab Official
--     Account as a friend. The link (a `user_contact_channels` row, kind LINE) is made only after both:
--     at once when they are a friend already, else when the account's `follow` webhook arrives for that
--     user id within the verification's time. Until then the id waits on the verification row only.
--   * `unfollow` (the person blocked the account) ends the link and any waiting verification at once.
--   * The month's LINE sends are counted here, so Pactlab stops at the free allowance on its own.
-- A LINE user id is personal data: the runtime role reads none of it beyond the person's own channel
-- rows (the T-180 policy); SECURITY DEFINER functions owned by pactlab_auth do the rest.
-- Expand-only: wider CHECKs (every existing row still passes) and new functions.
-- Rollback: revoke every LINE channel and verification row, drop the functions below and restore the
-- CHECKs from 20270122000000_chat_channels.

ALTER TABLE "user_contact_channels" DROP CONSTRAINT "user_contact_channels_kind_check";
ALTER TABLE "user_contact_channels" ADD CONSTRAINT "user_contact_channels_kind_check" CHECK ("kind" IN ('TELEGRAM', 'WHATSAPP', 'SLACK', 'TEAMS', 'LINE'));
ALTER TABLE "user_contact_channels" DROP CONSTRAINT "user_contact_channels_handle_check";
-- LINE: the user id, `U` and 32 hex digits (LINE's webhook spec).
ALTER TABLE "user_contact_channels" ADD CONSTRAINT "user_contact_channels_handle_check" CHECK (
  ("kind" = 'TELEGRAM' AND "handle" ~ '^[0-9]{1,20}$')
  OR ("kind" = 'WHATSAPP' AND "handle" ~ '^\+[1-9][0-9]{6,14}$')
  OR ("kind" = 'SLACK' AND "handle" ~ '^T[A-Z0-9]{1,31}:[UW][A-Z0-9]{1,31}$')
  OR ("kind" = 'TEAMS' AND "handle" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  OR ("kind" = 'LINE' AND "handle" ~ '^U[0-9a-f]{32}$'));

ALTER TABLE "contact_verifications" DROP CONSTRAINT "contact_verifications_kind_check";
ALTER TABLE "contact_verifications" ADD CONSTRAINT "contact_verifications_kind_check" CHECK ("kind" IN ('EMAIL', 'TELEGRAM', 'WHATSAPP', 'SLACK', 'TEAMS', 'LINE'));
ALTER TABLE "contact_verifications" DROP CONSTRAINT "contact_verifications_target_check";
-- LINE: no target until LINE Login returns; then the user id waiting for the friend step.
ALTER TABLE "contact_verifications" ADD CONSTRAINT "contact_verifications_target_check" CHECK (
  ("kind" = 'EMAIL' AND "target" = lower(btrim("target")) AND "target" LIKE '%_@_%')
  OR ("kind" = 'TELEGRAM' AND "target" IS NULL)
  OR ("kind" = 'WHATSAPP' AND "target" ~ '^\+[1-9][0-9]{6,14}$' AND "consent_text" IS NOT NULL)
  OR ("kind" = 'SLACK' AND "target" ~ '^T[A-Z0-9]{1,31}:[UW][A-Z0-9]{1,31}$')
  OR ("kind" = 'TEAMS' AND "target" ~ '^[0-9a-f-]{36}:[0-9a-f-]{36}$')
  OR ("kind" = 'LINE' AND ("target" IS NULL OR "target" ~ '^U[0-9a-f]{32}$')));
CREATE INDEX "contact_verifications_line_target_idx" ON "contact_verifications"("target") WHERE "kind" = 'LINE' AND "consumed_at" IS NULL;

-- Make the LINE link for a verification (both steps done). Replaces the person's earlier LINE link and
-- any live link of the same LINE account. Returns the channel id.
CREATE FUNCTION app_contact_line_attach(p_verification uuid, p_line_user text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_row contact_verifications%ROWTYPE;
  v_id uuid := uuidv7();
BEGIN
  SELECT * INTO v_row FROM contact_verifications WHERE id = p_verification;
  UPDATE contact_verifications SET consumed_at = now() WHERE id = p_verification;
  UPDATE user_contact_channels SET revoked_at = now(), revoked_reason = 'REPLACED'
   WHERE revoked_at IS NULL AND kind = 'LINE' AND (user_id = v_row.user_id OR handle = p_line_user);
  INSERT INTO user_contact_channels (id, organization_id, user_id, kind, handle, verified_at)
  VALUES (v_id, v_row.organization_id, v_row.user_id, 'LINE', p_line_user, now());
  PERFORM app_contact_audit(v_row.organization_id, v_row.user_id, 'contact.line_connected', 'SUCCEEDED');
  RETURN v_id;
END
$$;

-- The signed-in person came back from LINE Login: their newest open LINE verification, matched by the
-- state token's hash. A friend already: linked ('LINKED'). Not yet: the user id waits on the
-- verification for 15 minutes, for the `follow` webhook ('ADD_FRIEND'). Anything else: null.
CREATE FUNCTION app_contact_line_login(p_secret_hash text, p_line_user text, p_friend boolean) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_user uuid;
  v_org uuid;
  v_row contact_verifications%ROWTYPE;
BEGIN
  SELECT c.user_id, c.organization_id INTO v_user, v_org FROM app_contact_caller() c;
  IF v_user IS NULL OR p_line_user !~ '^U[0-9a-f]{32}$' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_row FROM contact_verifications v
   WHERE v.user_id = v_user AND v.organization_id = v_org AND v.kind = 'LINE' AND v.target IS NULL
     AND v.secret_hash = p_secret_hash AND v.consumed_at IS NULL AND v.expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF p_friend THEN
    PERFORM app_contact_line_attach(v_row.id, p_line_user);
    RETURN 'LINKED';
  END IF;
  UPDATE contact_verifications SET target = p_line_user, expires_at = now() + interval '15 minutes' WHERE id = v_row.id;
  RETURN 'ADD_FRIEND';
END
$$;

-- Whether the signed-in person has signed in with LINE and is waiting to add the account as a friend.
CREATE FUNCTION app_contact_line_waiting() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT EXISTS (SELECT 1 FROM contact_verifications v JOIN app_contact_caller() c ON c.user_id = v.user_id AND c.organization_id = v.organization_id
                    WHERE v.kind = 'LINE' AND v.target IS NOT NULL AND v.consumed_at IS NULL AND v.expires_at > now())
  $$;

-- From the verified webhook: `follow`. Completes the newest waiting verification for that LINE user, if
-- any (a follow alone never links anyone). Returns the channel id, or null.
CREATE FUNCTION app_contact_line_follow(p_line_user text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_row contact_verifications%ROWTYPE;
BEGIN
  IF p_line_user !~ '^U[0-9a-f]{32}$' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_row FROM contact_verifications v
   WHERE v.kind = 'LINE' AND v.target = p_line_user AND v.consumed_at IS NULL AND v.expires_at > now()
   ORDER BY v.created_at DESC LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN app_contact_line_attach(v_row.id, p_line_user);
END
$$;

-- From the verified webhook: `unfollow` (the person blocked the account). Ends the link and any waiting
-- verification at once. How many links ended.
CREATE FUNCTION app_contact_line_unfollow(p_line_user text) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF p_line_user !~ '^U[0-9a-f]{32}$' THEN
    RETURN 0;
  END IF;
  UPDATE contact_verifications SET consumed_at = now() WHERE kind = 'LINE' AND target = p_line_user AND consumed_at IS NULL;
  RETURN app_contact_channel_stop('LINE', p_line_user, 'BLOCKED');
END
$$;

-- LINE messages sent this month (LINE counts by calendar month; the account is Japan's, so Japan time),
-- notifications and tests together. Counts only.
CREATE FUNCTION app_line_month_sent() RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT count(*)::integer FROM contact_channel_deliveries d JOIN user_contact_channels ch ON ch.id = d.channel_id
     WHERE ch.kind = 'LINE' AND d.outcome = 'SENT'
       AND d.created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Tokyo') AT TIME ZONE 'Asia/Tokyo')
  $$;

DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_contact_line_attach(uuid, text)',
    'app_contact_line_login(text, text, boolean)',
    'app_contact_line_waiting()',
    'app_contact_line_follow(text)',
    'app_contact_line_unfollow(text)',
    'app_line_month_sent()'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_auth', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
  FOREACH fn IN ARRAY ARRAY[
    'app_contact_line_login(text, text, boolean)',
    'app_contact_line_waiting()',
    'app_contact_line_follow(text)',
    'app_contact_line_unfollow(text)',
    'app_line_month_sent()'
  ] LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
  END LOOP;
END
$$;
