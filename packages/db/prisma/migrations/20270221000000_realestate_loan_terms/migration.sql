-- T-239 The shared real-estate loan-terms layer and the multifamily assumable-debt lens. Expand only.
-- One CSV import target (ADR 0010): loans and new-debt quotes as their documents state them, offered on the
-- multifamily and commercial property packs (and demanded only where the assumable-debt lens is on, ADR 0083).
-- No new table: the lens's check is deterministic over the imported rows and quoted document pages.
-- Rollback: nothing to drop; the enum value stays (unused), as enum values cannot be dropped.
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'REALESTATE_LOAN_TERMS';
