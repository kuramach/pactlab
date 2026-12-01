# Verified sources: QuickBooks Online, Xero, NetSuite, HubSpot, Salesforce and Buildium; Stripe triangulation; independent confirmations and the clean team (T-200, T-200b, T-200c, T-200e, T-200f, T-200g, T-200h, T-200j, T-200k, T-200l, T-201b, ADR 0078)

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

## Connecting
- **Who:** the seller's party only — the seller's contributor on a buyer-led pact, the seller's own side on a sale. The buyer cannot connect (403).
- **Live:** Sources → Verified sources → **Connect QuickBooks**, then the seller signs in at Intuit and picks the company. The first pull runs at once.
- **Synthetic companies** (any environment, no Intuit app needed): `northwind-clean` and `northwind-cooked`, from the same page or `POST /v1/deals/:dealId/verified-sources/quickbooks` with `{ "company": "northwind-cooked" }`. They run the same normalization, provenance and forensics as a live pull.
- **What lands:** every record is level 4, `SELLER_RESTRICTED`, and names the Intuit response it came from (endpoint, time, `intuit_tid`, SHA-256). The buyer reads it only through the staged disclosure view.
- **Pull again** when the seller's books have moved on; a new pull makes level 5 stale until forensics run again.

## Test with a real Buildium account (T-201b)
For Kumar, step by step. Live Buildium is on in **live** only (`buildiumLive: true` in `infra/cdk/config/prod.ts`,
`BUILDIUM_LIVE=on`); everywhere else only the synthetic Briarwood accounts connect. Locally, set `BUILDIUM_LIVE=on` in
`.env` (the API also needs its local credential store, `LOCAL_SECRETS_DIR` and `LOCAL_SECRETS_KEY`).

1. **Check the plan is Premium.** Buildium offers its Open API on the Premium plan only. In Buildium, Settings →
   Application settings → Api settings must show **Open API** switched on (an administrator turns it on and saves).
2. **Create a read-only key.** Settings → **Developer Tools** → **Create API Key**. Name it `Pactlab`, then tick
   **View** only for: Administration (Account Information); Rentals (Rental properties and units, Leases, Lease
   transactions, Outstanding Balances); Accounting (Bank Accounts, BankAccount, General Ledger Accounts, General Ledger
   Transactions). Buildium lets a key be restricted to read-only access (GET only). Copy the **client ID** and the
   **secret**: Buildium shows the secret once.
3. **Create a multifamily pact** in live: Start a pact, seller type **Multifamily**. Invite yourself (another address)
   as the seller contributor, or use the seller account you already have on the pact: only the seller's party connects.
4. **Connect Buildium.** As the seller, open the pact → Sources → **Verified sources** → **Connect Buildium**. Paste the
   client ID and the secret (the secret field is masked) and press **Check and connect**. Expect "Connected to
   <your Buildium company>: N properties". A wrong key says so in plain words and nothing is kept; a key missing a
   permission names what to tick. The first pull runs at once (a few minutes for a large portfolio; at most 3,000
   requests a pull, and a partial read says so on the source).
5. **What to check:**
   - **The rent roll at level 4:** the Buildium source shows trust level 4, connected live, and its provenance lists
     each Buildium endpoint (`/v1/rentals/units`, `/v1/leases`, …) with a SHA-256 and "body not retained".
   - **The cross-checks:** as the deal lead, run the checks (`POST …/verified-sources/:id/forensics`, or connect the
     owner's QuickBooks too for rent collected against the books). "Property added late" reads as not available
     (Buildium states no date a property was added) and "concessions" waits on the lease files (T-201d); the others run.
     Compare one month of the books with Buildium's own income statement: Pactlab reads each GL account's total as its
     magnitude (Buildium's document does not state the sign); tell the team if a month disagrees.
   - **Tenants pseudonymised for the buyer:** as the deal lead, the property disclosure shows aggregates before the
     NDA, "Unit A-12 / Tenant 47" after it, and real units and names only once you, the seller, release them after the
     LOI.
   - **No contact details:** no tenant email, phone, address, date of birth or tax id, and no bank account number,
     appears anywhere in the pact.
6. **Revoke.** As the seller, **Revoke** on the Buildium source. Pactlab deletes the stored key at once and labels what
   it pulled ("revoked on <date>"). Then delete the key in Buildium too (Developer Tools → the key → Delete): Buildium
   has no revocation call Pactlab can make.

If a pull fails: a 401 means the key was deleted or rotated in Buildium (connect again with a new key); a 403 means a
permission was unticked; "Buildium asked Pactlab to slow down" means try again in a few minutes (Pactlab already backed
off and retried).

## Re-running forensics
- **Who:** the buyer side with `DEAL_WRITE` (deal lead, analyst): `POST /v1/deals/:dealId/verified-sources/:connectionId/forensics` (the web page has no button for it yet). Audited as `forensics.run`.
- **When:** after every new pull, and after a Stripe export is imported or withdrawn, so the triangulation reads current data.
- **Safe to repeat:** a re-run drafts nothing new for an unchanged result (the draft's fingerprint is the check, its key and its figures). A changed figure (a new quarter, a corrected Stripe export) drafts once more; the earlier draft stays for the reviewer to reject or supersede.
- **Every FLAG is a draft**, cited to a buyer-only `forensics.result` evidence item with `DERIVED_FROM` edges to the records behind it (up to 25). Nothing is accepted, priced or shown to the seller automatically.

## What each check means
Thresholds are `FORENSIC_THRESHOLDS` in `packages/calculations/src/forensics/checks.ts` (engine `forensics-1`); each result states the ones it used.

| Check | It flags (a −1 draft unless noted) | What to ask the seller |
|---|---|---|
| Company age | transactions more than 30 days before the company file was created, or a file younger than 12 months holding 24 months or more | the migration record, if the books were moved from another system |
| Posting lag (one per fiscal year) | over 50% of a year's revenue created within any 14 days, more than 60 days after that year ended | why the year was entered late, and the original system |
| Edit activity | always *not available* on QuickBooks Online: its API offers no audit log | the audit log export from the QuickBooks UI, if the question matters |
| Identity | the company's legal name differs from the pact's target after removing case, punctuation and legal suffixes | which entity the ledger belongs to |
| First digits (Benford) | over 1,000 invoices of 10 or more whose first digits deviate from Benford's by a mean absolute deviation above 0.015 (a screen, not proof) | how prices are set |
| Round amounts | more than 20% of invoices of 1,000 or more are whole multiples of 100 | the contracts behind them |
| Smooth series | 24 months or more of revenue whose month-on-month changes vary less than real revenue does | the customer-level detail |
| Duplicate numbers | an invoice number used more than once | the two invoices |
| Triangulation: revenue against Stripe | ledger invoice revenue and the pact's Stripe invoice lines differ by more than 2% of the larger figure in any calendar quarter both cover | a reconciliation of the quarters named |

## Triangulation and level 5
- **The two sides:** the ledger's invoices (not voided) by invoice date, and the pact's Stripe invoice lines (a Stripe billing export imported with **system: Stripe**, or the Stripe connector) by invoice date, newest version of each line, withdrawn imports left out, `void` and `draft` lines left out. Only lines in the ledger's currency are compared; the result says how many were left out.
- **By calendar quarter**, only the quarters both sides cover; the tolerance is 2% of the larger figure in each.
- **Pass:** the disclosure view shows level 5, "Revenue verified against Stripe: matches within x%", where x is the largest quarterly difference. Level 5 is never stored: it holds only while the newest triangulation passed and nothing it compared changed since (no newer successful pull, no newer Stripe lines, no Stripe import withdrawn or restored). Otherwise the view falls back to level 4; run forensics again.
- **Mismatch:** a −1 draft "Revenue in QuickBooks Online doesn't match Stripe" (signal `triangulation-mismatch`) naming the quarters, citing ledger and Stripe records of the mismatched quarters.
- **No Stripe lines:** *not available*, "There are no Stripe figures to compare." The ledger stays level 4.
- **Independence:** an export of Stripe is a different provider under a different credential from the ledger. A spreadsheet exported from the ledger itself is not, and is never imported as Stripe.

## The cooked-books demo (T-200c)
Two synthetic QuickBooks companies (`packages/connectors/src/ledger/quickbooks.fixture.ts`), each with a Stripe twin export (`quickBooksFixtureStripeExport`). Every name is "(synthetic)"; no real business is modelled. The pact's target is "Northwind Analytics, Inc. (synthetic)".

**`northwind-cooked`: each planted defect and the draft it raises (10 drafts)**

| Planted defect | Draft |
|---|---|
| Company file created 14 September 2026, holding transactions from November 2023 | The ledger holds more history than the company file is old |
| FY2023, FY2024 and FY2025 revenue all entered between 20 and 30 September 2026 | FY2023 / FY2024 / FY2025 revenue was entered in bulk after the year ended (three drafts) |
| Legal name "Bluefin Trading LLC (synthetic)" | The connected ledger may not be the target company |
| 29 of every 30 invoices are 1,500 or 2,000 | Invoice amounts don't follow the usual first-digit pattern; An unusual share of invoice amounts are round numbers |
| Monthly revenue of exactly 60,000 + 1,500 × the month | Monthly revenue grows too smoothly |
| Three invoice numbers reused | Invoice numbers are used more than once |
| One ledger invoice in four before 2026 was never billed: Stripe shows 27–43% less in 2023-Q4 to 2025-Q4 | Revenue in QuickBooks Online doesn't match Stripe (9 of 13 quarters) |

Edit activity is *not available* (no audit log in QuickBooks Online's API), as on any QuickBooks pull.

**`northwind-clean`** raises none (the false-positive test): an older company file, invoices entered as they happen, ordinary amounts, its legal name the target's, and a Stripe export within 0.1% of its ledger every quarter (a few small invoices paid by bank transfer), so its revenue is level 5, "Revenue verified against Stripe: matches within 0.1%".

**Running it by hand** on any pact: as the seller's contributor connect `northwind-cooked` (above); as the buyer upload the Stripe twin as a Stripe billing export (`POST /v1/deals/:dealId/uploads?system=stripe`, then import with the suggested mapping; the file is `quickBooksFixtureStripeExport('northwind-cooked')`); then run forensics. The company-age draft depends on the date: it stops firing once the file is 12 months old (September 2027).

**In the demo organization** (T-200n): with the software pack, the demo builds "Cooked books demo (synthetic)" and "Clean books demo (synthetic)" this way, the demo seller (a pact guest) connecting. The Stripe twins and this table are published in `kuramach/pactlab-demo-data` under `verified-sources/northwind/`, generated by `scripts/demo-data/build.sh` from the same fixture.

## When a pull fails
- `UNAUTHORIZED` on the run: the seller's grant is gone (revoked at Intuit, or the refresh token lapsed after about 100 days unused). Ask the seller to revoke on the page and connect again. Nothing pulled before is lost.
- `Job requester has no access to this deal`: the person who asked for the pull is no longer on the pact (their deal membership was revoked), or their organization membership is suspended. A pact guest (ADR 0014) on the pact runs pulls like a member (T-200n). Re-invite them to the pact, or have someone still on it pull.
- `RATE_LIMITED` / `UNAVAILABLE`: Intuit is slow or down; **Pull again** later. Runs are replay-safe.
- Endpoints come from Intuit's discovery document at run time; if Intuit changes them to a host outside `appcenter.intuit.com`, `oauth.platform.intuit.com` or `developer.api.intuit.com`, sign-in fails closed with "Intuit could not be reached". Review the change before widening the allowlist in `packages/connectors/src/ledger/quickbooks.oauth.ts`.

## Revoking
The seller's **Revoke access** revokes the grant at Intuit, destroys the stored credential and stops further pulls. The audit entry (`verified_source.revoked`) records whether Intuit confirmed the revocation; if it did not, the credential is still destroyed, and the seller can also disconnect Pactlab from their Intuit account's connected apps.

## Xero (T-200e, T-200j)
- **Turning live Xero on:** first check Xero's current app-partner terms and any cost (Kumar). Create Pactlab's app in Xero's developer portal (one per environment) as a web app with the redirect URI `https://<app host>/settings/verified-sources/xero/callback` exactly. Set `XERO_CLIENT_ID` and `XERO_CLIENT_SECRET` on the API task (both or neither; `unset` is off; a half-set pair stops startup). The credential store must be configured as for QuickBooks. Check: Sources → Verified sources, as a seller contributor, shows **Connect Xero**.
- **Live:** **Connect Xero**, the seller signs in at Xero and approves read-only access. If the sign-in reaches one organisation it connects at once; if several, Pactlab asks which one to read (`/settings/verified-sources/xero/choose`) and reads only that one. A practice (an accounting firm's tenant) is never offered. "Reaches no organisation" means the seller chose none at Xero.
- **Revoking** a live Xero source revokes the seller's refresh token at Xero. Xero then removes **all** of that Xero user's connections to Pactlab's app, so another pact connected by the same Xero user must connect again. The audit entry records whether Xero confirmed it.
- Synthetic organisations, any environment: `kestrel-clean`, `kestrel-cooked` (`POST /v1/deals/:dealId/verified-sources/xero`).
- Edit activity reads "the audit log was read but no check is defined for it yet" on Xero: the history is read, but Xero's change vocabulary is not verified, so no edit check runs on it.
- Posting lag reads NOT_AVAILABLE on every Xero source: Xero states no record-created time on invoices. That is expected, not a failure.
- Each pull reads invoice history for the 50 most recently changed invoices and records an issue naming how many it read. If Xero rate-limits the history read, the pull still succeeds with fewer; **Pull again** later reads the same invoices.

## NetSuite (T-200f)
- The synthetic accounts connect with `POST /v1/deals/:dealId/verified-sources/netsuite` (`heron-clean`, `heron-cooked`). Live consent (T-200k) is built but **off until the sandbox confirmations in ADR 0078 (slice 3c) are done**. To turn it on in an environment:
  1. Kumar creates Pactlab's integration record in NetSuite (OAuth 2.0, Authorization Code Grant, confidential client, scope **REST Web Services** only) with the redirect URI `https://<app host>/settings/verified-sources/netsuite/callback` exactly, after checking the SuiteCloud partner terms and any cost.
  2. Set `NETSUITE_CLIENT_ID` and `NETSUITE_CLIENT_SECRET` on the API (Secrets Manager values when deployed). `unset` counts as not set; a half-set pair stops the API at startup, by design. A credential store must be configured.
  3. "Connect NetSuite" then shows on the pact's Verified sources page for the seller's party.
- Company age reads NOT_AVAILABLE on every NetSuite source: NetSuite states no account creation date. That is expected, not a failure.
- NetSuite has **no read-only scope**. Pactlab asks for `rest_webservices` only and reads through four constant SuiteQL SELECTs. What Pactlab can read is the role the seller grants, so ask the seller's NetSuite administrator for a dedicated role, never Administrator:
  - Setup: **REST Web Services** and **Log in using OAuth 2.0 Access Tokens** (the levels NetSuite requires for them); **SuiteAnalytics Workbook** if NetSuite asks for it (Oracle's REST prerequisites list it);
  - Lists: **System Notes for Analytics and REST** (without it NetSuite returns only the integration user's own changes, and the pull records "No system notes were returned"); **Subsidiaries**, **Customers**, **Currency**: View;
  - Transactions: **Invoice** and **Customer Payment**: View;
  - nothing at Create, Edit or Full on any record, and never **OAuth 2.0 Authorized Applications Management** (NetSuite then refuses REST access through OAuth 2.0).
  The exact permission names are confirmed in a sandbox in T-200k before live is enabled.
- If the pull says "No system notes were returned for invoices", the role lacks System Notes for Analytics and REST, or the account has "Log System Notes on Updates Only" on. The edit trail is then unknown, not clean.
- A NetSuite refresh token lasts seven days; after that **Pull again** answers "Connect NetSuite again" (`CONSENT_REQUIRED`), the sync run is FAILED, and the seller signs in again from the same page. Whether to move to OAuth 2.0 client credentials instead is still Kumar's decision.
- Revoking calls NetSuite's revoke endpoint with the stored refresh token and destroys the credential; the audit event says whether NetSuite confirmed it. If it says "not confirmed", ask the seller's NetSuite administrator to revoke Pactlab's authorization in NetSuite (the exact menu is to be confirmed in the sandbox).
- A query refused with HTTP 400 after a NetSuite release usually means a column was renamed; check `NETSUITE_QUERIES` in `packages/connectors/src/ledger/netsuite.ts` against the Records Catalog.

## CRMs: HubSpot and Salesforce (T-200g, T-200l)
- The synthetic accounts connect with HubSpot `wren-clean`, `wren-cooked` (`POST /v1/deals/:dealId/verified-sources/hubspot`, body `{ "portal": … }`) and Salesforce `finch-clean`, `finch-cooked` (`…/salesforce`, body `{ "org": … }`). They pair with the QuickBooks company `northwind-clean`.
- Live consent (T-200l) is built but **off until the Salesforce sandbox confirmations in ADR 0078 (slice 4b) are done and Kumar has checked each provider's partner terms and any cost**. To turn one on in an environment:
  1. Kumar registers Pactlab's app: a HubSpot public app with scopes `oauth`, `crm.objects.deals.read`, `crm.objects.companies.read` and the redirect URL `https://<app host>/settings/verified-sources/hubspot/callback`; or a Salesforce connected (external client) app with scopes `api` and `refresh_token`, PKCE required, and the callback URL `https://<app host>/settings/verified-sources/salesforce/callback`. Exactly those URLs.
  2. Set `HUBSPOT_CLIENT_ID` / `HUBSPOT_CLIENT_SECRET`, or `SALESFORCE_CLIENT_ID` / `SALESFORCE_CLIENT_SECRET` (and `SALESFORCE_LOGIN=sandbox` to sign in at test.salesforce.com) on the API. `unset` counts as not set; a half-set pair stops the API at startup, by design. A credential store must be configured.
  3. "Connect HubSpot" / "Connect Salesforce" then show on the pact's Verified sources page for the seller's party.
- A Salesforce connection keeps its org's own host (`instance_url`) and login environment; a grant made against the other environment answers "Connect Salesforce again". A refused refresh on either CRM fails the sync run and answers `CONSENT_REQUIRED` ("Connect HubSpot again"); the seller signs in again from the same page.
- Revoking calls the provider's revoke endpoint with the stored refresh token (HubSpot: `POST https://api.hubapi.com/oauth/2026-03/token/revoke`; Salesforce: `/services/oauth2/revoke` on its login host) and destroys the credential; the audit event says whether the provider confirmed it. HubSpot's issued access tokens last up to 30 minutes after that; Salesforce's behaviour is to confirm in the sandbox. If it says "not confirmed", ask the seller's admin to remove Pactlab's app in HubSpot (Connected apps) or Salesforce (Connected Apps OAuth Usage).
- **Run checks** on a CRM compares new customers' closed-won by quarter with their first invoices in every verified ledger on the pact (the invoice may fall in the won quarter or the next). With no ledger connected the result is NOT_AVAILABLE; connect the ledger and run checks again.
- A mismatch is a draft for a person to decide, citing the deals and invoices. Common honest causes to rule out before reading it as inflated bookings: customers billed monthly (the first invoice is a fraction of the deal), account names in the CRM that differ from the customer names in the ledger beyond case, punctuation and legal suffixes, and deals won in a different currency (those read NOT_AVAILABLE, never compared).
- The two most recent quarters are not compared until the quarter after each has ended, so a fresh win is never a mismatch for want of an invoice.
- Salesforce has **no read-only scope**: ask the seller for a dedicated integration user whose profile can read Opportunity and Account only. HubSpot asks for `crm.objects.deals.read`, `crm.objects.companies.read` and `oauth`, which are read-only.
- If a live Salesforce pull fails with HTTP 400 after a release, a field in `SALESFORCE_OPPORTUNITY_QUERY` (`packages/connectors/src/crm/salesforce.ts`) was renamed or is not visible to the integration user's profile; check it with `sobjects/Opportunity/describe`.
- HubSpot's deal history is kept as each earlier amount, close date and stage, with when and how it was set (`CRM_UI`, `IMPORT`, `API`, …), never who. **Run checks** reads it with the deal-edit check (`deal-edits-1`, T-200l): won deals whose close date was moved earlier more than 30 days after the new date (flagged at 3 deals), whose amount was raised by more than 5% over 7 days after the win (3 deals), and won deals created more than 60 days after their close, 5 or more inside 14 days. Each is a question for the seller (direction 0), never a price drag. Honest causes: a migration from another CRM (bulk entry; ask for its record), amended orders (raised amounts), and corrected close dates. On Salesforce only the bulk-entry part runs; the history parts say NOT_AVAILABLE until `OpportunityFieldHistory` is confirmed.

## Independent confirmations and the clean team (T-200h)
- **Sending needs email.** Without the environment's email sender, a consented request cannot be sent (503 `EMAIL_NOT_CONFIGURED`, and the card says so). The form lives on the web origin at `/confirm/<token>`.
- **A counterparty says the link does not work.** Links work once and for 14 days. Check the request's trail on the card: `ANSWERED` means it was used; `EXPIRED` or `WITHDRAWN` means it is closed. Propose a new request (the seller consents again); never resend an old one, because the token is not stored.
- **An answer is shown but not marked as evidence.** The evidence is written when the answer arrives, under the requester's own access; if the requester has left the pact it is written on the next buyer-side read of the page. Open the page as anyone on the buyer side.
- **The address** is the buyer's to source (a bank's published confirmation address, a call to the customer's finance team) and is recorded with where it was found. The seller never sees it; never ask the seller for it.
- **Clean team.** A member reads clean-team releases only once both the seller and the buyer's deal lead approved them, and only at the LOI stage. If a member says they see nothing: check the card shows them Active, the release is not withdrawn, and the pact is at LOI. Ending a membership closes access on the next read. Every read of clean-team names is in the audit log as `clean_team.read`.
- Both run on buyer-led pacts only for now; a sale answers `SELLER_LED_NOT_YET`.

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
- the verified ledger's revenue (QuickBooks, Xero or NetSuite invoices) against every bank deposit except transfers between the company's own accounts;
- Stripe's billed revenue against the deposits the bank names as Stripe's, allowing up to 3.5% below for Stripe's fees.
Agreement within 2% in every quarter shows the ledger and the bank feed as **level 5** ("Triangulated: …") while it is the latest result; a mismatch drafts a −1 finding citing both sides for a person to decide. Revenue booked on invoices and cash arriving in the bank can differ honestly by timing at quarter edges; the finding says to ask the seller to reconcile.

## When a bank pull fails
- `UNAUTHORIZED`: the seller must sign in at their bank again (Plaid `ITEM_LOGIN_REQUIRED`). Ask them to revoke and connect again.
- "Plaid is still gathering the transactions": the first pull right after Link can come before Plaid has the history; **Pull again** in a few minutes.
