-- T-184c Five years of history for hospitals, commercial property and hotels (ADR 0057 addendum). Expand only.
-- One CSV import target (ADR 0010): the commercial property seller's occupancy history by month (rentable and
-- leased square feet, base rent billed, square feet expired), read by year beside the P&L. Hospitals and hotels
-- read the census, payer-mix and operating-history imports they already have. No new table.
-- Rollback: nothing to drop; the enum value stays (unused), as enum values cannot be dropped.
ALTER TYPE "import_target" ADD VALUE IF NOT EXISTS 'CRE_OCCUPANCY_HISTORY';
