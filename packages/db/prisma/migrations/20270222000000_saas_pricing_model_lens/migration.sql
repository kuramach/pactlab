-- T-219 Software & SaaS pack: the pricing-model lens (`software.pricing-model`, ADR 0083). Expand only.
-- Two CSV import targets (ADR 0010, ADR 0042), offered only on a pact whose lens selection has the lens on: the
-- pricing model of each billing line as its invoice or contract states it, and seats per customer and period from
-- billing or licence exports (counts only). No new table: every check is deterministic over imported rows.
-- Rollback: nothing to drop; the enum values stay (unused), as enum values cannot be dropped.
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'SAAS_PRICING_TAGS';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'SAAS_SEAT_COUNTS';
