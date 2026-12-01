-- T-200i (ADR 0078 §2): a seller's preparer connects QuickBooks from Pactlab Rinse.
-- A preparer holds no membership in the pact's organization (ADR 0059), so the verified connection on the
-- bound pact is created by this SECURITY DEFINER function, owned by pactlab_auth like app_rinse_record_run:
-- only for the caller's own live binding, only while they hold a live session, as a LIVE QuickBooks source
-- (origin VERIFIED_SOURCE, connected_via RINSE, rinse_binding_id, SELLER_RESTRICTED), audited on the pact's chain.
-- It never reads anything of the pact back. A second grant of the same company returns the existing source.
-- Expand only. Rollback: DROP FUNCTION app_rinse_verified_source_connect(uuid, uuid, uuid, text, text, text);
-- DROP POLICY connections_auth_rinse ON connections; DROP POLICY audit_events_auth_rinse_verified ON audit_events;
-- REVOKE SELECT, INSERT ON connections FROM pactlab_auth.

GRANT SELECT ("id", "organization_id", "deal_id", "provider", "mode", "origin", "external_account_ref", "revoked_at", "credential_ref", "connected_via"), INSERT ON connections TO pactlab_auth;
CREATE POLICY connections_auth_rinse ON connections FOR ALL TO pactlab_auth
  USING (origin = 'VERIFIED_SOURCE' AND connected_via = 'RINSE')
  WITH CHECK (origin = 'VERIFIED_SOURCE' AND connected_via = 'RINSE' AND rinse_binding_id IS NOT NULL AND provider = 'quickbooks'
              AND mode = 'LIVE' AND evidence_visibility = 'SELLER_RESTRICTED');
CREATE POLICY audit_events_auth_rinse_verified ON audit_events FOR INSERT TO pactlab_auth
  WITH CHECK (deal_id IS NOT NULL AND target_type = 'connection' AND action = 'verified_source.connected');

-- p_environment is Intuit's (sandbox | production); p_request_id ties the audit entry to the callback request.
CREATE FUNCTION app_rinse_verified_source_connect(p_user uuid, p_binding uuid, p_connection uuid, p_realm text, p_environment text, p_request_id text)
  RETURNS TABLE (connection_id uuid, organization_id uuid, deal_id uuid, credential_ref text, created boolean)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  v_binding rinse_preparer_bindings%ROWTYPE;
  v_existing_id uuid;
  v_existing_ref text;
  v_ref text;
BEGIN
  IF p_realm IS NULL OR p_realm !~ '^[0-9]{1,30}$' OR p_environment NOT IN ('sandbox', 'production') THEN RETURN; END IF;
  -- The caller's own live binding, on a pact that still exists, while they are signed in.
  SELECT b.* INTO v_binding FROM rinse_preparer_bindings b JOIN deals d ON d.id = b.deal_id AND d.organization_id = b.organization_id
   WHERE b.id = p_binding AND b.preparer_user_id = p_user AND b.revoked_at IS NULL AND d.status <> 'DELETED';
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth_sessions s WHERE s.user_id = p_user AND s.revoked_at IS NULL AND s.expires_at > now()) THEN RETURN; END IF;
  SELECT c.id, c.credential_ref INTO v_existing_id, v_existing_ref FROM connections c
   WHERE c.organization_id = v_binding.organization_id AND c.deal_id = v_binding.deal_id AND c.provider = 'quickbooks' AND c.mode = 'LIVE'
     AND c.origin = 'VERIFIED_SOURCE' AND c.external_account_ref = p_realm AND c.revoked_at IS NULL
   LIMIT 1;
  IF FOUND THEN
    RETURN QUERY SELECT v_existing_id, v_binding.organization_id, v_binding.deal_id, v_existing_ref, false;
    RETURN;
  END IF;
  v_ref := 'secretref:' || v_binding.organization_id::text || '/' || v_binding.deal_id::text || '/verified-source/' || p_connection::text;
  INSERT INTO connections (id, organization_id, deal_id, provider, display_name, mode, credential_ref, config, status, evidence_visibility,
                           created_by, updated_at, origin, external_account_ref, connected_via, rinse_binding_id)
  VALUES (p_connection, v_binding.organization_id, v_binding.deal_id, 'quickbooks', 'QuickBooks Online (verified source)', 'LIVE', v_ref,
          jsonb_build_object('environment', p_environment), 'ACTIVE', 'SELLER_RESTRICTED', p_user, now(), 'VERIFIED_SOURCE', p_realm, 'RINSE', v_binding.id);
  INSERT INTO audit_events (id, organization_id, deal_id, actor_user_id, action, target_type, target_id, outcome, request_id)
  VALUES (uuidv7(), v_binding.organization_id, v_binding.deal_id, p_user, 'verified_source.connected', 'connection', p_connection::text, 'SUCCEEDED', left(p_request_id, 200));
  RETURN QUERY SELECT p_connection, v_binding.organization_id, v_binding.deal_id, v_ref, true;
END
$$;
ALTER FUNCTION app_rinse_verified_source_connect(uuid, uuid, uuid, text, text, text) OWNER TO pactlab_auth;
REVOKE ALL ON FUNCTION app_rinse_verified_source_connect(uuid, uuid, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_rinse_verified_source_connect(uuid, uuid, uuid, text, text, text) TO pactlab_app;
