-- T-200d (ADR 0078 slice 2): the bank feed through Plaid.
-- - organization_flags.bank_account_cap: the most bank accounts a pact of the organization may connect (Plaid bills
--   Transactions per account a month). An operator setting, 1–25, default 5; read by the app through a function.
-- A bank connection is an ordinary verified source (provider 'plaid'): its Item id is the provider account, its access
-- token lives only in the credential store, its records are SELLER_RESTRICTED. Ledger ↔ bank and Stripe ↔ bank results
-- are forensic_results rows with check TRIANGULATION, as T-200 defined them.
-- Expand only. Rollback: DROP FUNCTION app_bank_account_cap(uuid), app_ops_bank_account_cap(uuid, uuid),
-- app_ops_set_bank_account_cap(uuid, uuid, integer); ALTER TABLE organization_flags DROP COLUMN bank_account_cap.

ALTER TABLE "organization_flags" ADD COLUMN "bank_account_cap" SMALLINT;
ALTER TABLE "organization_flags" ADD CONSTRAINT "organization_flags_bank_account_cap_check" CHECK ("bank_account_cap" IS NULL OR "bank_account_cap" BETWEEN 1 AND 25);

-- The cap a pact of this organization runs under: the operator's setting, else 5.
CREATE FUNCTION app_bank_account_cap(p_org uuid) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ SELECT coalesce((SELECT f.bank_account_cap::integer FROM organization_flags f WHERE f.organization_id = p_org), 5) $$;

CREATE FUNCTION app_ops_bank_account_cap(p_actor uuid, p_org uuid) RETURNS integer
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  RETURN app_bank_account_cap(p_org);
END
$$;

CREATE FUNCTION app_ops_set_bank_account_cap(p_actor uuid, p_org uuid, p_cap integer) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  PERFORM app_ops_require(p_actor);
  IF p_cap IS NULL OR p_cap < 1 OR p_cap > 25 THEN RAISE EXCEPTION 'cap out of range' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_org) THEN RAISE EXCEPTION 'no organization' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO organization_flags (organization_id, bank_account_cap, updated_by, updated_at)
  VALUES (p_org, p_cap, p_actor, now())
  ON CONFLICT (organization_id) DO UPDATE SET bank_account_cap = EXCLUDED.bank_account_cap, updated_by = EXCLUDED.updated_by, updated_at = now();
  PERFORM app_ops_audit(p_actor, p_org, 'org.bank_account_cap_set', 'organization', p_org);
END
$$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['app_bank_account_cap(uuid)', 'app_ops_bank_account_cap(uuid, uuid)', 'app_ops_set_bank_account_cap(uuid, uuid, integer)'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO pactlab_ops', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pactlab_app', fn);
  END LOOP;
END
$$;
