-- T-220 Software pack: the AI inference-cost lens (`software.ai-cost`, ADR 0083). Expand only.
-- Three CSV import targets (ADR 0010, ADR 0042), offered only on a pact whose lens selection has `software.ai-cost`
-- on: model-provider spend by month (with the seller's plan), the AI-attributed ARR the seller states, and the
-- provider contracts' price-protection terms. No new table: every check is deterministic over imported rows.
-- Rollback: nothing to drop; the enum values stay (unused), as enum values cannot be dropped.
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'SOFTWARE_AI_COST';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'SOFTWARE_AI_ARR';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'SOFTWARE_AI_PROVIDER_TERMS';
