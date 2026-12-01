-- T-201 (ADR 0078 addendum): property-management connectors for multifamily. The multifamily forensics and
-- cross-checks over a property-management pull record their results beside the ledger's. Expand only: the
-- check on forensic_results.check_name is widened; no row changes.
--
-- Rollback: delete forensic_results rows whose check_name is one of the seven names added here, then restore the
-- check from 20270210000100_verified_source_ledger.
ALTER TABLE "forensic_results" DROP CONSTRAINT "forensic_results_check_check";
ALTER TABLE "forensic_results" ADD CONSTRAINT "forensic_results_check_check" CHECK ("check_name" IN (
  'COMPANY_AGE', 'POSTING_LAG', 'EDIT_ACTIVITY', 'IDENTITY', 'BENFORD', 'ROUND_AMOUNTS', 'SMOOTH_SERIES', 'DUPLICATE_DOCUMENT_NUMBERS', 'TRIANGULATION',
  'PROPERTY_ADDED_LATE', 'LEASE_BACKDATING', 'OCCUPIED_NO_PAYMENTS', 'RENT_BUMP_CLUSTER', 'CONCESSION_MISMATCH', 'RENT_ROLL_VS_T12', 'OCCUPANCY_VS_HISTORY'
));
