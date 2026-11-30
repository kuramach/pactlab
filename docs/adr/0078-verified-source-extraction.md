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
| **Xero** | not verified | not verified (`Organisation` schema not reached) | `UpdatedDateUTC` seen in the official OpenAPI spec's examples (Account, BatchPayment); `CreatedDateUTC` on transactions not confirmed | **partly verified:** official OpenAPI spec has `/BankTransactions/{id}/History`, `/BankTransfers/{id}/History`, `/BatchPayments/{id}/History`; record fields `Changes`, `DateUTC`, `User`, `Details`; invoices not confirmed | not verified | **verified:** `accounting.transactions.read`, `accounting.settings.read`, `accounting.attachments.read` used on operations in the spec | not verified |
| **NetSuite** | not verified | not verified | not verified | not verified (System Notes via SuiteQL not reached) | not verified | **verified:** OAuth 2.0 scopes are `restlets`, `rest_webservices`, `suite_analytics`, `mcp`; no read-only scope; access is tied to the role the user grants | documented on a page not fetched |
| **Salesforce** | not verified (developer.salesforce.com refused automated reads) | not verified | not verified | not verified | not verified | not verified | not verified |
| **HubSpot** | example error bodies carry `correlationId` and `requestId`; no request-id header documented | **verified absent:** `GET /account-info/v3/details` has `portalId`, `accountType`, `timeZone`, `companyCurrency`, `dataHostingLocation`, no created date | — | **verified:** `propertiesWithHistory` on deal reads returns current and historical property values | not stated | **verified:** `crm.objects.deals.read` | not verified |

- Sources: Intuit's QuickBooks-V3-Java-SDK `ipp-v3-java-data/src/main/xsd/IntuitBaseTypes.xsd`; `developer.api.intuit.com/.well-known/openid_configuration`; plaid.com/docs/api/items, /products/transactions, /products/identity, /products/auth, plaid.com/pricing; github.com/XeroAPI/Xero-OpenAPI `xero_accounting.yaml` (v20.1.0); docs.oracle.com NetSuite help sections 158081944642, 157909186990; developers.hubspot.com docs/api/crm/deals, docs/apps/legacy-apps/authentication/scopes, docs/api/settings/account-information-api, usage-guidelines.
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

## Addendum: property-management connectors for multifamily (T-201, 2026-11-29)
Builds on slice 1 and reuses all of it: consent by the seller's party, the server-to-server pull, provenance per response, the trust ladder, seller-restricted evidence read only through the verification function, forensics as cited drafts, and staged disclosure. Nothing is duplicated.

### What each platform offers (checked 2026-11-29)
| Platform | Access | Plans | Authentication | Endpoints, rate limits, terms | Source |
|---|---|---|---|---|---|
| **Buildium** | Open API, customer self-service API keys | Premium ("Get everything in Growth plus Open API"); Essential and Growth do not list it | **Not verified**: header names, whether a key can be read-only per area | **Not verified**: the developer portal and its OpenAPI file (developer.buildium.com) are over the 10 MB fetch limit and direct downloads are blocked in the build environment; no API terms page found | buildium.com/pricing, buildium.com/features/open-api |
| **AppFolio** | API for approved partners only (AppFolio Stack): "Our API enables our network of trusted software partners…"; application, security questionnaire, terms of service, then marketplace listing | Partner agreement | Not published | Resources listed by name (properties, units, tenants with `LeaseStartDate`/`LeaseEndDate`/`MoveInOn`, tenant ledgers, recurring charges, delinquent charges, GL accounts and details, bank accounts); no paths, auth or limits published | appfolio.com/stack/partners, appfolio.com/stack/partners/api |
| **Yardi** | Interface partnership program (vendor) | — | **Not verified**: yardi.com refused automated reads (403) | — | — |
| **RealPage** | RealPage Exchange App Partner Program: "secure, standardized APIs across all RealPage products"; vendors apply through developer.realpage.com | — | Not read | Not read | realpage.com/exchange |
| **Entrata** | Developer portal exists | — | **Not verified**: developer.entrata.com renders only in a browser | — | developer.entrata.com |

Buildium is "A RealPage Company" (buildium.com footer).

### Decisions
1. **Buildium is a verified source** (`provider = 'buildium'`), the seller's party connecting it as for QuickBooks. Its records map onto the multifamily import targets' own evidence types (`multifamily.unit` for the rent roll, `multifamily.t12_month` for the books, `multifamily.delinquency`), so the multifamily calculator reads them unchanged, plus `pm.property`, `pm.lease`, `pm.ledger_entry` and `pm.bank_deposit` for the forensics. No parallel model.
2. **Live Buildium waits on its API reference.** Because the endpoints, key headers, read-only permissions, paging and rate limits could not be read, no live adapter is written (CLAUDE.md: never invent provider APIs). A live connect answers 422 `LIVE_NOT_VERIFIED`. The synthetic accounts (`briarwood-clean`, `briarwood-planted`) serve Pactlab's own exchange shape (`pactlab-pm-fixture-1`), not an imitation of Buildium's wire format; the live adapter will map Buildium's verified responses onto the same normalized records. Storing the seller's key as a revocable credential reference arrives with the live adapter (T-201b).
3. **Tenant data is people data (rule 7).** Normalization builds each record from an allowlist: a tenant keeps an opaque reference and a display name, nothing else; contact and payment details in a response are never read. A property-management pull records each response's hash, request id and endpoint but **does not retain the body** (a narrowing of decision 3 for tenant data): `bodyRetained` is false on every response.
4. **Forensics** (`forensics-1`, `packages/calculations/src/forensics/property.ts`), drafts only, cited through the buyer-only result evidence with lineage to the restricted records, never naming a tenant or a unit number:

   | Check | Flags (−1) | Constants |
   |---|---|---|
   | `PROPERTY_ADDED_LATE` | a property added within 90 days of the pull holding leases that started more than 30 days before it was added | `PROPERTY_RECENT_DAYS` 90, `LEASES_BEFORE_PROPERTY_DAYS` 30 |
   | `LEASE_BACKDATING` | 5 or more leases entered inside 14 days, each more than 60 days after its start | `BACKDATE_DAYS` 60, `BACKDATE_BATCH_MIN` 5, `BACKDATE_WINDOW_DAYS` 14 |
   | `OCCUPIED_NO_PAYMENTS` | an occupied unit on a lease at least 60 days old with no payment in the last 3 calendar months | `NO_PAYMENT_MONTHS` 3, `NO_PAYMENT_MIN_LEASE_DAYS` 60 |
   | `RENT_BUMP_CLUSTER` | rent rises in the last 90 days on 20% or more of active leases and at least twice the average 90-day window of the year before | `RENT_BUMP_*` |
   | `CONCESSION_MISMATCH` | always `NOT_AVAILABLE` until the multifamily lease files are read (T-201d) | — |
5. **Cross-checks.** Rent collected by month (the tenant ledger) against the deposits of an **independent** verified source on the pact (the owner's QuickBooks books now; the bank feed once T-200d lands), through `triangulate`: agreement shows level 5 on the property disclosure, a mismatch is a −1 draft. The rent roll's monthly in-place rent against the latest month of the imported T-12 (`RENT_ROLL_VS_T12`, 2%) and occupancy against the imported occupancy history (`OCCUPANCY_VS_HISTORY`, 3 points) pass or draft; an upload is not an independent system, so they never raise the level. Deposits as Buildium records them are the same system as its ledger and never confirm it. System leases against the signed lease files wait on the lease reading (T-201d).
6. **Staged disclosure** (`GET …/verified-sources/:id/property-disclosure`): aggregates and the trust badge at the teaser; after the NDA every unit as a stable pseudonym ("Unit A-12", "Tenant 47") with its rent, type, concession and lease dates; after the LOI, unit numbers and tenant names only where the seller released them (releases keyed by the same per-pact unit keys). Every buyer read is audited, unmasked reads as `disclosure.unmasked_read`.
7. **Exports first** for AppFolio, Yardi, RealPage and Entrata (and Buildium accounts without the Premium plan): the standard rent-roll, ledger, GL and delinquency exports go through the import pipeline and are saved as deterministic formats (ADR 0042), level 2 as uploads, 3 when carried in by Rinse. A platform's own layout ships as a recognised format only once checked against a sanitized sample export (ADR 0004 decision 3); none has been yet (T-201c).

### Consequences
- **Migration** `20270211000000_property_management_forensics` widens `forensic_results_check_check` (expand only). Rollback in its header.
- Tests: `packages/connectors/src/property-management/property-management.test.ts`, `packages/calculations/src/forensics/property.test.ts`, `apps/api/src/verified-sources/property-management.api.test.ts`.
- Follow-ups: T-201b (live Buildium, once its reference is read), T-201c (recognised export formats from sample exports, and the AppFolio export demo set), T-201d (multifamily lease files: system terms and concessions against the signed leases), T-201e (AppFolio partner API, after approval).
