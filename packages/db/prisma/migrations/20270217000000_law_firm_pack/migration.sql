-- T-209 Law firm pack: the two-entity platform deal (ADR 0081). Expand only.
-- A new company type and eight CSV import targets (ADR 0010): the office register, the two-entity map (MSO and
-- practice), fees by client and originator, WIP and receivables ageing, carrier panel rates, the partner register
-- (pseudonymous), the conflicts-check record and the trust account reconciliations.
-- No new table: every check is deterministic over imported rows and quoted document pages.
-- Rollback: nothing to drop; the enum values stay (unused), as enum values cannot be dropped.
ALTER TYPE "company_type" ADD VALUE IF NOT EXISTS 'LAW_FIRM';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'LAW_OFFICES';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'LAW_ENTITY_MAP';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'LAW_MATTER_BILLING';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'LAW_AGEING';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'LAW_PANEL_RATES';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'LAW_PARTNERS';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'LAW_CONFLICTS';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'LAW_TRUST_RECONCILIATIONS';
