-- T-199 The AI-platform module for pharma and biotech pacts (ADR 0078). Expand only.
-- 1. deals.pack_modules: the optional modules a pact has switched on (today only AI_PLATFORM, on a
--    PHARMA_BIOTECH pact). Set at pact creation or in the pact's settings by the deal lead; every change is
--    audited (`deal.pack_modules_set`). Empty for every existing pact, so nothing about them changes; old
--    code ignores the column. RLS on deals as before (the table's grants cover the new column).
-- 2. Two CSV import targets (ADR 0042): the dataset register and the model register. Metadata only: the
--    registers name datasets and models, their sources, licences and lab evidence, never the data, the
--    sequences, the structures or the compounds.
-- Rollback: drop the column and its check; the enum values stay (unused), as enum values cannot be dropped.
ALTER TABLE deals ADD COLUMN pack_modules TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE deals ADD CONSTRAINT deals_pack_modules_check CHECK (pack_modules <@ ARRAY['AI_PLATFORM']::TEXT[]);
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'PHARMA_DATASET_REGISTER';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'PHARMA_MODEL_REGISTER';
