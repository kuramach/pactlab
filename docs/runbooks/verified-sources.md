# Verified sources: QuickBooks Online (T-200, T-200b, ADR 0078)

The seller grants read access to its QuickBooks company; Pactlab pulls it server to server.

## Turning live consent on in an environment
1. In the Intuit Developer portal, create Pactlab's app (Kumar; one per environment, sandbox keys for dev and stage, production keys for live once Intuit's app review passes). Add the redirect URI `https://<app host>/settings/verified-sources/quickbooks/callback` exactly. Scope: `com.intuit.quickbooks.accounting` (Intuit offers no read-only accounting scope; Pactlab calls GET endpoints only).
2. Put the client id and secret in the environment's Secrets Manager values and set them on the API task as `QUICKBOOKS_CLIENT_ID` and `QUICKBOOKS_CLIENT_SECRET`; set `QUICKBOOKS_ENVIRONMENT=production` on live (default `sandbox`). `unset` counts as not set. A half-set pair stops the API at startup, by design.
3. The API also needs its credential store (Secrets Manager, `CREDENTIAL_STORE=secretsmanager`; locally the encrypted store). Without one, live consent stays off and the page says so.
4. Check: Sources → Verified sources, as a seller contributor, shows **Connect QuickBooks**.

Not yet automated (T-200i): a `scripts/verified-source-key.sh` helper and the CDK secrets.

## When a pull fails
- `UNAUTHORIZED` on the run: the seller's grant is gone (revoked at Intuit, or the refresh token lapsed after about 100 days unused). Ask the seller to revoke on the page and connect again. Nothing pulled before is lost.
- `RATE_LIMITED` / `UNAVAILABLE`: Intuit is slow or down; **Pull again** later. Runs are replay-safe.
- Endpoints come from Intuit's discovery document at run time; if Intuit changes them to a host outside `appcenter.intuit.com`, `oauth.platform.intuit.com` or `developer.api.intuit.com`, sign-in fails closed with "Intuit could not be reached". Review the change before widening the allowlist in `packages/connectors/src/ledger/quickbooks.oauth.ts`.

## Revoking
The seller's **Revoke access** revokes the grant at Intuit, destroys the stored credential and stops further pulls. The audit entry (`verified_source.revoked`) records whether Intuit confirmed the revocation; if it did not, the credential is still destroyed, and the seller can also disconnect Pactlab from their Intuit account's connected apps.

# The bank feed: Plaid (T-200d)

The seller connects its business bank through Plaid Link (Transactions and Identity, never Auth: Pactlab never receives an account or routing number). Pactlab pulls up to 730 days of posted transactions server to server; every response is recorded with Plaid's `request_id` and its SHA-256. Accounts are stored by the bank's mask and an HMAC of Plaid's account id, never the id itself; owners' phones, emails and addresses are dropped.

Plaid is paid per connection (Kumar's approval, 2026-11-29: Pay as you go, about $2–6 per pact). Two guards keep it bounded:
- **Auto-disconnect:** closing the pact (Close tab, or stage CLOSED), withdrawing it (status ARCHIVED, or a no-go at screening), deleting it, or the seller revoking the connection removes the Item at Plaid (`/item/remove`) and destroys its access token. Each removal is a `verified_source.revoked` audit entry saying `removed at Plaid: confirmed` or `not confirmed`.
- **Spend cap:** a pact connects at most 5 bank accounts by default. An operator changes it per organization (1–25): `PUT /v1/admin/organizations/<org id>/bank-account-cap` with `{"cap": n}` (audited `org.bank_account_cap_set`; `GET` the same path reads it). A Link that would go past the cap is refused before the seller signs in, or, if the bank turns out to hold more accounts than allowed, its Item is removed at Plaid straight away and nothing is kept (`verified_source.connect_refused`).

## Turning the bank feed on in an environment
1. Plaid grants access (Kumar's checklist, T-198 step D). Sandbox keys work straight away for dev, qa and stage; live needs Production access.
2. `scripts/channel-key.sh <env> plaid` (hidden input): the client ID and the secret (Production on live). It writes `pactlab/<env>/messaging/plaid` (`clientId`, `secret`; `unset` is off) and restarts the API, which reads them as `PLAID_CLIENT_ID` and `PLAID_SECRET`. `PLAID_ENVIRONMENT` is `production` on live and `sandbox` elsewhere (CDK). A half-set pair stops the API at startup.
3. The API needs its credential store, as for QuickBooks. Without one, live bank links stay off.
4. Check: Sources → Verified sources, as a seller contributor, shows **Connect a bank**. To turn it off: `scripts/channel-key.sh <env> plaid off`.

## Comparing with the bank
The buyer side's **Compare now** compares, by complete calendar quarter inside the span both sides cover:
- ledger revenue (QuickBooks invoices) against every bank deposit except transfers between the company's own accounts;
- Stripe's billed revenue against the deposits the bank names as Stripe's, allowing up to 3.5% below for Stripe's fees.
Agreement within 2% in every quarter shows the ledger's figures as **level 5** ("Triangulated: …") while it is the latest result; a mismatch drafts a −1 finding citing both sides for a person to decide. Revenue booked on invoices and cash arriving in the bank can differ honestly by timing at quarter edges; the finding says to ask the seller to reconcile.

## When a bank pull fails
- `UNAUTHORIZED`: the seller must sign in at their bank again (Plaid `ITEM_LOGIN_REQUIRED`). Ask them to revoke and connect again.
- "Plaid is still gathering the transactions": the first pull right after Link can come before Plaid has the history; **Pull again** in a few minutes.
