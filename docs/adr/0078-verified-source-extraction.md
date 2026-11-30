# ADR 0078: Verified source extraction: seller consent in Rinse, server-to-server pulls, a trust ladder, forensics and staged disclosure (T-200)

**Status:** accepted (2026-11-29). Kumar: *"T-200 approved"* and *"Approve all"*: every decision below as proposed. The bank feed (decision 7) still needs his cost approval recorded in the task file before it is enabled. Plan first, as CLAUDE.md asks for schema, auth and infrastructure changes. Kumar directed the design on 2026-11-29 ("Build as you described.") and the decisions at the end need his answers before slice 1 starts.

## Context
- Today, evidence reaches a pact as a file: typed by hand, uploaded as an export, or rinsed and fingerprinted by Rinse (ADR 0058). Each of these passes through the seller's machine, so a seller who wants to can edit the numbers before they arrive. A buyer can't tell a real ledger from a well-made fake.
- Kumar's three asks (2026-11-29):
  1. connectors live inside Rinse, so data the seller extracts from a system of record ranks high in the list of truth;
  2. forensics that tell whether the system itself is genuine or was built to fool the buyer;
  3. the seller's account details protected, masked until the deal is well along.
- What exists to build on:
  - **Evidence spine:** `connections`, `sync_runs`, `evidence_items` (visibility `BUYER_ONLY` | `SHARED`), `evidence_edges`, citations, voids (ADR 0039).
  - **Rinse:** preparer accounts and bindings (ADR 0059: a binding gives no read access), `rinse_sets` and `document_provenance` (T-178d), `HAND_SOURCED` claims.
  - **Credentials:** the `SecretStore` port, deployed as Secrets Manager under `pactlab/<env>/credentials/` (ADR 0038). OAuth with signed state (ADR 0038 addendum: the deal team and sellers connect from the pact).
  - **Stripe** connector (payouts, billing), live and fixture.
  - **Stages:** the bid NDA (`bids.nda_accepted_at`, ADR 0015) and the countersigned letter of intent with its exclusivity clock (ADR 0030).
  - **Findings:** `VALUATION_DIRECTION_MAP`, drafts only, a person decides; the claims register; the buyer's confirmation pass (ADR 0072) that prefers documentary evidence.

## Decision (proposed)

### 1. The trust ladder

| Level | Name | Source | How Pactlab knows |
|---|---|---|---|
| 1 | Typed | A `HAND_SOURCED` claim, or a figure typed in a form | It is a claim, never evidence (ADR 0058) |
| 2 | Uploaded | A spreadsheet or export uploaded to the pact (`source_uploads`) | The evidence item's connection is `billing_upload` or `pack_upload` |
| 3 | Rinsed | A document carried in by a Rinse manifest, matched by SHA-256 | A `document_provenance` row exists for it |
| 4 | Pulled | A direct server-to-server pull from the system of record | The evidence item names a `provider_pulls` row (§5) whose connection is a verified-source connection |
| 5 | Triangulated | Two or more independent systems agree within a stated tolerance | A passing `source_triangulations` row (§3d) covers the figure |

- **Computed, never typed.** `trustLevelOf(source)` in `@pactlab/domain` (`evidence/trust.ts`) derives levels 1–4 from where the record came from. Level 4 is written onto the evidence row at ingest (`evidence_items.trust_level`, smallint 1–4, CHECK; null on rows written before this change, read as level 2 for uploads and 3 for rinsed documents by the same function). Level 5 is never stored on the row: it is derived from current triangulation results, so a later mismatch takes it away.
- **A figure takes its weakest source.** A figure computed from several records (a trailing revenue, a metric, a bridge line) carries the lowest level among the records it rests on. A figure with no source has no level.
- **The highest wins when sources compete.** Where the same figure is available from more than one independent source set (an uploaded P&L and a pulled ledger), the claims register, the confirmation pass (ADR 0072), QoE and the valuation basis read the set with the highest level, and show the others beside it. When they disagree beyond tolerance that is a triangulation mismatch (§3d), never a silent pick.
- **Shown everywhere a figure is.** One shared `TrustBadge` (in `@pactlab/ui`, a new pattern needing Kumar's approval per `docs/ui-patterns.md`) on metrics, findings, the claims register, the confirmation tab, QoE and the bridge. Level 5 states its basis: "Revenue verified against the bank: matches within 0.4%".
- **Not a score.** The level says where a figure came from. It never changes a finding's direction or a price by itself.

### 2. Consent in Rinse; the pull is server-to-server
- **Where the seller clicks.** "Connect QuickBooks" (and later the bank, Xero, NetSuite, Salesforce, HubSpot) appears in Rinse, under the preparer's binding (ADR 0059), and on the pact's Sources page for a seller contributor. Both call the same API.
- **The flow.**
  1. `POST /v1/rinse/verified-sources/:provider/start` (preparer session and live binding), or `POST /v1/deals/:dealId/verified-sources/:provider/start` (seller contributor). Returns the provider's authorization URL with a signed state (HMAC, 10 minutes, bound to the person, the pact and the binding; the ADR 0038 v2 state format with a new kind `VERIFIED_SOURCE`).
  2. Rinse opens it in the system browser (`tauri-plugin-shell`, already a dependency). The seller approves access on the provider's own screen.
  3. The provider redirects to Pactlab's registered web callback (`/settings/verified-sources/<provider>/callback`; providers accept only registered redirect URIs). The web passes code and state to the API server-side.
  4. The API exchanges the code. The refresh token goes to the `SecretStore` under `secretref:<org>/<deal>/verified-source/<connection>`. It is never returned, logged, audited or sent to the desktop. The desktop only learns that the connection exists.
- **A verified-source connection** is a `connections` row with a new `origin = 'VERIFIED_SOURCE'` (column, default `STANDARD`), the provider account or company id the provider returned (`external_account_ref`, e.g. QBO `realmId`), the granted scopes, `connected_by` (the seller's user), `connected_via` (`RINSE` | `PACT`) and the binding id. A database CHECK keeps verified-source connections LIVE-or-FIXTURE with a credential reference, like other live connections.
- **Who can connect.** Only the seller's party: a bound preparer, or a seller contributor (`app_is_seller_party`, ADR 0075). The buyer side can never create one, because level 4 means "the seller's own system, granted by the seller".
- **Least privilege.** Read-only scopes where the provider has them; where it does not (§8), the adapter calls read endpoints only, enforced by an allowlist of methods and paths in the adapter (the ADR 0049 discipline), and the ADR names the gap.
- **The pull.** The worker runs the pull as an idempotent sync run (existing engine) from Pactlab's servers, with SSRF discipline: HTTPS to the provider's documented hosts only, no redirects followed, payloads never logged. The data never touches the seller's machine.
- **Provenance per response** (`provider_pulls`, §5): provider, account or company id, endpoint and query (normalized, without tokens), the pull time (UTC), the provider's request id where its response carries one, HTTP status, byte size, and the SHA-256 of the exact response body. Each evidence item records the pull it came from (`evidence_items.provider_pull_id`). This extends T-178d's provenance from documents to records.
- **Raw responses are retained, encrypted, and never shown or sent to a model.** The response body is stored once in the object store under `<org>/<deal>/verified-source/<connection>/<pull>.json` with the environment's KMS key, so a later reviewer can re-check the hash and forensics can be re-run. It is read only by the verification role (§6). Retention follows the pact's evidence retention.
- **Revoking.** The seller revokes from Rinse or the pact (`POST …/verified-sources/:connectionId/revoke`):
  - the API calls the provider's revocation endpoint where one exists (§8), destroys the stored credential, and sets the connection `REVOKED` with `revoked_at` and `revoked_by`;
  - no further pull can start (the sync engine refuses a revoked connection, already true for `DISABLED`);
  - data already pulled stays as evidence. Every view of it reads "Connection revoked on <date>; data pulled before then", from the connection row, so nothing is rewritten;
  - level 4 stays on data already pulled (it was pulled genuinely); triangulation that needs fresh data says it is stale.
- **Audit.** `verified_source.connect_started`, `.connected`, `.pulled`, `.pull_failed`, `.revoked`, on the pact's chain; never a token, payload or account number.

### 3. Forensics: is the system itself genuine?
Every check is deterministic code in `@pactlab/calculations` (`forensics/`, version `forensics-1`), decimal only, run over the full pulled data by the verification role (§6). Each result is a DRAFT finding (domain FINANCIAL, origin HEURISTIC) citing the evidence behind it, with its direction in `VALUATION_DIRECTION_MAP` (new evidence types `ledger.company`, `ledger.transaction`, `bank.transaction`, `forensics.result`). A person decides. No raw payload reaches a model (rule 5 extended to provider data). Each check states its conventions and thresholds with its result; the thresholds below are named constants and change only with a version bump.

**a. Account history**

| Check | Reads | Flags (draft, −1 unless noted) | Constant |
|---|---|---|---|
| Company age against claimed history | the provider's company or file creation date, where it exposes one (§8) | the earliest transaction date in the file is earlier than the company was created by more than `HISTORY_BEFORE_CREATION_DAYS`; or the company was created less than `MIN_COMPANY_AGE_MONTHS` before the pull while it holds `≥ 24` months of transactions | 30 days; 12 months |
| Posting lag (bulk entry) | each transaction's own record-created time against its transaction date (§8) | more than `BULK_SHARE` of a fiscal year's revenue was created within any `BULK_WINDOW_DAYS` window that falls more than `LATE_ENTRY_DAYS` after that year ended | 50%; 14 days; 60 days |
| Edit and backdate activity | the provider's audit or change log, **only where its API offers one** (§8) | edits to closed periods, backdated entries, deletions of posted revenue, beyond `EDIT_SHARE` of a period's revenue | 5% |

Where a provider does not expose a field, the check returns NOT_AVAILABLE with the reason; it never infers. Where data was imported into a new file (a legitimate migration from another system), the posting-lag check can fire honestly, so the finding asks the seller for the migration record and says so.

**b. Identity**
- The provider account's legal name and tax id, where exposed (§8), against the pact's target name and parties, and the entity names in filed documents. Names are compared after normalization (case, punctuation, legal suffixes such as Inc, LLC, Ltd, GmbH, SAS, KK); a mismatch is −1. A tax id is compared only when both sides carry one; Pactlab stores it as an HMAC plus its last 4 characters, never in full.

**c. Number patterns**

| Check | Method | Flags | Constants |
|---|---|---|---|
| First-digit distribution (Benford) | Nigrini's mean absolute deviation (MAD) of first-digit proportions from Benford's, over amounts ≥ `BENFORD_MIN_AMOUNT` | MAD > `BENFORD_NONCONFORMITY_MAD`; not run below `BENFORD_MIN_COUNT` amounts | 10 units; 0.015; 1,000 |
| Excess round amounts | share of amounts ≥ 1,000 that are whole multiples of 100 | share > `ROUND_SHARE_MAX` | 20% |
| Implausibly smooth series | coefficient of variation of month-on-month revenue changes over ≥ 24 months | CV < `SMOOTH_CV_MIN` | 0.05 |
| Duplicate or recycled invoice numbers | document numbers per type | one number on two invoices with different customers, amounts or dates; a number reused after a void | any |

Benford is a screen, not proof: the finding says so, names the digits that deviate, and is direction 0 (a question for the seller) unless another check on the same period fires. Thresholds follow Nigrini's published conformity ranges for first digits (close ≤ 0.006, acceptable ≤ 0.012, marginal ≤ 0.015, nonconformity above).

**d. Triangulation, the strongest signal** (`source_triangulations`, §5)

| Pair | Compared | Window | Slice |
|---|---|---|---|
| Ledger revenue ↔ Stripe payouts (existing connector) ↔ bank deposits | revenue by calendar quarter against payouts gross of fees and against deposits from the processor | quarterly, with payouts matched ±7 days at period edges | 1 (ledger ↔ Stripe), 2 (bank) |
| Ledger cash ↔ bank feed | the ledger's bank-account balance at each month end against the feed's | monthly | 2 |
| CRM closed-won ↔ invoices | won amount by quarter against first invoices to the same customer | quarterly, +1 quarter lag | 4 |
| Payroll headcount ↔ claimed headcount | aggregate headcount by month only (rule 7) | monthly | not scheduled (no payroll connector yet; follow-up) |

- **Tolerance:** `TRIANGULATION_TOLERANCE` = 2% of the larger figure per period, stated with each result; a deal lead may tighten it for a pact (never loosen it below the constant), recorded and audited.
- **Agreement** across two or more independent systems in every period compared raises the figures it covers to level 5. **A mismatch** beyond tolerance in any period is a −1 draft citing both sides.
- **Independent** means different providers under different credentials. Two QuickBooks companies, or a ledger and a spreadsheet exported from it, are not independent.

**e. Independent confirmation (slice 5).** With the seller's consent, a confirmation request goes straight from the bank or a key customer to the buyer, bypassing the seller.
- **Workflow** (`third_party_confirmations`, named apart from ADR 0072's buyer confirmation pass): the buyer proposes the counterparty and what is to be confirmed (a balance at a date, or revenue in a period, as a template); the seller consents per request (recorded); the buyer sources the counterparty's contact independently (the address is the buyer's, from a source the buyer records, never typed by the seller); Pactlab emails the counterparty a single-use signed link (SES, 14 days); the counterparty answers on a Pactlab form (agree, disagree with a figure, or decline) with an optional signed PDF; the answer lands as a level-4 evidence item for the buyer.
- **Its own audit trail:** requested, consented, sent, opened, answered, expired.
- **Templates** per kind (bank balance, customer revenue), in the pact's working language (ADR 0067).
- **Channel:** Pactlab's own email and form at launch (no new vendor). A dedicated confirmation network (e.g. Confirmation.com, which banks already answer) is paid and needs Kumar's approval (decision 6).

### 4. Staged disclosure: verification sees everything; the buyer's view grows with the stage
- **Verification and forensics run on the full data from the moment it is pulled.** The buyer side never reads pulled records directly.
- **Stages** (`disclosure_stage`: `TEASER` → `NDA` → `LOI`), per counterparty: per bid on a seller-led pact, per pact on a buyer-led one. Derived from existing records, never typed:
  - `NDA` once the bid's NDA is accepted (ADR 0015), or, on a buyer-led pact, once the seller records an NDA (a new `pact_ndas` row: date, the signed PDF, who recorded it);
  - `LOI` once a letter of intent is countersigned and its exclusivity is running (ADR 0030); it falls back to `NDA` when exclusivity lapses.
- **What the buyer sees at each stage** (the seller controls every release beyond the stage default):

  | Stage | The buyer sees |
  |---|---|
  | TEASER | aggregates only: revenue, gross and operating margin by fiscal year; concentration as percentages (largest customer, top 5, top 10); the trust badges and triangulation results |
  | NDA | pseudonymised detail: "Customer A: 12% of revenue", by month; vendors, accounts and employees likewise; account numbers masked to the last 4 |
  | LOI | names and line-level detail **released by the seller**, item by item or all at once (`disclosure_releases`); nothing is released by the stage alone |

- **Pseudonyms** are stable per pact and counterparty: an HMAC of the record's id keyed per pact, mapped to letters by size order at first disclosure (Customer A is the largest at the time). The same customer reads the same letter on every screen and in every finding.
- **Always masked:** bank account and routing numbers are never stored in full. The bank adapter stores the provider's mask (Plaid's `accounts->mask`, last 2–4 characters, verified §8) and an HMAC; Plaid Auth (which returns full ACH numbers) is not requested at all. If a later workflow ever needs a full number, it gets its own ADR. People data follows rule 7: payroll is read as aggregates, never names or pay. Customers that are natural persons (sole traders) stay pseudonymised at every stage unless released one by one.
- **Every unmasked read is audited** (`disclosure.unmasked_read`: actor, pact, counterparty, what was read, the release that allowed it), allowed and denied.
- **How findings keep their citations.** Findings drafted from forensics and triangulation must cite evidence the buyer can open. So every disclosed view is itself an evidence item: the disclosure service writes `disclosure.aggregate` and `disclosure.pseudonymised` items at the counterparty's stage, each with `evidence_edges` to the restricted records it summarises. Findings cite those. A finding's description is written at its stage's granularity ("Customer A"), and its citation opens the aggregate with its trust badge and lineage count. When the stage advances, nothing is rewritten: new disclosure items are written and the finding's links gain them. This keeps rule 4 (citations are mandatory) without opening the raw records.
- **Clean team** (slice 5), for strategic or competitor buyers:
  - the seller and the buyer's deal lead each name members (`clean_team_members`: user, pact, counterparty, named by, named at); a member is active only once **both** sides have approved them;
  - the seller marks what is competitively sensitive (by record type: customer names, prices, contract terms; or individual records) in `disclosure_releases` with `audience = CLEAN_TEAM`;
  - released clean-team detail is readable only by active members (`app_is_clean_team_member(deal)`), and every read is audited;
  - the rest of the buyer's team sees the stage's ordinary view.
- **Enforced server-side.** RLS and SECURITY DEFINER functions decide every read (§6); the UI shows what the API returns. Allow and deny tests at every stage, for the buyer, another bidder, the clean team, a non-member and another tenant.

### 5. Data model (expand-only migrations; one per slice)
New tables carry `organization_id` and `deal_id`, UUIDv7 ids, UTC timestamps, and composite foreign keys so cross-tenant references are impossible.

| Table / column | Holds | Writes |
|---|---|---|
| `connections.origin`, `external_account_ref`, `connected_via`, `rinse_binding_id`, `revoked_at`, `revoked_by` | verified-source identity and revocation | API |
| `provider_pulls` | one row per provider response: connection, sync run, endpoint, normalized query, pulled at, provider request id, HTTP status, bytes, `response_sha256`, object key | worker, append-only |
| `evidence_items.trust_level`, `provider_pull_id`; visibility value `SELLER_RESTRICTED` | level 1–4; the pull; restricted rows the buyer side can't read | ingest only |
| `forensic_results` | check, engine version, period, figures, thresholds, outcome (PASS, FLAG, NOT_AVAILABLE), evidence ids, finding id | verification role, append-only |
| `source_triangulations` | the pair, period, the figures and their sources, tolerance, delta, outcome, the evidence ids on both sides | verification role, append-only |
| `disclosure_releases` | seller's release: counterparty, audience (`BUYER` / `CLEAN_TEAM`), scope (`ALL` / record type / record ids), released by, at, withdrawn at | seller party, append-only |
| `pact_ndas` | buyer-led NDA record | seller party, append-only |
| `pseudonym_maps` | per pact and counterparty: HMAC of a record's id → its letter | disclosure service |
| `clean_team_members` | member, named by each side, approvals, ended at | both sides, append-only |
| `third_party_confirmations`, `third_party_confirmation_events` | requests, consents, the response | buyer / seller / public form |

- **Lists are paginated** (T-126): pulls, results, triangulations, releases and confirmations are keyset-paged; forensic reads over all transactions are `// whole-set:` calculations, never returned as lists.
- **Rollback** per slice: drop the slice's tables and columns; `SELLER_RESTRICTED` stays an unused enum value.

### 6. RLS, roles and audit
- **`SELLER_RESTRICTED` evidence** is invisible to the buyer side under RLS: the existing evidence policies admit it only for the seller's party (`app_is_seller_party`) and the verification role. Restrictive policies close it to bidders and investors as today.
- **A new no-login role, `pactlab_verify`**, owns SECURITY DEFINER functions that read restricted rows and write `forensic_results`, `source_triangulations` and disclosure items. Functions take the tenant context and check it (the `pactlab_billing` / `pactlab_ops` pattern). The runtime role gets EXECUTE only; it can never select restricted rows itself.
- **Disclosure reads** go through `app_disclosure_view(deal, counterparty, kind, cursor, limit)`, which applies the stage, the releases and the clean team, and audits every unmasked read in the same transaction.
- **The seller's party** reads its own pulled data in full (it is theirs), sees the stage each counterparty is at, and the release log.
- **Tests:** every new policy has an allow test and several deny tests (spec §17), including cross-tenant id substitution through disclosure items, citations and exports.
- **Audit actions:** `verified_source.*`, `forensics.run`, `triangulation.run`, `disclosure.released`, `disclosure.withdrawn`, `disclosure.unmasked_read`, `disclosure.stage_changed`, `clean_team.*`, `third_party_confirmation.*`.

### 7. Costs and paid providers
| Item | Cost | Approval |
|---|---|---|
| QuickBooks Online API | Intuit's developer programme may charge for API usage by tier. **Not verified** (§8): Intuit's pages render only in a browser. Kumar checks the current Intuit App Partner Program terms before slice 1 is enabled live | needs Kumar's check |
| Bank feed (Plaid) | Plaid bills some products per Item (verified: `billed_products` excludes products "billed on a pay-per-call basis rather than a pay-per-Item basis"); the pricing page lists no unit prices (plans: Pay as You Go, Growth, Custom). Sandbox is free | **paid per connection: record Kumar's approval in tasks/…/T-200.md before enabling** |
| Xero, NetSuite, Salesforce, HubSpot | partner or app-store terms per provider; not verified | per slice |
| Confirmation network (optional) | paid | decision 6 |
| AWS | raw responses in S3 (small, KMS), worker minutes; within the existing budget | none |
| Models | none: forensics are deterministic; no provider data goes to a model | none |

### 8. Per connector: what the provider's API exposes (checked 2026-11-29)
Checked against the providers' own documentation or their official published specs. Several documentation sites render only in a browser and could not be read here; those rows say **not verified**, and the dependent check stays `NOT_AVAILABLE` until each slice's first step verifies it in a browser and records the page. Nothing below is assumed.

| Provider | Request id | Company creation date | Record created / updated time | Audit or change log | Entity identity (legal name, tax id) | Read-only scope | Revocation |
|---|---|---|---|---|---|---|---|
| **QuickBooks Online** | **verified (slice 1):** the `intuit_tid` response header (Intuit SDK `HttpRequestClient.getIntuitTid`, `FMSException`) | **verified (slice 1):** `CompanyInfo.CompanyStartDate`, "DateTime when the company file was created", product ALL (`Finance.xsd`) | **verified:** every entity has `MetaData` (`ModificationMetaData`) with `CreateTime` and `LastUpdatedTime`, product ALL, read-only (Intuit's Java SDK, `IntuitBaseTypes.xsd`); `LastChangedInQB` and `CreatedByRef` are desktop only | not verified; none found in `Finance.xsd` or the SDK's services (edit activity stays `NOT_AVAILABLE`) | **verified (slice 1):** `CompanyInfo.CompanyName`, `LegalName` ("if different from the CompanyName") and `EmployerId` ("Employer identifier (EID)"), product ALL | **verified (slice 1): none exists.** The SDK's scopes are `com.intuit.quickbooks.accounting` (full accounting), payment and payroll (`oauthclient.properties`); the adapter calls GET endpoints only, from a closed list | **verified:** `https://developer.api.intuit.com/v2/oauth2/tokens/revoke` (OpenID discovery, production and sandbox) |
| **Plaid** (bank) | **verified:** `request_id` on every response and on error objects | not applicable | **verified:** transactions carry `date` and `authorized_date`; history up to 730 days (`days_requested`, default 90) | not applicable | **verified:** `/identity/get` returns owner `names` (guaranteed), phones, emails, addresses; business accounts may show the business name; **no tax id field** | Products are chosen per Link; Pactlab requests Transactions and Identity, never Auth | **verified:** `/item/remove` invalidates the access token and ends per-Item billing; a removed Item may still show in some institutions' OAuth permission managers |
| **Xero** | **verified (T-200e):** the `Xero-Correlation-Id` response header (Xero's account-data OpenAPI spec `xero-accountdata.yaml`: "The correlation ID of the request"; xero-python's recorded cassettes) | **verified (T-200e):** `Organisation.CreatedDateUTC`, "Timestamp when the organisation was created in Xero", msdate, read-only | **verified (T-200e): no record-created time on invoices or payments.** `Invoice` and `Payment` have `UpdatedDateUTC` ("UTC timestamp of last update") and no `CreatedDateUTC`; posting lag is `NOT_AVAILABLE` on Xero | **verified (T-200e):** `GET /Invoices/{InvoiceID}/History` (`getInvoiceHistory`, scope `accounting.transactions.read`) and History on bank transactions, transfers, batch payments, credit notes, payments, contacts and more; `HistoryRecord` is `Changes`, `Details`, `User`, `DateUTC` (msdate). The vocabulary of `Changes` is not listed (examples only: "Approved", "Attached a file", "Credit Applied"), so no edit check reads it yet (T-200j) | **verified (T-200e):** `Organisation.Name` ("Display name of organisation shown in Xero"), `LegalName` ("Organisation name shown on Reports"), `TaxNumber` ("Shown if set. Displays in the Xero UI as Tax File Number (AU), GST Number (NZ), VAT Number (UK) and Tax ID Number (US & Global)."), `EmployerIdentificationNumber` ("Shown if set. US Only."), `RegistrationNumber` (NZ, AU, UK) | **verified:** `accounting.transactions.read` ("Grant read-only access to invoices"; on `GET /Invoices`, `/Payments` and `/History`) and `accounting.settings.read` (on `GET /Organisation`); `offline_access` returns the refresh token (Xero's SDK READMEs) | **verified (T-200e):** `revocation_endpoint` `https://identity.xero.com/connect/revocation` (OpenID discovery `identity.xero.com/.well-known/openid-configuration`); xero-node's `revokeToken` revokes the refresh token there and "removes all their connections to your app"; `DELETE https://api.xero.com/connections/{id}` removes one organisation (xero-node `disconnect`) |
| **NetSuite** | **verified absent (T-200f):** REST web services document no request-id response header; only a 500 body carries an "Error ID" (section_156570709583), so `requestId` is null | **not found (T-200f):** no table or field Oracle documents states when the account was created; company age is `NOT_AVAILABLE` on NetSuite | **partly verified (T-200f):** `transaction.id`, `type`, `tranid`, `trandate`, `postingperiod`, `status`, `entity` (Oracle's N/query examples); `createddate`, `lastmodifieddate`, `foreigntotal`, `currency`, `voided` only in CData's published SuiteQL schema, to confirm in the Records Catalog (T-200k) | **verified (T-200f):** System Notes "can't be edited by any user, script or app", record `systemnote`, readable through SuiteQL only with Administrator, Core Administrator Permissions or **System Notes for Analytics and REST** (otherwise only the caller's own changes); NetSuite2.com `type` is numeric: -1 Deleted, 1 Created, 2 Set, 3 Unset, 4 Changed (Oracle's `NS_TO_NS2_OperationFieldValues.xlsx`); "Log System Notes on Updates Only" can suppress creation notes. Column ids `recordid`, `recordtypeid`, `field`, `date` only in CData's schema (T-200k) | **partly verified (T-200f):** `subsidiary.name`, `legalname`, `federalidnumber`, `country`, `parent`, `iselimination` only in CData's schema (T-200k) | **verified:** OAuth 2.0 scopes are `restlets`, `rest_webservices`, `suite_analytics`, `mcp`; **no read-only scope**; access is the role the user grants. Pactlab asks for `rest_webservices` only and a role of View permissions (runbook) | **verified (T-200f):** `POST https://<accountID>.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/revoke`, Basic client auth, `token=<refresh token>`, revokes "the valid refresh token and its associated access tokens" (section_161071224088) |
| **Salesforce** | not verified (developer.salesforce.com refused automated reads) | not verified | not verified | not verified | not verified | not verified | not verified |
| **HubSpot** | example error bodies carry `correlationId` and `requestId`; no request-id header documented | **verified absent:** `GET /account-info/v3/details` has `portalId`, `accountType`, `timeZone`, `companyCurrency`, `dataHostingLocation`, no created date | — | **verified:** `propertiesWithHistory` on deal reads returns current and historical property values | not stated | **verified:** `crm.objects.deals.read` | not verified |

- Sources: Intuit's QuickBooks-V3-Java-SDK `ipp-v3-java-data/src/main/xsd/IntuitBaseTypes.xsd`; `developer.api.intuit.com/.well-known/openid_configuration`; plaid.com/docs/api/items, /products/transactions, /products/identity, /products/auth, plaid.com/pricing; github.com/XeroAPI/Xero-OpenAPI `xero_accounting.yaml` (v20.1.0) and `xero-accountdata.yaml`; Xero's own SDKs (github.com/XeroAPI/xero-node `XeroClient.ts`, README and generated `organisation.ts`, `invoice.ts`, `payment.ts`, `historyRecord.ts`; xero-python's recorded cassettes `test_get_connections.yaml`); `identity.xero.com/.well-known/openid-configuration`; docs.oracle.com NetSuite help sections 158081944642, 157909186990, 158081952044, 158082518856, 161071224088, 156414087576, 158039627694, 156257790831, 1500043125, chapter_158644279544, subsect_96115732745, section_N555355, 157771510070, article_5085602973, 156570709583, and Oracle's `NS_TO_NS2_OperationFieldValues.xlsx`; CData's published SuiteQL schema (cdn.cdata.com/help/DNM/py, tables `transaction`, `subsidiary`, `currency`, `systemnote`) for column ids Oracle documents only in its logged-in Records Catalog; developers.hubspot.com docs/api/crm/deals, docs/apps/legacy-apps/authentication/scopes, docs/api/settings/account-information-api, usage-guidelines.
- **Consequence for slice 1:** the posting-lag check and the provenance timestamps are buildable on QBO today. Company creation date, legal name, tax id, the read-only scope and any audit log are verified in a browser as slice 1's first step; until a field is verified the check that needs it is `NOT_AVAILABLE`, and the cooked-books demo's planted "company created recently" defect is not promised for QBO until then (decision 2).
- **Verified in slice 1 (2026-11-29), from Intuit's own Java SDK** (github.com/intuit/QuickBooks-V3-Java-SDK, `develop`): base URLs `https://quickbooks.api.intuit.com/v3/company` and `https://sandbox-quickbooks.api.intuit.com/v3/company` (`intuit-default-config.xml`, test `intuit-config.xml`), requests `<base>/<realmId>/<entity>` (`PrepareRequestInterceptor`), query paging by `STARTPOSITION` / `MAXRESULTS` (`QueryMessage`), the request id header, `CompanyInfo` fields, the scope list, and `DocNumber`, `TxnDate`, `TotalAmt`, `CustomerRef`, `CurrencyRef` on transactions (`Finance.xsd`). So the company-age and identity checks are promised for QBO. Still not verified: an audit log through the accounting API, and how a voided invoice is marked (every record is read as not voided). An SDK is Intuit's own published code, not its developer pages; Kumar may confirm the same fields on developer.intuit.com when registering the app.

### 9. Fixtures, demo data and tests
- **Fixtures first:** each provider gets a fixture adapter behind the same interface (`packages/connectors/src/ledger/`, `bank/`), replaying synthetic responses (sanitized cassettes shaped from the verified schemas). CI never calls a provider.
- **"Cooked books" demo** in pactlab-demo-data: a QBO-shaped company created recently that claims three years; revenue bulk-posted within a fortnight months after year end; ledger revenue that doesn't match bank deposits; round amounts and a smooth series. Each planted defect surfaces as one cited draft. A clean twin company surfaces none (the false-positive test).
- **Tests:** domain (trust levels, weakest-link and highest-wins), calculations golden tests per check (base, edge, invalid; Benford against generated conforming and nonconforming sets), connector contract tests, DB RLS allow/deny per stage, API acceptance (consent, pull, provenance, revoke, staged disclosure, forensics), and one `@regression` e2e journey (seller connects the fixture in Rinse's web path, the buyer sees the stage's view).

### 10. Delivery: slices after approval
1. **The ledger** (T-200 build run): trust ladder, provenance (`provider_pulls`), restricted evidence and the verification role, staged disclosure and masking (no clean team yet), the QuickBooks Online connector (live and fixture), account-history, identity and number-pattern forensics, ledger ↔ Stripe triangulation, revoke. Likely split into T-200 (schema, trust, provenance, fixture connector, revoke), T-200b (disclosure stages and views), T-200c (forensics and the demo).
2. **Bank feed** (T-200d): Plaid Transactions and Identity, after Kumar's approval is recorded; ledger ↔ bank and Stripe ↔ bank; level 5.
3. **Xero** (T-200e), then **NetSuite** (T-200f), on the same seams.
4. **CRM** (T-200g): Salesforce and HubSpot, closed-won ↔ invoices.
5. **Independent confirmations and the clean team** (T-200h).

Each slice is its own PR, green before the next.

## Rules kept
- Claude assists, humans decide: every forensic result is a draft; nothing is accepted, priced or released automatically.
- Deterministic calculations, decimal money, no model on provider data.
- Citations mandatory, through disclosure items with lineage to restricted records.
- Credentials as revocable references, never logged; least-privilege read access.
- People data as aggregates; account numbers never stored in full.
- Tenant isolation by RLS with allow and deny tests at every stage.

## Decisions for Kumar (all accepted as proposed, 2026-11-29)
1. **Trust ladder:** levels as in §1, a figure takes its weakest source, competing sources prefer the highest; level 5 derived, never stored (proposed).
2. **QBO fields not yet verified** (company creation date, legal name, tax id, read-only scope, audit log): verify in a browser as slice 1's first step, and promise the cooked-books "created recently" finding only once the field is confirmed (proposed). Or have Kumar paste the relevant Intuit pages now.
3. **Raw provider responses:** retain them encrypted for re-hashing and re-running forensics, never shown or sent to a model (proposed); or keep only the hash and normalized records.
4. **Who may connect:** the seller's party only (bound preparer or seller contributor), so level 4 always means "granted by the seller" (proposed).
5. **Stages:** derived from the bid NDA or a new seller-recorded `pact_ndas` row, and a countersigned LOI with running exclusivity; LOI detail released only by the seller (proposed).
6. **Independent confirmations:** Pactlab's own email and form at launch (proposed), or a paid confirmation network.
7. **Bank feed provider:** Plaid (Transactions and Identity, never Auth), paid per connection; approval recorded in the task file before it is enabled.
8. **Thresholds** in §3 as the starting constants (proposed).
9. **Clean team:** a member is active only when both the seller and the buyer's deal lead approve them (proposed).

## Consequences
- The buyer gets a reason to trust a figure, stated on the figure; the seller gets their details protected until they choose to release them.
- The buyer side no longer reads everything the seller supplies: pulled data is a new, seller-restricted class reached only through disclosure. Uploads and rinsed documents keep their current visibility.
- New infrastructure: one role (`pactlab_verify`), an object-store prefix, provider client secrets in Secrets Manager (created `unset`, set by a `scripts/verified-source-key.sh` helper), the worker running pulls. No new AWS service.
- A seller who migrated their books recently will trigger account-history drafts honestly; the drafts say how to clear them.

## As built (slice 1, T-200, 2026-11-29)
- **Domain:** `evidence/trust.ts` (levels, weakest-link, highest-wins, badge words) and `disclosure/` (stages from the NDA and a countersigned LOI with running exclusivity, releases counting only at LOI, stable pseudonyms, account masking).
- **Calculations:** `forensics/` (`forensics-1`): company age, posting lag, edit activity (`NOT_AVAILABLE`), identity, Benford (Nigrini MAD), round amounts, smooth series, duplicate numbers, and `triangulate` for two independent systems. Thresholds as §3, named in `FORENSIC_THRESHOLDS`.
- **Connectors:** `ledger/` — `QuickBooksLiveTransport` (GET only to the two Intuit hosts, `redirect: 'manual'`, realm and minor version digits only, token only in the header), `revokeQuickBooksToken`, `QuickBooksFixtureTransport` with two synthetic companies (`northwind-clean`, `northwind-cooked`) in the live response shapes, and one shared normalization that records every response (endpoint, time, `intuit_tid`, status, bytes, SHA-256 of the body). Direction map: `ledger.company`, `ledger.transaction`, `forensics.result`.
- **Database** (`20270210000000_seller_restricted_visibility`, `20270210000100_verified_source_ledger`, expand only): connection origin, provider account, `connected_via`, revocation; `provider_pulls`; `evidence_items.trust_level` and `provider_pull_id` (a CHECK ties level 4 to a pull); `SELLER_RESTRICTED` evidence readable by the seller's party only (a permissive and a restrictive policy); `forensic_results` (buyer side); `pact_ndas` and `disclosure_releases` (written by the seller's party); the `pactlab_verify` role and `app_verified_records(deal, connection)`, the only way the buyer side reads restricted rows. The sync engine writes the pulls and the trust level for verified connections only.
- **API** (`/v1/deals/:dealId/verified-sources`): connect (fixture), pull, revoke, NDA, releases (all, by customer, withdraw), the staged disclosure view (every buyer read audited, `disclosure.unmasked_read` when names are returned), and forensics (buyer side, `DEAL_WRITE`). Each FLAG is written as buyer-only `forensics.result` evidence on a `verified-checks` connection, with `DERIVED_FROM` edges to the restricted records, and drafted citing it. Exact response bodies go to the object store under `<org>/<deal>/verified-source/…`; the provenance says when a body was not retained.
- **Deviations, for Kumar's review:**
  1. Pulls run in the API process, not the worker (the worker has no QuickBooks credentials yet); they are replay-safe sync runs either way.
  2. Pseudonym letters are assigned by size from the current pull rather than from a stored `pseudonym_maps` table, so a later pull can reorder them; the stored map is in T-200b.
  3. Stages are per pact on buyer-led pacts. Seller-led sales (per-bid stages and forensics) refuse with `SELLER_LED_NOT_YET` until T-200b.
  4. The connection's live OAuth consent (Intuit sign-in, callback, refresh token in the secret store), the Rinse button and the web badge (a new UI pattern awaiting approval) are T-200b. Stripe ↔ ledger triangulation wiring is T-200c.

## As built (slice 1 continued, T-200b, 2026-11-29)
- **Live consent (§2), from the pact.** `POST /v1/deals/:dealId/verified-sources/quickbooks/start` (seller's party only) returns Intuit's consent page for `com.intuit.quickbooks.accounting` with a signed state (the ADR 0038 v2 format, kind `VERIFIED_SOURCE`: person, organization, pact, way in, 10 minutes). Intuit's endpoints are read at run time from its OpenID discovery documents (`developer.api.intuit.com/.well-known/openid_configuration`, `…/openid_sandbox_configuration`, read 2026-11-29) and only Intuit's three OAuth hosts are accepted. The registered callback is the web page `/settings/verified-sources/quickbooks/callback`, which relays `code`, `state` and `realmId` (Intuit's own sample, `IntuitDeveloper/OAuth2-Java`) to `POST /v1/verified-source-sign-ins/quickbooks/callback` under the seller's session. The code is exchanged with HTTP Basic client authentication; the tokens go to the `SecretStore` under `secretref:<org>/<deal>/verified-source/<connection>` and nowhere else (never returned, logged or audited). The first pull runs at once.
- **Access tokens are refreshed at pull time** (a minute early); Intuit's replacement refresh token is kept. A refused refresh fails the run as `UNAUTHORIZED`, shown on the source with Pull again.
- **Revoke** calls Intuit's revocation endpoint with the stored refresh token, destroys the credential, then marks the connection revoked; the audit entry says whether Intuit confirmed it.
- **Configuration:** `QUICKBOOKS_CLIENT_ID`, `QUICKBOOKS_CLIENT_SECRET` (Secrets Manager values, `unset` counts as not set; half set stops startup), `QUICKBOOKS_ENVIRONMENT` (`sandbox` default, or `production`), `QUICKBOOKS_MINOR_VERSION` (default `75`), read in `apps/api/src/verified-sources/live-config.ts`. Live consent is on only with both client values and a credential store. A fixture connection stays available for the synthetic companies; `mode: LIVE` on the fixture route is refused (`USE_CONSENT`).
- **Stored pseudonyms** (`pseudonym_maps`, migration `20270211000000_verified_source_pseudonyms_bids`): the letter each customer is given at first disclosure to a counterparty is stored by opaque per-pact key, so letters never move between pulls. RLS: the own side reads every map, a bidder only its own bid's, investors none.
- **Seller-led sales, per bid.** `SELLER_LED_NOT_YET` is gone. A bid's stage is TEASER until its own `nda_accepted_at`, NDA after, and LOI only for the bid the sale was awarded to (`status = WON`) while the pact's countersigned letter keeps exclusivity running (*interpretation, flagged for Kumar:* `loi_versions` have no bid, so "the bid's letter" is read as the pact's letter for the winning bid). Releases name their bid (`disclosure_releases.bid_id`; a sale's release without one is refused `BID_REQUIRED`), a bidder reads only its own bid's releases (a restrictive RLS policy), and its own letters. The seller sees each bid's stage and previews any bid's view (`?bidId=`). Forensics on a sale run on the seller's own side (drafts in the seller's register); *flagged:* bidders do not yet see forensic results, because `forensic_results` is own-side under RLS.
- **Web:** Sources → **Verified sources** (`/deals/:dealId/sources/verified`): Connect QuickBooks (Intuit's page in the same browser), the synthetic companies, each source with its trust level, provenance, Pull again and Revoke, the staged view, and for the seller the NDA, releases (to a bid on a sale) and the release log. Awaiting Kumar's approval (`docs/ui-patterns.md`).
- **Not in this slice** (filed as T-200i): the Rinse desktop "Connect QuickBooks" under a preparer's binding (a preparer has no membership in the pact's organization, so creating the connection and running its first pull need a SECURITY DEFINER path); pulls on the worker (it cannot read the credential store yet); the `TrustBadge` (a new pattern Kumar approves first); `scripts/verified-source-key.sh`, the CDK secrets and the `packages/config` / `.env.example` entries (outside T-200b's paths).

## As built (slice 3a, T-200e, 2026-11-29)
- **First step, §8 verified for Xero** (all read 2026-11-29 from Xero's official OpenAPI spec 20.1.0 through the GitHub API, its SDKs and its OpenID discovery document; developer.xero.com renders only in a browser and was not read):
  - organisation creation date, legal name and tax number: **verified** (`Organisation.CreatedDateUTC`, `LegalName`, `TaxNumber` / `EmployerIdentificationNumber`), so the company-age and identity checks run on Xero;
  - `CreatedDateUTC` on transactions: **verified absent** on `Invoice` and `Payment` (only `UpdatedDateUTC`). Posting lag is `NOT_AVAILABLE` on Xero, by design: the earliest history entry is not used as a creation time, because the spec does not say history records creation;
  - revocation: **verified** (`identity.xero.com/connect/revocation`; per-organisation `DELETE /connections/{id}`);
  - request id: **verified** (`Xero-Correlation-Id`).
- **Connectors** (`ledger/xero*.ts`): `XeroLiveTransport` (GET only to `api.xero.com/api.xro/2.0`, a closed list of four paths, tenant and invoice ids UUID only, `xero-tenant-id` header, `redirect: 'manual'`, token only in the header); `XeroOAuth` (endpoints from discovery, only `login.xero.com` and `identity.xero.com` accepted; scopes `offline_access accounting.settings.read accounting.transactions.read`, read-only where QuickBooks has none; exchange, refresh, `connections`, revoke) and `xeroAccessToken`; `XeroFixtureTransport` with `kestrel-clean` and `kestrel-cooked` in the live response shapes (msdate dates, `Organisations`, paged `Invoices` and `Payments`, `HistoryRecords`). One shared normalization into `ledger.company` and `ledger.transaction` (sales invoices `Type=="ACCREC"` with `Statuses=AUTHORISED,PAID,VOIDED`, receipts `PaymentType=="ACCRECPAYMENT"`; `VOIDED` and `DELETED` read as voided), so the forensics run unchanged.
- **History as edit trail:** `GET /Invoices/{id}/History` for the 50 most recently changed invoices per pull (`XERO_HISTORY_MAX_PER_PULL`; one call each, inside Xero's per-minute allowance), as new `ledger.history` evidence (what changed and when). `User` names a person and `Details` is free text, so both stay in the encrypted response body only (rule 7). A rate limit ends the history read, not the pull, and the pull's issues say how many invoices were read. `EDIT_ACTIVITY` reports that the trail was read but no check is defined yet (`forensics-1` is unchanged).
- **API:** `POST /v1/deals/:dealId/verified-sources/xero` (seller's party; synthetic organisations only) and the existing pull, disclosure, forensics and revoke routes dispatch by provider. Drafts say "Read from Xero"; the `forensics-1` wording that names QuickBooks is replaced with Xero's name in the API until the engine takes the provider's name (T-200j).
- **No migration:** `connections.provider` is free text, and the verified-source CHECKs already hold for a fixture without a credential.
- **Not in this slice** (T-200j): live Xero consent (start, the registered web callback in apps/web, choosing the organisation from `/connections`, configuration), the edit check over history (needs Xero's `Changes` vocabulary verified), provider-neutral wording in the engine. Xero's app-partner terms and any cost (§7) are still Kumar's to check before live is enabled.

## As built (slice 3b, T-200f, 2026-11-29)
- **First step, §8 verified for NetSuite** (read 2026-11-29 from Oracle's NetSuite help on docs.oracle.com; the Records Catalog, the only official column list, needs a NetSuite login and was not read):
  - **no read-only scope** (verified): OAuth 2.0 offers `restlets`, `rest_webservices`, `suite_analytics`, `mcp`; access is the role the seller grants. Pactlab asks for `rest_webservices` only, a dedicated role of View permissions (runbook), and the adapter's allowlist is the query text itself (below);
  - SuiteQL (verified): `POST https://<accountID>.suitetalk.api.netsuite.com/services/rest/query/v1/suiteql?limit=&offset=`, `Prefer: transient` required, body `q`; pages of 1000 with `hasMore`; the offset a multiple of the limit; at most 100,000 rows per query;
  - System Notes (verified): cannot be edited; readable through SuiteQL only with **System Notes for Analytics and REST** (or Administrator); `type` values; and "Log System Notes on Updates Only" may suppress creation notes. **So an empty trail is not evidence of no edits**: the pull records a `PERMISSION_DENIED` issue when none come back;
  - account creation date: **not found**, so company age is `NOT_AVAILABLE` on NetSuite (never inferred from the earliest note or transaction);
  - consent (verified): authorize at `<accountID>.app.netsuite.com` (or `system.netsuite.com`), `state` 22–1024 characters, PKCE `S256` ("required … for new integrations" from 2027.1), the redirect's `company` is the account id; token at `…/services/rest/auth/oauth2/v1/token` with HTTP Basic; **access token 60 minutes, refresh token seven days**, no new refresh token for a confidential client; revoke at `…/oauth2/v1/revoke`;
  - request id: **none documented**; provenance carries the endpoint, hash and time, `requestId` null.
- **Not yet confirmed (T-200k, before live is enabled):** the column ids taken from CData's published schema (`transaction.createddate`, `lastmodifieddate`, `foreigntotal`, `currency`, `voided`; `subsidiary.legalname`, `federalidnumber`, `parent`, `iselimination`; `currency.symbol`; `systemnote.recordid`, `recordtypeid`, `field`, `date`), the type codes `CustInvc` / `CustPymt` (Oracle shows the form `'SalesOrd'`), transaction record type `-30`, the sandbox host form `1234567-sb1`, the time zone `TO_CHAR` times are stated in (read as UTC; at most a day off, inside the posting-lag windows), and the exact role permission names. Each is one constant in `ledger/netsuite.ts`; a wrong one fails the live query loudly (HTTP 400), never silently.
- **Connectors** (`ledger/netsuite*.ts`): `NetSuiteLiveTransport` (one path, SuiteQL on the account's own `suitetalk.api.netsuite.com` host; POST because SuiteQL requires it; the body is always one of four constant SELECTs in `NETSUITE_QUERIES`, chosen by name; account id validated before it names a host; `redirect: 'manual'`; token only in the header); `NetSuiteOAuth` (authorize URL with PKCE, exchange, refresh, revoke) and `netSuiteAccessToken`; `NetSuiteFixtureTransport` with `heron-clean` and `heron-cooked` in SuiteQL's response shape. The same normalization into `ledger.company` (the top-level subsidiary), `ledger.transaction` (`CustInvc`, `CustPymt`; `voided` read) and `ledger.history`, so the forensics run unchanged. Dates are read through `TO_CHAR`, never in the connecting user's date format.
- **System notes as edit trail:** one paged query over the invoices' notes, keeping the operation, the field and the time; `name` (who, rule 7) and the old and new values are never requested. `EDIT_ACTIVITY` reports the trail was read but no check is defined yet (`forensics-1` unchanged; the check is T-200j's).
- **Posting lag runs on NetSuite** (unlike Xero): `transaction.createddate` is the record-created time, pending its confirmation above.
- **API:** `POST /v1/deals/:dealId/verified-sources/netsuite` (seller's party; synthetic accounts only); pull, disclosure, forensics and revoke dispatch by provider; drafts say "Read from NetSuite" and the `forensics-1` wording names NetSuite.
- **No migration:** `connections.provider` is free text.
- **Not in this slice** (T-200k): live NetSuite consent (start, callback, configuration, revoke), the Records Catalog confirmations above in a sandbox, and the seven-day refresh-token lifetime's effect on re-pulls (decide with Kumar: re-consent weekly, or OAuth 2.0 client credentials with a certificate the seller's administrator maps to the role). NetSuite's SuiteCloud partner terms and any cost (§7) are Kumar's to check before live is enabled.
