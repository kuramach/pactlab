# Verified sources: QuickBooks Online, Xero and NetSuite (T-200, T-200b, T-200e, T-200f, ADR 0078)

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

## NetSuite (T-200f)
- Only the synthetic accounts connect today (`heron-clean`, `heron-cooked`, `POST /v1/deals/:dealId/verified-sources/netsuite`). Live NetSuite consent is T-200k.
- Company age reads NOT_AVAILABLE on every NetSuite source: NetSuite states no account creation date. That is expected, not a failure.
- NetSuite has **no read-only scope**. Pactlab asks for `rest_webservices` only and reads through four constant SuiteQL SELECTs. What Pactlab can read is the role the seller grants, so ask the seller's NetSuite administrator for a dedicated role, never Administrator:
  - Setup: **REST Web Services** and **Log in using OAuth 2.0 Access Tokens** (the levels NetSuite requires for them); **SuiteAnalytics Workbook** if NetSuite asks for it (Oracle's REST prerequisites list it);
  - Lists: **System Notes for Analytics and REST** (without it NetSuite returns only the integration user's own changes, and the pull records "No system notes were returned"); **Subsidiaries**, **Customers**, **Currency**: View;
  - Transactions: **Invoice** and **Customer Payment**: View;
  - nothing at Create, Edit or Full on any record, and never **OAuth 2.0 Authorized Applications Management** (NetSuite then refuses REST access through OAuth 2.0).
  The exact permission names are confirmed in a sandbox in T-200k before live is enabled.
- If the pull says "No system notes were returned for invoices", the role lacks System Notes for Analytics and REST, or the account has "Log System Notes on Updates Only" on. The edit trail is then unknown, not clean.
- A NetSuite refresh token lasts seven days; after that a pull fails `UNAUTHORIZED` and the seller connects again (live, T-200k).
- A query refused with HTTP 400 after a NetSuite release usually means a column was renamed; check `NETSUITE_QUERIES` in `packages/connectors/src/ledger/netsuite.ts` against the Records Catalog.
