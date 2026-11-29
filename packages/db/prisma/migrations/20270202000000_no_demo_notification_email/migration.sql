-- The demo organization (created_via DEMO) is synthetic: its people use plus-addresses on Kumar's own mailbox
-- (kumar+demo@pactlab.ai, kumar+bidder-a@…), and every deploy refreshes the demos, so each refresh emailed
-- him its pact activity (2026-11-29). Its notifications stay in the in-app inbox; none is emailed: the
-- pending page returns no address for a DEMO organization, which the dispatcher already treats as
-- "no address, never emailed". Re-runnable (CREATE OR REPLACE). Rollback: the previous definition
-- (20270121000000_contact_channels).
CREATE OR REPLACE FUNCTION app_notification_pending_page(p_after uuid, p_limit integer)
  RETURNS TABLE (notification_id uuid, user_id uuid, organization_id uuid, deal_id uuid, deal_name text, type text,
                 urgency text, link_path text, created_at timestamptz, email text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
  SELECT n.id, n.user_id, n.organization_id, n.deal_id, d.name, e.type, n.urgency, e.link_path, n.created_at,
         CASE WHEN o.created_via = 'DEMO' THEN NULL ELSE coalesce(ce.email, u.email) END
    FROM notifications n
    JOIN notification_events e ON e.id = n.event_id
    JOIN deals d ON d.organization_id = n.organization_id AND d.id = n.deal_id
    JOIN organizations o ON o.id = n.organization_id
    JOIN users u ON u.id = n.user_id
    LEFT JOIN user_contact_emails ce ON ce.user_id = n.user_id
   WHERE n.email_status = 'PENDING' AND (p_after IS NULL OR n.id > p_after)
   ORDER BY n.id
   LIMIT least(greatest(p_limit, 1), 500)
$$;
