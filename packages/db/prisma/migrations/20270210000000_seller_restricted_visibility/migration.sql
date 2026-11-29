-- T-200 (ADR 0078 §4, §6): a verified-source pull is seller-restricted evidence. The enum value is added on its
-- own, because a value added in a transaction cannot be used by that transaction (the policies that read it are
-- in the next migration). Expand only: no row uses it until a verified source is connected. Rollback: nothing to
-- drop; the value stays unused.
ALTER TYPE "evidence_visibility" ADD VALUE IF NOT EXISTS 'SELLER_RESTRICTED';
