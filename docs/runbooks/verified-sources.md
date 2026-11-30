# Verified sources: QuickBooks Online, Xero, NetSuite, HubSpot and Salesforce; independent confirmations and the clean team (T-200, T-200b, T-200e, T-200f, T-200g, T-200h, ADR 0078)

The seller grants read access to its QuickBooks company; Pactlab pulls it server to server.

## Turning live consent on in an environment
1. In the Intuit Developer portal, create Pactlab's app (Kumar; one per environment, sandbox keys for dev and stage, production keys for live once Intuit's app review passes). Add **both** redirect URIs exactly:
   - `https://<app host>/settings/verified-sources/quickbooks/callback` (the seller connects from the pact, signed in);
   - `https://<app host>/rinse/quickbooks/callback` (a preparer connects from Pactlab Rinse, T-200i; this page is signed out, because the preparer's browser holds no Pactlab session).
   Scope: `com.intuit.quickbooks.accounting` (Intuit offers no read-only accounting scope; Pactlab calls GET endpoints only).
2. Deploy the environment once (it creates `pactlab/<env>/verified-sources/quickbooks`, every field `unset`), then run `scripts/verified-source-key.sh <env>` and paste the client id and secret (typed hidden, sent on stdin). It stores `production` for live and `sandbox` elsewhere (`scripts/verified-source-key.sh stage production` to override) and restarts the API. `scripts/verified-source-key.sh <env> off` turns live consent off again; grants already made stay. A half-set pair stops the API at startup, by design (`packages/config`).
3. The API also needs its credential store (Secrets Manager, `CREDENTIAL_STORE=secretsmanager`; locally the encrypted store). Without one, live consent stays off and the page says so.
4. Check: Sources → Verified sources, as a seller contributor, shows **Connect QuickBooks**; in Pactlab Rinse, a signed-in preparer with a pact chosen sees **Connect QuickBooks** on the set-up screen.

Locally, set `QUICKBOOKS_CLIENT_ID`, `QUICKBOOKS_CLIENT_SECRET` (and optionally `QUICKBOOKS_ENVIRONMENT`, `QUICKBOOKS_MINOR_VERSION`) in `.env`.

## Connecting from Pactlab Rinse (T-200i)
- The preparer chooses the pact on Rinse's set-up screen and presses **Connect QuickBooks**; Intuit's page opens in the system browser (Rinse opens only `https://appcenter.intuit.com`).
- After approval the browser lands on `/rinse/quickbooks/callback`, which says it is connected. The source is created on the bound pact by `app_rinse_verified_source_connect` (owned by `pactlab_auth`): only for the preparer's own live binding, while they hold a live session, audited `verified_source.connected` with the preparer as actor. The same company again replaces the stored grant on the same source.
- **No pull runs from Rinse.** The preparer is not on the pact; the first pull is the seller's party's **Pull again** on Sources → Verified sources (shown as connected via Rinse). Running it as a system actor is open for Kumar (T-200i).
- A sign-in begun before the deal team revoked the binding finishes nothing, and its grant is revoked at Intuit; the page says to start again.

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

## CRMs: HubSpot and Salesforce (T-200g)
- Only the synthetic accounts connect today: HubSpot `wren-clean`, `wren-cooked` (`POST /v1/deals/:dealId/verified-sources/hubspot`, body `{ "portal": … }`) and Salesforce `finch-clean`, `finch-cooked` (`…/salesforce`, body `{ "org": … }`). They pair with the QuickBooks company `northwind-clean`. Live consent is T-200l.
- **Run checks** on a CRM compares new customers' closed-won by quarter with their first invoices in every verified ledger on the pact (the invoice may fall in the won quarter or the next). With no ledger connected the result is NOT_AVAILABLE; connect the ledger and run checks again.
- A mismatch is a draft for a person to decide, citing the deals and invoices. Common honest causes to rule out before reading it as inflated bookings: customers billed monthly (the first invoice is a fraction of the deal), account names in the CRM that differ from the customer names in the ledger beyond case, punctuation and legal suffixes, and deals won in a different currency (those read NOT_AVAILABLE, never compared).
- The two most recent quarters are not compared until the quarter after each has ended, so a fresh win is never a mismatch for want of an invoice.
- Salesforce has **no read-only scope**: ask the seller for a dedicated integration user whose profile can read Opportunity and Account only. HubSpot asks for `crm.objects.deals.read`, `crm.objects.companies.read` and `oauth`, which are read-only.
- If a live Salesforce pull fails with HTTP 400 after a release, a field in `SALESFORCE_OPPORTUNITY_QUERY` (`packages/connectors/src/crm/salesforce.ts`) was renamed or is not visible to the integration user's profile; check it with `sobjects/Opportunity/describe`.
- HubSpot's deal history is kept as each earlier amount, close date and stage, with when and how it was set (`CRM_UI`, `IMPORT`, `API`, …), never who. No check reads it yet.

## Independent confirmations and the clean team (T-200h)
- **Sending needs email.** Without the environment's email sender, a consented request cannot be sent (503 `EMAIL_NOT_CONFIGURED`, and the card says so). The form lives on the web origin at `/confirm/<token>`.
- **A counterparty says the link does not work.** Links work once and for 14 days. Check the request's trail on the card: `ANSWERED` means it was used; `EXPIRED` or `WITHDRAWN` means it is closed. Propose a new request (the seller consents again); never resend an old one, because the token is not stored.
- **An answer is shown but not marked as evidence.** The evidence is written when the answer arrives, under the requester's own access; if the requester has left the pact it is written on the next buyer-side read of the page. Open the page as anyone on the buyer side.
- **The address** is the buyer's to source (a bank's published confirmation address, a call to the customer's finance team) and is recorded with where it was found. The seller never sees it; never ask the seller for it.
- **Clean team.** A member reads clean-team releases only once both the seller and the buyer's deal lead approved them, and only at the LOI stage. If a member says they see nothing: check the card shows them Active, the release is not withdrawn, and the pact is at LOI. Ending a membership closes access on the next read. Every read of clean-team names is in the audit log as `clean_team.read`.
- Both run on buyer-led pacts only for now; a sale answers `SELLER_LED_NOT_YET`.
