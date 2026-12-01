-- T-204b (ADR 0080): RLS checks evaluated once per statement, not once per row.
--
-- Two per-row costs in the policies, both found by the large-data benchmark (T-204: evidence read at about
-- 0.5 ms a row as the big firm's deal lead, 10 s for 20,000 items):
--
-- 1. The caller's pact list. `deal_id = ANY (app_current_deal_ids())` is inlined to a cast of the
--    `app.deal_ids` setting, and whenever it is a filter rather than the index condition (every statement that
--    also names its pact) the setting is parsed again for every row: 2,000 ids for that deal lead. Policies now
--    read it as `ANY ((SELECT app_current_deal_ids())::uuid[])`: an initplan, evaluated once, still usable as an
--    index condition. The same for `app_current_investor_deal_ids()`.
-- 2. The side checks. Policies that took a row's pact into a side function (app_is_buyer_side(deal_id),
--    app_is_own_side, app_is_seller_party, app_is_seller_contributor, app_is_seller_side) ran it, and its query on
--    deal_memberships, for every row. Each side now has a function returning the caller's pacts on that side, and
--    the policies test `deal_id IN (SELECT s.deal_id FROM app_<side>_deals() AS s(deal_id))`: a hashed subplan,
--    the set read once per statement and each row one hash probe.
-- 3. The argument-free membership checks, app_is_org_member() and app_is_buyer_analyst() (an organization's
--    audit trail, comparables, members and invitations): each queried a membership table for every row. Policies
--    now read `(SELECT app_is_org_member())`, an initplan evaluated once.
--
-- Same answers. Each set is exactly the pacts for which the old function returned true, read the same way (the
-- caller's own active memberships in the current organization; a seller-led pact only when the caller can see it,
-- as the deals policy allows), at the same statement snapshot. Read per statement, not cached per transaction, so
-- a membership written earlier in the transaction (a new pact's deal lead) counts at once.
-- The functions are SECURITY DEFINER, owned by pactlab_auth (whose deal_memberships and deals policies read every
-- row), like app_is_own_side: they answer only about the caller and never recurse into the memberships policy.
-- The old functions stay, unchanged, for anything else that calls them.
-- ROWS 1 is the planner's guess at a set's size: it prices the hashed probe and changes no answer. A larger guess
-- tipped lookups by primary key onto a tenant index whenever both estimated one row.
--
-- Expand only: five functions, one column grant, and 210 policies re-expressed (same tables, roles and commands;
-- generated from pg_policies). Rollback: ALTER each policy back, replacing
-- `(<col> IN (SELECT s.deal_id FROM app_<side>_deals() AS s(deal_id)))` with `app_is_<side>(<col>)` (one to one:
-- buyer_side, own_side, seller_party, seller_contributor, seller_side) and `ANY ((SELECT <list>())::uuid[])` with
-- `ANY (<list>())` and `(SELECT <check>())` with `<check>()`; then DROP FUNCTION app_buyer_side_deals(), app_own_side_deals(), app_seller_party_deals(),
-- app_seller_contributor_deals(), app_seller_side_deals(); REVOKE SELECT (initiated_by) ON deals FROM pactlab_auth.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- The seller-led functions read whether a pact is seller-led.
GRANT SELECT (initiated_by) ON deals TO pactlab_auth;

-- The caller's pacts on the pact's own side (app_is_own_side): an active membership in a role that is not a counterparty's.
CREATE FUNCTION app_own_side_deals() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER ROWS 1 SET search_path = pg_catalog, public
  AS $$
    SELECT m.deal_id FROM deal_memberships m
     WHERE m.organization_id = app_current_organization_id() AND m.user_id = app_current_user_id()
       AND m.status = 'ACTIVE' AND m.role::text NOT IN ('TARGET_CONTRIBUTOR', 'BIDDER', 'INVESTOR')
  $$;
-- The caller's pacts on the buyer side (app_is_buyer_side): the same predicate, its own name so each policy maps back one to one.
CREATE FUNCTION app_buyer_side_deals() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER ROWS 1 SET search_path = pg_catalog, public
  AS $$
    SELECT m.deal_id FROM deal_memberships m
     WHERE m.organization_id = app_current_organization_id() AND m.user_id = app_current_user_id()
       AND m.status = 'ACTIVE' AND m.role::text NOT IN ('TARGET_CONTRIBUTOR', 'BIDDER', 'INVESTOR')
  $$;
-- The caller's pacts as a seller contributor (app_is_seller_contributor).
CREATE FUNCTION app_seller_contributor_deals() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER ROWS 1 SET search_path = pg_catalog, public
  AS $$
    SELECT m.deal_id FROM deal_memberships m
     WHERE m.organization_id = app_current_organization_id() AND m.user_id = app_current_user_id()
       AND m.status = 'ACTIVE' AND m.role = 'TARGET_CONTRIBUTOR'
  $$;
-- The caller's seller-led pacts where they are on the own side (app_is_seller_side). A pact counts as seller-led only
-- when the caller can see it, as the deals policy decides for the old function.
CREATE FUNCTION app_seller_side_deals() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER ROWS 1 SET search_path = pg_catalog, public
  AS $$
    SELECT m.deal_id FROM deal_memberships m
      JOIN deals d ON d.organization_id = m.organization_id AND d.id = m.deal_id
     WHERE m.organization_id = app_current_organization_id() AND m.user_id = app_current_user_id()
       AND m.status = 'ACTIVE' AND m.role::text NOT IN ('TARGET_CONTRIBUTOR', 'BIDDER', 'INVESTOR')
       AND d.initiated_by = 'SELLER' AND d.id = ANY (app_current_deal_ids())
  $$;
-- The seller's party (app_is_seller_party): the own side of a seller-led pact, the contributors of any other.
CREATE FUNCTION app_seller_party_deals() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER ROWS 1 SET search_path = pg_catalog, public
  AS $$
    SELECT m.deal_id FROM deal_memberships m
      LEFT JOIN deals d ON d.organization_id = m.organization_id AND d.id = m.deal_id
                       AND d.initiated_by = 'SELLER' AND d.id = ANY (app_current_deal_ids())
     WHERE m.organization_id = app_current_organization_id() AND m.user_id = app_current_user_id()
       AND m.status = 'ACTIVE'
       AND CASE WHEN d.id IS NOT NULL THEN m.role::text NOT IN ('TARGET_CONTRIBUTOR', 'BIDDER', 'INVESTOR')
                ELSE m.role = 'TARGET_CONTRIBUTOR' END
  $$;
ALTER FUNCTION app_own_side_deals() OWNER TO pactlab_auth;
ALTER FUNCTION app_buyer_side_deals() OWNER TO pactlab_auth;
ALTER FUNCTION app_seller_contributor_deals() OWNER TO pactlab_auth;
ALTER FUNCTION app_seller_side_deals() OWNER TO pactlab_auth;
ALTER FUNCTION app_seller_party_deals() OWNER TO pactlab_auth;
REVOKE ALL ON FUNCTION app_own_side_deals(), app_buyer_side_deals(), app_seller_contributor_deals(),
  app_seller_side_deals(), app_seller_party_deals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_own_side_deals(), app_buyer_side_deals(), app_seller_contributor_deals(),
  app_seller_side_deals(), app_seller_party_deals() TO pactlab_app;

-- The policies, re-expressed (generated from pg_policies; nothing else in them changed).
ALTER POLICY "agent_proposals_insert" ON "agent_proposals"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id()) AND (status = 'PENDING'::text)));
ALTER POLICY "agent_proposals_select" ON "agent_proposals"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "agent_proposals_update" ON "agent_proposals"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "ai_runs_buyer_side" ON "ai_runs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "asking_prices_insert" ON "asking_prices"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (recorded_by = app_current_user_id())));
ALTER POLICY "asking_prices_select" ON "asking_prices"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "audit_events_insert" ON "audit_events"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (((deal_id IS NULL) AND (SELECT app_is_org_member())) OR (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])))));
ALTER POLICY "audit_events_select" ON "audit_events"
  USING (((organization_id = app_current_organization_id()) AND (((deal_id IS NULL) AND (SELECT app_is_org_member())) OR (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])))));
ALTER POLICY "balance_sheet_item_versions_insert" ON "balance_sheet_item_versions"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (changed_by = app_current_user_id())));
ALTER POLICY "balance_sheet_item_versions_select" ON "balance_sheet_item_versions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "balance_sheet_items_insert" ON "balance_sheet_items"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id()) AND (updated_by = app_current_user_id()) AND (version = 1) AND (status = 'ACTIVE'::balance_sheet_item_status)));
ALTER POLICY "balance_sheet_items_select" ON "balance_sheet_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "balance_sheet_items_update" ON "balance_sheet_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (status = 'ACTIVE'::balance_sheet_item_status)))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (updated_by = app_current_user_id())));
ALTER POLICY "bid_answers_published_bidder_read" ON "bid_answers_published"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (app_current_bid_id(deal_id) IS NOT NULL)));
ALTER POLICY "bid_answers_published_own_side" ON "bid_answers_published"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "bid_comments_own_side_read" ON "bid_comments"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "bid_comments_own_side_reply" ON "bid_comments"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id))) AND (author_side = 'SELLER'::text) AND (author_id = app_current_user_id()) AND (parent_id IS NOT NULL)));
ALTER POLICY "bid_files_own_side_read" ON "bid_files"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "bid_offers_own_side_read" ON "bid_offers"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "bid_questions_own_side" ON "bid_questions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "bids_own_side" ON "bids"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "citations_tenant" ON "citations"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM evidence_items e
  WHERE (e.id = citations.evidence_item_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "clean_team_members_decide" ON "clean_team_members"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) OR app_is_buyer_deal_lead(deal_id))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "clean_team_members_name" ON "clean_team_members"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (named_by = app_current_user_id()) AND (ended_at IS NULL) AND (((named_side = 'SELLER'::text) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (seller_approved_by = app_current_user_id()) AND (buyer_approved_by IS NULL)) OR ((named_side = 'BUYER'::text) AND app_is_buyer_deal_lead(deal_id) AND (buyer_approved_by = app_current_user_id()) AND (seller_approved_by IS NULL)))));
ALTER POLICY "clean_team_members_no_investors" ON "clean_team_members"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "clean_team_members_read" ON "clean_team_members"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) OR (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))))));
ALTER POLICY "closing_items_insert" ON "closing_items"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (created_by = app_current_user_id()) AND ((deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) OR (deal_id IN (SELECT s.deal_id FROM app_seller_contributor_deals() AS s(deal_id)))) AND (done_at IS NULL) AND (paid_at IS NULL)));
ALTER POLICY "closing_items_read" ON "closing_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "closing_items_update" ON "closing_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) OR (deal_id IN (SELECT s.deal_id FROM app_seller_contributor_deals() AS s(deal_id))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "closing_waivers_buyer_side" ON "closing_waivers"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (actor = app_current_user_id())));
ALTER POLICY "comparables_insert" ON "comparables"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (SELECT app_is_org_member()) AND (SELECT app_is_buyer_analyst()) AND (recorded_by = app_current_user_id()) AND (status = 'ACTIVE'::comparable_status) AND ((source_deal_id IS NULL) OR ((source_deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (source_deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))));
ALTER POLICY "comparables_retire" ON "comparables"
  USING (((organization_id = app_current_organization_id()) AND (SELECT app_is_org_member()) AND (SELECT app_is_buyer_analyst()) AND (status = 'ACTIVE'::comparable_status)))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (status = 'RETIRED'::comparable_status) AND (retired_by = app_current_user_id())));
ALTER POLICY "comparables_select" ON "comparables"
  USING (((organization_id = app_current_organization_id()) AND (SELECT app_is_org_member()) AND (SELECT app_is_buyer_analyst())));
ALTER POLICY "confirmation_runs_buyer_side" ON "confirmation_runs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (run_by = app_current_user_id())));
ALTER POLICY "connections_no_investors" ON "connections"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "connections_tenant" ON "connections"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "connections_verify" ON "connections"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "contributor_identities_insert" ON "contributor_identities"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "contributor_identities_select" ON "contributor_identities"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "contributor_identities_update" ON "contributor_identities"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "critical_evaluations_buyer_side" ON "critical_evaluations"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (evaluated_by = app_current_user_id())));
ALTER POLICY "deal_claims_buyer_side" ON "deal_claims"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "deal_criticals_insert" ON "deal_criticals"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (created_by = app_current_user_id()) AND (((deal_id IS NULL) AND (SELECT app_is_org_member()) AND (SELECT app_is_buyer_analyst())) OR ((deal_id IS NOT NULL) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))));
ALTER POLICY "deal_criticals_select" ON "deal_criticals"
  USING (((organization_id = app_current_organization_id()) AND (((deal_id IS NULL) AND (SELECT app_is_org_member()) AND (SELECT app_is_buyer_analyst())) OR ((deal_id IS NOT NULL) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))));
ALTER POLICY "deal_invitations_buyer_side" ON "deal_invitations"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (SELECT app_is_org_member())))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (SELECT app_is_org_member())));
ALTER POLICY "deal_listings_own_side" ON "deal_listings"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "deal_memberships_insert" ON "deal_memberships"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "deal_memberships_select" ON "deal_memberships"
  USING (((organization_id = app_current_organization_id()) AND ((user_id = app_current_user_id()) OR ((deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((role <> 'BIDDER'::deal_role) OR (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id))) OR (bid_id = app_current_bid_id(deal_id))) AND ((investor_id IS NULL) OR (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id))) OR (investor_id = app_current_investor_id(deal_id)))))));
ALTER POLICY "deal_memberships_update" ON "deal_memberships"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "deal_parties_insert" ON "deal_parties"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "deal_parties_select" ON "deal_parties"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "deal_parties_update" ON "deal_parties"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "deal_property_profiles_buyer_side" ON "deal_property_profiles"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "deals_insert" ON "deals"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (created_by = app_current_user_id()) AND (SELECT app_is_org_member())));
ALTER POLICY "deals_select" ON "deals"
  USING (((organization_id = app_current_organization_id()) AND (id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "deals_update" ON "deals"
  USING (((organization_id = app_current_organization_id()) AND (id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "disclosure_releases_clean_team" ON "disclosure_releases"
  USING (((audience <> 'CLEAN_TEAM'::text) OR (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) OR app_is_clean_team_member(deal_id)));
ALTER POLICY "disclosure_releases_no_investors" ON "disclosure_releases"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "disclosure_releases_tenant" ON "disclosure_releases"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (released_by = app_current_user_id())));
ALTER POLICY "document_finding_reviews_buyer_side" ON "document_finding_reviews"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (reviewer_user_id = app_current_user_id())));
ALTER POLICY "document_findings_buyer_side" ON "document_findings"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND ((reviewer_user_id IS NULL) OR (reviewer_user_id = app_current_user_id()))));
ALTER POLICY "document_pages_insert" ON "document_pages"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM documents d
  WHERE (d.id = document_pages.document_id)))));
ALTER POLICY "document_pages_no_investors" ON "document_pages"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "document_pages_select" ON "document_pages"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM documents d
  WHERE (d.id = document_pages.document_id)))));
ALTER POLICY "document_pages_update" ON "document_pages"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "document_provenance_insert" ON "document_provenance"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (created_by = app_current_user_id()) AND (EXISTS ( SELECT 1
   FROM documents d
  WHERE ((d.organization_id = document_provenance.organization_id) AND (d.deal_id = document_provenance.deal_id) AND (d.id = document_provenance.document_id)))) AND (EXISTS ( SELECT 1
   FROM rinse_sets s
  WHERE ((s.organization_id = document_provenance.organization_id) AND (s.deal_id = document_provenance.deal_id) AND (s.id = document_provenance.rinse_set_id))))));
ALTER POLICY "document_provenance_no_investors" ON "document_provenance"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "document_provenance_select" ON "document_provenance"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM documents d
  WHERE ((d.organization_id = document_provenance.organization_id) AND (d.deal_id = document_provenance.deal_id) AND (d.id = document_provenance.document_id))))));
ALTER POLICY "document_requests_insert" ON "document_requests"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id())));
ALTER POLICY "document_requests_select" ON "document_requests"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "document_requests_update" ON "document_requests"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "document_sources_buyer_side" ON "document_sources"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "document_sources_contributor" ON "document_sources"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (created_by = app_current_user_id()) AND (visibility = 'SHARED'::evidence_visibility)))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (created_by = app_current_user_id()) AND (visibility = 'SHARED'::evidence_visibility)));
ALTER POLICY "document_sources_no_investors" ON "document_sources"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "documents_contributor_source_update" ON "documents"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (visibility = 'SHARED'::evidence_visibility) AND (source_id IN ( SELECT s.id
   FROM document_sources s
  WHERE (s.created_by = app_current_user_id())))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (visibility = 'SHARED'::evidence_visibility)));
ALTER POLICY "documents_insert" ON "documents"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))) AND (uploaded_by = app_current_user_id())));
ALTER POLICY "documents_no_investors" ON "documents"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "documents_select" ON "documents"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "documents_update" ON "documents"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "energy_register_items_buyer_side" ON "energy_register_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "evidence_edges_tenant" ON "evidence_edges"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM evidence_items e
  WHERE (e.id = evidence_edges.from_evidence_id))) AND (EXISTS ( SELECT 1
   FROM evidence_items e
  WHERE (e.id = evidence_edges.to_evidence_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "evidence_items_no_investors" ON "evidence_items"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "evidence_items_restricted_to_seller" ON "evidence_items"
  USING (((visibility <> 'SELLER_RESTRICTED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))))
  WITH CHECK (((visibility <> 'SELLER_RESTRICTED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))));
ALTER POLICY "evidence_items_seller_restricted" ON "evidence_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (visibility = 'SELLER_RESTRICTED'::evidence_visibility) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (visibility = 'SELLER_RESTRICTED'::evidence_visibility) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))));
ALTER POLICY "evidence_items_tenant" ON "evidence_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "evidence_items_verify" ON "evidence_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "evidence_voids_tenant" ON "evidence_voids"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM evidence_items e
  WHERE (e.id = evidence_voids.evidence_item_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM evidence_items e
  WHERE (e.id = evidence_voids.evidence_item_id)))));
ALTER POLICY "financing_plans_buyer" ON "financing_plans"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND app_is_financing_buyer(deal_id, bid_id)))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND app_is_financing_buyer(deal_id, bid_id)));
ALTER POLICY "financing_plans_seller" ON "financing_plans"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND app_is_financing_seller(deal_id, bid_id)));
ALTER POLICY "finding_evidence_links_buyer_side" ON "finding_evidence_links"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "finding_reviews_buyer_side" ON "finding_reviews"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (reviewer_user_id = app_current_user_id())));
ALTER POLICY "findings_buyer_side" ON "findings"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "forensic_results_buyer_side" ON "forensic_results"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (run_by = app_current_user_id())));
ALTER POLICY "foresight_baselines_buyer_side" ON "foresight_baselines"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "foresight_custom_metrics_buyer_side" ON "foresight_custom_metrics"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "foresight_forecasts_buyer_side" ON "foresight_forecasts"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "foresight_questions_buyer_side" ON "foresight_questions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "foresight_scenarios_buyer_side" ON "foresight_scenarios"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "foresight_trend_sets_buyer_side" ON "foresight_trend_sets"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "foresight_trends_buyer_side" ON "foresight_trends"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "ic_conditions_own_side" ON "ic_conditions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "ic_decisions_own_side" ON "ic_decisions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND app_is_ic_member(deal_id) AND (decided_by = app_current_user_id())));
ALTER POLICY "ic_submissions_own_side" ON "ic_submissions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (submitted_by = app_current_user_id())));
ALTER POLICY "import_formats_no_investors" ON "import_formats"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "import_formats_tenant" ON "import_formats"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "investor_view_versions_investor_read" ON "investor_view_versions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (app_current_investor_id(deal_id) IS NOT NULL)));
ALTER POLICY "investor_view_versions_own_side" ON "investor_view_versions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id))) AND (published_by = app_current_user_id())));
ALTER POLICY "job_runs_tenant" ON "job_runs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "listing_interests_own_side" ON "listing_interests"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "listing_media_own_side" ON "listing_media"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "loi_signoffs_sign" ON "loi_signoffs"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (user_id = app_current_user_id()) AND (app_current_signatory(deal_id, side) = app_current_user_id())));
ALTER POLICY "loi_signoffs_tenant" ON "loi_signoffs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "loi_versions_draft" ON "loi_versions"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (status = 'DRAFT'::text) AND (created_by = app_current_user_id())));
ALTER POLICY "loi_versions_tenant" ON "loi_versions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((status <> 'DRAFT'::text) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "loi_versions_update" ON "loi_versions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((status <> 'DRAFT'::text) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "multiple_judgements_insert" ON "multiple_judgements"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (decided_by = app_current_user_id())));
ALTER POLICY "multiple_judgements_select" ON "multiple_judgements"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "music_register_items_buyer_side" ON "music_register_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "negotiation_anchors_insert" ON "negotiation_anchors"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (added_by = app_current_user_id()) AND (status = 'ACTIVE'::anchor_status)));
ALTER POLICY "negotiation_anchors_remove" ON "negotiation_anchors"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (status = 'ACTIVE'::anchor_status)))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (status = 'REMOVED'::anchor_status) AND (removed_by = app_current_user_id())));
ALTER POLICY "negotiation_anchors_select" ON "negotiation_anchors"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "negotiation_briefs_buyer_side" ON "negotiation_briefs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "notification_preferences_own_insert" ON "notification_preferences"
  WITH CHECK (((user_id = app_current_user_id()) AND ((deal_id IS NULL) OR ((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))));
ALTER POLICY "notification_preferences_own_update" ON "notification_preferences"
  USING ((user_id = app_current_user_id()))
  WITH CHECK (((user_id = app_current_user_id()) AND ((deal_id IS NULL) OR ((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))));
ALTER POLICY "notifications_own" ON "notifications"
  USING (((user_id = app_current_user_id()) AND (organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::text) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "notifications_own_read" ON "notifications"
  USING (((user_id = app_current_user_id()) AND (organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((user_id = app_current_user_id()) AND (organization_id = app_current_organization_id())));
ALTER POLICY "organization_memberships_insert" ON "organization_memberships"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (SELECT app_is_org_member())));
ALTER POLICY "organization_memberships_select" ON "organization_memberships"
  USING (((user_id = app_current_user_id()) OR ((organization_id = app_current_organization_id()) AND (SELECT app_is_org_member()))));
ALTER POLICY "organization_memberships_update" ON "organization_memberships"
  USING (((organization_id = app_current_organization_id()) AND (SELECT app_is_org_member())))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (SELECT app_is_org_member())));
ALTER POLICY "outbox_events_insert" ON "outbox_events"
  WITH CHECK (((organization_id = app_current_organization_id()) AND ((deal_id IS NULL) OR (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])))));
ALTER POLICY "outbox_events_select" ON "outbox_events"
  USING (((organization_id = app_current_organization_id()) AND ((deal_id IS NULL) OR (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])))));
ALTER POLICY "pact_investors_own_side" ON "pact_investors"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "pact_ndas_tenant" ON "pact_ndas"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (recorded_by = app_current_user_id())));
ALTER POLICY "pact_sellers_of_record_read" ON "pact_sellers_of_record"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "pact_sellers_of_record_seller" ON "pact_sellers_of_record"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (recorded_by = app_current_user_id())));
ALTER POLICY "pact_signatories_insert" ON "pact_signatories"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (named_by = app_current_user_id()) AND (((side = 'BUYER'::text) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (EXISTS ( SELECT 1
   FROM deal_memberships m
  WHERE ((m.organization_id = pact_signatories.organization_id) AND (m.deal_id = pact_signatories.deal_id) AND (m.user_id = pact_signatories.user_id) AND (m.status = 'ACTIVE'::membership_status) AND (m.role <> ALL (ARRAY['TARGET_CONTRIBUTOR'::deal_role, 'BIDDER'::deal_role, 'VIEWER'::deal_role])))))) OR ((side = 'SELLER'::text) AND (deal_id IN (SELECT s.deal_id FROM app_seller_contributor_deals() AS s(deal_id))) AND (EXISTS ( SELECT 1
   FROM deal_memberships m
  WHERE ((m.organization_id = pact_signatories.organization_id) AND (m.deal_id = pact_signatories.deal_id) AND (m.user_id = pact_signatories.user_id) AND (m.status = 'ACTIVE'::membership_status) AND (m.role = 'TARGET_CONTRIBUTOR'::deal_role))))))));
ALTER POLICY "pact_signatories_read" ON "pact_signatories"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "people_access_insert" ON "people_access"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (decided_by = app_current_user_id()) AND (EXISTS ( SELECT 1
   FROM deal_memberships m
  WHERE ((m.organization_id = people_access.organization_id) AND (m.deal_id = people_access.deal_id) AND (m.user_id = app_current_user_id()) AND (m.status = 'ACTIVE'::membership_status) AND (m.role = 'DEAL_LEAD'::deal_role))))));
ALTER POLICY "people_access_select" ON "people_access"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "post_close_items_buyer_side" ON "post_close_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "pricing_adoptions_buyer_side" ON "pricing_adoptions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "pricing_evaluations_buyer_side" ON "pricing_evaluations"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "provider_pulls_confirmations" ON "provider_pulls"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (provider = 'third-party-confirmation'::text)));
ALTER POLICY "provider_pulls_no_investors" ON "provider_pulls"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "provider_pulls_tenant" ON "provider_pulls"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))));
ALTER POLICY "pseudonym_maps_no_investors" ON "pseudonym_maps"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "pseudonym_maps_tenant" ON "pseudonym_maps"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id))) OR (NOT (bid_id IS DISTINCT FROM app_current_bid_id(deal_id))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id))) OR (NOT (bid_id IS DISTINCT FROM app_current_bid_id(deal_id))))));
ALTER POLICY "qoe_entries_buyer_side" ON "qoe_entries"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id())));
ALTER POLICY "regulatory_entries_buyer_side" ON "regulatory_entries"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id())));
ALTER POLICY "regulatory_scenarios_buyer_side" ON "regulatory_scenarios"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id())));
ALTER POLICY "report_versions_tenant" ON "report_versions"
  USING (((organization_id = app_current_organization_id()) AND ((deal_id IS NULL) OR (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))) AND ((generated_by = app_current_user_id()) OR ((deal_id IS NOT NULL) AND own_side AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND ((deal_id IS NULL) OR (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))) AND (generated_by = app_current_user_id()) AND ((scope <> 'IC'::text) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "rinse_prep_invites_own_side" ON "rinse_prep_invites"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id())));
ALTER POLICY "rinse_preparer_bindings_own_side" ON "rinse_preparer_bindings"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "rinse_sets_insert" ON "rinse_sets"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))) AND (created_by = app_current_user_id())));
ALTER POLICY "rinse_sets_no_investors" ON "rinse_sets"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "rinse_sets_select" ON "rinse_sets"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "sale_processes_bidder_read" ON "sale_processes"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (app_current_bid_id(deal_id) IS NOT NULL)));
ALTER POLICY "sale_processes_own_side" ON "sale_processes"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "screening_reviews_buyer_side" ON "screening_reviews"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "seller_guidance_runs_seller_side" ON "seller_guidance_runs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_side_deals() AS s(deal_id))) AND (run_by = app_current_user_id())));
ALTER POLICY "seller_pack_drafts_seller_side" ON "seller_pack_drafts"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id())));
ALTER POLICY "seller_positions_seller_side" ON "seller_positions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id())));
ALTER POLICY "seller_postures_seller_side" ON "seller_postures"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_side_deals() AS s(deal_id))) AND (set_by = app_current_user_id())));
ALTER POLICY "signature_envelopes_insert" ON "signature_envelopes"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (sent_by = app_current_user_id()) AND (status = 'SENT'::text)));
ALTER POLICY "signature_envelopes_read" ON "signature_envelopes"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "signing_artifacts_read" ON "signing_artifacts"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "signing_envelope_events_read" ON "signing_envelope_events"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "signing_envelope_events_sent" ON "signing_envelope_events"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (source = 'APP'::text) AND (status = 'SENT'::text) AND (EXISTS ( SELECT 1
   FROM signature_envelopes e
  WHERE ((e.id = signing_envelope_events.envelope_id) AND (e.deal_id = signing_envelope_events.deal_id))))));
ALTER POLICY "source_uploads_insert" ON "source_uploads"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))) AND (uploaded_by = app_current_user_id())));
ALTER POLICY "source_uploads_no_investors" ON "source_uploads"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "source_uploads_select" ON "source_uploads"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "source_uploads_update" ON "source_uploads"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((visibility = 'SHARED'::evidence_visibility) OR (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))));
ALTER POLICY "spv_vehicles_own_side" ON "spv_vehicles"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_own_side_deals() AS s(deal_id)))));
ALTER POLICY "stored_files_tenant" ON "stored_files"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "structuring_advisors_seller" ON "structuring_advisors"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))));
ALTER POLICY "structuring_burn_reserves_seller" ON "structuring_burn_reserves"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (recorded_by = app_current_user_id())));
ALTER POLICY "structuring_documents_seller" ON "structuring_documents"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (uploaded_by = app_current_user_id())));
ALTER POLICY "structuring_entries_seller" ON "structuring_entries"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (recorded_by = app_current_user_id())));
ALTER POLICY "structuring_events_seller" ON "structuring_events"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (actor_user_id = app_current_user_id())));
ALTER POLICY "structuring_tracks_seller" ON "structuring_tracks"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))) AND (opened_by = app_current_user_id())));
ALTER POLICY "sync_run_evidence_tenant" ON "sync_run_evidence"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM evidence_items e
  WHERE (e.id = sync_run_evidence.evidence_item_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "sync_runs_tenant" ON "sync_runs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "syndication_offering_items_buyer_side" ON "syndication_offering_items"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "syndication_offerings_buyer_side" ON "syndication_offerings"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "term_proposal_batches_agree" ON "term_proposal_batches"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (proposed_at IS NOT NULL) AND (agreed_at IS NULL)))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (agreed_at IS NOT NULL)));
ALTER POLICY "term_proposal_batches_buyer_side" ON "term_proposal_batches"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND ((initiated_by_side = 'BUYER'::text) OR (proposed_at IS NOT NULL))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND ((initiated_by_side = 'BUYER'::text) OR (proposed_at IS NOT NULL))));
ALTER POLICY "term_proposal_batches_proposed" ON "term_proposal_batches"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (proposed_at IS NOT NULL)));
ALTER POLICY "term_proposal_batches_seller_side" ON "term_proposal_batches"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_contributor_deals() AS s(deal_id))) AND (initiated_by_side = 'SELLER'::text)))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_contributor_deals() AS s(deal_id))) AND (initiated_by_side = 'SELLER'::text)));
ALTER POLICY "term_proposals_buyer_side" ON "term_proposals"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (EXISTS ( SELECT 1
   FROM term_proposal_batches b
  WHERE ((b.id = term_proposals.batch_id) AND ((b.initiated_by_side = 'BUYER'::text) OR (b.proposed_at IS NOT NULL)))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (EXISTS ( SELECT 1
   FROM term_proposal_batches b
  WHERE ((b.id = term_proposals.batch_id) AND (b.initiated_by_side = 'BUYER'::text))))));
ALTER POLICY "term_proposals_proposed" ON "term_proposals"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (EXISTS ( SELECT 1
   FROM term_proposal_batches b
  WHERE ((b.id = term_proposals.batch_id) AND (b.proposed_at IS NOT NULL))))));
ALTER POLICY "term_proposals_seller_side" ON "term_proposals"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_contributor_deals() AS s(deal_id))) AND (EXISTS ( SELECT 1
   FROM term_proposal_batches b
  WHERE ((b.id = term_proposals.batch_id) AND (b.initiated_by_side = 'SELLER'::text))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_seller_contributor_deals() AS s(deal_id))) AND (EXISTS ( SELECT 1
   FROM term_proposal_batches b
  WHERE ((b.id = term_proposals.batch_id) AND (b.initiated_by_side = 'SELLER'::text))))));
ALTER POLICY "term_responses_insert" ON "term_responses"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (responded_by = app_current_user_id()) AND app_terms_open_for_response(batch_id) AND (EXISTS ( SELECT 1
   FROM term_proposal_batches b
  WHERE ((b.id = term_responses.batch_id) AND (((b.initiated_by_side = 'BUYER'::text) AND (term_responses.deal_id IN (SELECT s.deal_id FROM app_seller_contributor_deals() AS s(deal_id)))) OR ((b.initiated_by_side = 'SELLER'::text) AND (term_responses.deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))))))))));
ALTER POLICY "term_responses_read" ON "term_responses"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "term_signoffs_in_app" ON "term_signoffs"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (method = 'IN_APP'::text) AND (user_id = app_current_user_id()) AND (app_current_signatory(deal_id, side) = app_current_user_id()) AND (EXISTS ( SELECT 1
   FROM term_proposal_batches b
  WHERE ((b.id = term_signoffs.batch_id) AND (b.agreed_at IS NOT NULL) AND (b.declined_at IS NULL))))));
ALTER POLICY "term_signoffs_read" ON "term_signoffs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "third_party_confirmation_events_no_investors" ON "third_party_confirmation_events"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "third_party_confirmation_events_read" ON "third_party_confirmation_events"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) OR (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))))));
ALTER POLICY "third_party_confirmation_events_write" ON "third_party_confirmation_events"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) OR (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id)))) AND (actor_user_id = app_current_user_id())));
ALTER POLICY "third_party_confirmations_change" ON "third_party_confirmations"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) OR (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[]))));
ALTER POLICY "third_party_confirmations_no_investors" ON "third_party_confirmations"
  USING ((NOT (deal_id = ANY ((SELECT app_current_investor_deal_ids())::uuid[]))));
ALTER POLICY "third_party_confirmations_propose" ON "third_party_confirmations"
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (proposed_by = app_current_user_id()) AND (status = 'PROPOSED'::text)));
ALTER POLICY "third_party_confirmations_read" ON "third_party_confirmations"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND ((deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) OR (deal_id IN (SELECT s.deal_id FROM app_seller_party_deals() AS s(deal_id))))));
ALTER POLICY "users_select" ON "users"
  USING (((auth0_subject = app_current_auth_subject()) OR (id = app_current_user_id()) OR ((SELECT app_is_org_member()) AND (id IN ( SELECT m.user_id
   FROM organization_memberships m
  WHERE (m.organization_id = app_current_organization_id())))) OR (id IN ( SELECT d.user_id
   FROM deal_memberships d
  WHERE ((d.organization_id = app_current_organization_id()) AND (d.deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (d.status = 'ACTIVE'::membership_status))))));
ALTER POLICY "valuation_assumption_sets_buyer_side" ON "valuation_assumption_sets"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (created_by = app_current_user_id())));
ALTER POLICY "valuation_runs_buyer_side" ON "valuation_runs"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (ran_by = app_current_user_id())));
ALTER POLICY "valuation_scenarios_buyer_side" ON "valuation_scenarios"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "valuation_submission_decisions_buyer_side" ON "valuation_submission_decisions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (decided_by = app_current_user_id()) AND (NOT (EXISTS ( SELECT 1
   FROM valuation_submissions s
  WHERE ((s.id = valuation_submission_decisions.submission_id) AND (s.submitted_by = app_current_user_id())))))));
ALTER POLICY "valuation_submissions_buyer_side" ON "valuation_submissions"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id))) AND (submitted_by = app_current_user_id())));
ALTER POLICY "venture_offers_buyer_side" ON "venture_offers"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
ALTER POLICY "venture_raise_settings_buyer_side" ON "venture_raise_settings"
  USING (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))))
  WITH CHECK (((organization_id = app_current_organization_id()) AND (deal_id = ANY ((SELECT app_current_deal_ids())::uuid[])) AND (deal_id IN (SELECT s.deal_id FROM app_buyer_side_deals() AS s(deal_id)))));
COMMIT;
