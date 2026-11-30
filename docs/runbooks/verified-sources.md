# Verified sources: QuickBooks Online and Xero (T-200, T-200b, T-200e, ADR 0078)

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

## Xero (T-200e)
- Only the synthetic organisations connect today (`kestrel-clean`, `kestrel-cooked`, `POST /v1/deals/:dealId/verified-sources/xero`). Live Xero consent is T-200j.
- Posting lag reads NOT_AVAILABLE on every Xero source: Xero states no record-created time on invoices. That is expected, not a failure.
- Each pull reads invoice history for the 50 most recently changed invoices and records an issue naming how many it read. If Xero rate-limits the history read, the pull still succeeds with fewer; **Pull again** later reads the same invoices.
