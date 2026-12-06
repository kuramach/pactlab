-- T-241 Multifamily pack: the build-to-rent lens (`multifamily.build-to-rent`, ADR 0084, ADR 0083). Expand only.
-- Four CSV import targets (ADR 0010, ADR 0042), offered only on a pact whose lens selection has the lens on: the
-- per-home register (build status, lease status and rent), per-home expense lines, the forward commitments (forward
-- purchase agreement or builder JV terms, one row per phase) and the pro forma by phase. No new table: every check is
-- deterministic over imported rows.
-- Rollback: nothing to drop; the enum values stay (unused), as enum values cannot be dropped.
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'MULTIFAMILY_BTR_HOMES';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'MULTIFAMILY_BTR_EXPENSES';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'MULTIFAMILY_FORWARD_COMMITMENTS';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'MULTIFAMILY_BTR_PRO_FORMA';
