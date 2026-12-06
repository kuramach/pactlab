-- Expand-only import target for confirmed multifamily insurance quote entries.
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'MULTIFAMILY_INSURANCE_QUOTE';
