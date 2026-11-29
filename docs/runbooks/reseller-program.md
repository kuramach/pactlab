# Reseller program (T-093, ADR 0071)

## What runs where
- Applications: `pactlab.ai/resellers` (static) posts to the app's `/partners/apply`, which forwards to `POST /v1/public/resellers/applications`.
- Operators: Admin → **Resellers** (applications by market, standing, reassignment, deal registrations, flags).
- Resellers: `/reseller` in the app, after claiming the emailed link at `/reseller/claim`.
- Customers: Settings → **Partner code** (pre-filled from a `/r/<code>` referral link).

## Stripe Connect: a paid dependency, not enabled anywhere
Fees as listed on Stripe's Connect pricing page (https://stripe.com/connect/pricing), read 2026-11-28 through a search summary of that page (confirm on the page before approving):
- If Stripe handles pricing for connected accounts: no Connect fee to the platform.
- If the platform handles pricing (Pactlab's case: Pactlab pays resellers): **$2 per monthly active account** and **0.25% + 25¢ per payout**.
- Instant Payouts, cross-border payouts and currency conversion carry further fees listed on that page and in Stripe's payouts docs.

Until Kumar records his approval in the task file, every environment uses `FixturePayoutProvider` (no Stripe call; synthetic FX rates dated 2026-11-27). After approval: write the live adapter behind `PayoutProvider`, add its keys as Secrets Manager values, and enable it per environment.

## Changing the terms
Insert a new `reseller_program_terms` version with an `effective_from`. Existing resellers and attributions keep their version. Never edit a version in place.

## Flags
Self-dealing, second code, unknown code, a code from another reseller on a registered prospect. Review in the console; reassign with a reason if warranted (both resellers see it).

## Certification (T-191, ADR 0073)
- **The gate:** only a `CERTIFIED` reseller's code and link attribute new customers, register deals or download the kit. Existing clients and commissions are never affected.
- **Videos:** Admin → Resellers → *Certification* → *Training videos*: paste the unlisted Vimeo or YouTube link per module; only provider and id are stored. Clear to unpublish. No deploy.
- **A new exam version:** add `apps/api/src/resellers/certification/banks/v<N>.json` (the next number; same shape as v1, every question with exactly one answer) in a PR. Once deployed, *Publish version N* in the console. Every certified reseller moves to *Re-certification needed* at once. Never edit a published bank file: the console shows "not in the repo, or changed" if its digest no longer matches.
- **Exempt:** a reseller needing re-certification can be exempted for the current version with a reason (recorded, audited, shown to them).
- **Revoke / reinstate:** with a reason; revocation stops new attribution immediately. Both are in the audit log (`reseller.certification_revoked` / `_reinstated`).
- **Attempts:** the *Attempts* count in the table opens that reseller's history (scores, versions, sections to restudy). Answers are kept in the database for audit and never shown to the reseller.
