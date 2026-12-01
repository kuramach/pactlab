-- T-210 The dental practice variant of the small clinics pack (a pack module, ADR 0078 addendum). Expand only.
-- 1. deals.pack_modules may now hold DENTAL (on a SMALL_CLINICS pact) beside AI_PLATFORM. The check is
--    replaced by a wider one in one transaction; every stored value still satisfies it, and old code ignores
--    a value it does not know (`isPackModuleId`).
-- 2. Seven CSV import targets (ADR 0042): dental production by provider, collections by payer, the patient
--    base and hygiene recall, the associate register, malpractice cover and board standing, and the two-entity
--    structure register with its ownership regime by state. Pseudonymous references and aggregates only (rule 7).
-- Rollback: restore the narrower check after clearing DENTAL from pack_modules (the module's evidence stays and
--    is simply not read); the enum values stay (unused), as enum values cannot be dropped.
ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_pack_modules_check;
ALTER TABLE deals ADD CONSTRAINT deals_pack_modules_check CHECK (pack_modules <@ ARRAY['AI_PLATFORM', 'DENTAL']::TEXT[]);
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'DENTAL_PRODUCTION';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'DENTAL_COLLECTIONS';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'DENTAL_PATIENT_BASE';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'DENTAL_ASSOCIATES';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'DENTAL_COMPLIANCE';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'STRUCTURE_REGISTER';
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'STRUCTURE_OWNERSHIP_REGIME';
