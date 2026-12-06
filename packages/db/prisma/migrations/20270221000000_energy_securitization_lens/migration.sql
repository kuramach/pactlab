-- T-217 Energy pack: the securitization lens (`energy.abs`, ADR 0043 addendum, ADR 0083). Expand only.
-- Two CSV import targets (ADR 0010, ADR 0042), offered only on a pact whose lens selection has `energy.abs` on: the
-- structure's own stated terms (one row per structure, from the term sheet or note terms) and the hedge positions on
-- the securitized volumes. No new table: every check is deterministic over imported rows, the reserve report's
-- figures and the existing production model. The interest register gains two optional columns (field, basin) in
-- code only.
-- Rollback: nothing to drop; the enum values stay (unused), as enum values cannot be dropped.
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'ENERGY_ABS_STRUCTURE';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'ENERGY_HEDGES';
