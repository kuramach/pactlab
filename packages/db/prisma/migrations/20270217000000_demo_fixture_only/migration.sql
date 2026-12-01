-- T-202: a demo organization (created_via = 'DEMO') is fixture-only, enforced server-side.
-- Expand only: one new function, and app_organization_flags replaced with the same signature so a
-- demo organization reads live_connectors = false whatever its flags row says.
-- Rollback: DROP FUNCTION app_organization_fixture_only(uuid, uuid); restore app_organization_flags
-- from 20261029000000_admin_console_bugs.

CREATE OR REPLACE FUNCTION app_organization_flags(p_org uuid, p_user uuid) RETURNS TABLE (pilot_mode boolean, live_connectors boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT coalesce(f.pilot_mode, false), coalesce(f.live_connectors, true) AND o.created_via <> 'DEMO'
      FROM organizations o LEFT JOIN organization_flags f ON f.organization_id = o.id
     WHERE o.id = p_org AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = p_org AND m.user_id = p_user AND m.status = 'ACTIVE')
  $$;

-- Whether the caller's organization may only use fixture (synthetic) connections. Answers for members
-- and for guests on one of its pacts (ADR 0014), and only whether: nothing else about the organization.
CREATE FUNCTION app_organization_fixture_only(p_org uuid, p_user uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT coalesce((
      SELECT o.created_via = 'DEMO'
        FROM organizations o
       WHERE o.id = p_org
         AND (EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = p_org AND m.user_id = p_user AND m.status = 'ACTIVE')
           OR EXISTS (SELECT 1 FROM deal_memberships d WHERE d.organization_id = p_org AND d.user_id = p_user AND d.status = 'ACTIVE'))
    ), false)
  $$;

ALTER FUNCTION app_organization_fixture_only(uuid, uuid) OWNER TO pactlab_ops;
REVOKE ALL ON FUNCTION app_organization_fixture_only(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_organization_fixture_only(uuid, uuid) TO pactlab_app;
