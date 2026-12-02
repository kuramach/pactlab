# Demo organization

"Pactlab Demo (synthetic)": one organization with a complete pact per pack, for demos on stage and live (ADR 0019 amendment).

## Who signs in

| Side | Email | Role |
|---|---|---|
| Buyer | kumar+demo@pactlab.ai | Organization owner, deal lead |
| Seller | kumar+demoseller@pactlab.ai | Target contributor (guest) on each pact |
| Bidders | kumar+bidder-a@, kumar+bidder-b@, kumar+bidder-c@pactlab.ai | One bidding firm each on the seller-led teaser (guests; each sees only their own bid) |

Sign-in is by email code, delivered to the kumar@pactlab.ai inbox (plus-addressing).

## What it builds

Every tab of every demo pact has synthetic data (2026-11-09).

- **Pacts:** live gets the released packs; stage and lower get all 13.
  - **Two per buyer-led pack:** "<Pack> demo", left *ready to close* so the close can be shown live, and "<Pack> demo, closed", closed with its Post-Close register worked.
  - **Venture Raise:** one pact; a raise has no close.
- **Each pact holds:**
  - **Overview / Screening:** an asking price (the banker's indication), headline figures, red flags and a GO verdict.
  - **Team:** lead, reviewer and a synthetic analyst, plus the seller as a guest.
  - **Documents and Evidence:** the data room from `kuramach/pactlab-demo-data` at the pinned commit, and the pack's extracts imported.
  - **Sources and Engineering:** a synthetic GitHub repository and Jira site, synced, for packs that read code or delivery (Software, Fintech, Healthcare, Telecom, E-commerce, Venture; Jira only for Services).
  - **Findings:** up to five accepted (drags priced), one with more support requested, one rejected.
  - **Claims:** the screening red flags, plus seller assertions marked verified, contradicted (linked to a finding) or unverified.
  - **Finances:** cash, a term loan and debt-like items, each cited to a synthetic balance-sheet page.
  - **Regulatory:** certainty terms (efforts, divestiture cap, reverse termination fee), the enforcement posture and a pledge, cited to a synthetic agreement extract.
  - **Valuation / Sextant:** Downside, Base and Upside scenarios; comparables of the pack's own type; two negotiation anchors; the lead's judgement of the ask; a persona evaluation.
  - **Terms and Closing:** proposed, countered by the seller, revised and accepted; both signed; the closing checklist with funds confirmed.
  - **Raise** (Venture only): round settings and three offers, so the round model, comparison and investor view work.
  - **Post-Close** (closed pacts): the register generated, with owners, dates and one item done.
  - **Foresight:** prepares itself the first time the tab is opened.
- **Seller-led Multifamily teaser:** a published anonymous listing with property facts, and three bidder firms. All three accepted the NDA and asked questions (one answered to all, one privately); two made offers, one passed, and one is shortlisted.
- **Apache Kafka engineering demo (real public data)** (T-127, with the Software pack): engineering diligence on a real open-source codebase.
  - **Its sources:** apache/kafka and the KAFKA project on Apache Jira, from the snapshot in `fixtures/recorded/kafka/snapshot.json`. That is 500 commits, 200 pull requests with reviews and CI, and the KAFKA issues they cite.
  - **Recorded once:** the people are pseudonymised (`kafka-dev-…`, `kafka-jira-…`; no names, emails or handles), and the record date is in the sources' names.
  - **Never refreshed:** neither the demo nor its refresh calls GitHub or Jira.
  - **Re-recording** is a deliberate, reviewed change. Set `GITHUB_TOKEN` (read-only, public repositories), then run `pnpm --filter @pactlab/api exec tsx ../../packages/connectors/scripts/record-kafka-snapshot.ts`.
- **Cooked books demo (synthetic)** and **Clean books demo (synthetic)** (T-200n, with the Software pack): verified sources and forensics (ADR 0078).
  - **On each:** the demo seller, a guest, connects a synthetic QuickBooks company (`northwind-cooked` or `northwind-clean`, pulled through the fixture transport); the buyer imports its Stripe twin and runs forensics.
  - **Cooked:** company age, posting lag (one per year), identity, first digits, round amounts, smooth series, duplicate numbers and the Stripe mismatch, each one cited draft for the buyer to review. Nothing is accepted.
  - **Clean:** no drafts, and revenue at level 5, "Revenue verified against Stripe".
  - **The defects and drafts** are the table in [verified-sources.md](verified-sources.md#the-cooked-books-demo-t-200c); the Stripe files are in `kuramach/pactlab-demo-data` under `verified-sources/northwind/`.
  - **Not in the report on a re-run:** like the other pacts they are matched by name, but skipped without a line.
  - **Dated:** the company-age draft stops firing once the synthetic company file is 12 months old (September 2027).
- **Organization-wide:** entered comparables for every pack, and an executive report plus a pact report in Reports.

## Run

One command checks your AWS sign-in and the latest deploy, then runs the task:

```bash
pnpm demo:live                         # live: adds whatever is missing
scripts/demo-org.sh stage              # any environment
scripts/demo-org.sh live --reset       # rebuild (asks you to type RESET on live)
```

The underlying commands:

```bash
scripts/ops-task.sh stage src/ops/demo-org.ts          # adds whatever is missing
scripts/ops-task.sh stage src/ops/demo-org.ts --reset  # deletes the demo pacts, then rebuilds them
scripts/ops-task.sh live  src/ops/demo-org.ts          # the owner runs this
```

- `ops-task.sh` runs this script on the **seed** task definition, which has the document bucket; other ops scripts use the migrate task, which has no AWS permissions.
- The task downloads the demo data from GitHub over the app subnets' NAT.
- Re-running is safe: pacts are matched by name and only missing ones are built. Existing pacts are not upgraded in place, so after a change to what the demo builds, run with `--reset` to rebuild them in full.
- The output lists each pact and whether it was built, already present, or FAILED (with the reason).
- No email is sent and no Bedrock tokens are spent.

## Safety

- The script touches only the organization with the fixed demo id and slug `pactlab-demo`; it stops if another organization holds that slug.
- `--reset` deletes only that organization's pacts, through the normal deletion service (audited, documents purged).
- To remove it entirely, suspend the organization in the operator console.

## Connector showcase (T-202, T-202b)

"Pactlab Connector Showcase": a second demo organization (`created_via = 'DEMO'`, slug `pactlab-showcase`) where every shipped connector is connected and synced through its fixture adapter on synthetic data. Built by `apps/api/src/ops/demo-showcase.ts`.

### Who signs in

| Seat | Email | Role |
|---|---|---|
| Deal lead | kumar+showcase@pactlab.ai | Organization owner, deal lead on every showcase pact |
| Seller | kumar+showcase-seller@pactlab.ai | Target contributor (guest); connects the verified sources |
| Analyst | kumar+showcase-analyst@pactlab.ai | Analyst |
| Teaser-stage buyer | kumar+showcase-teaser@pactlab.ai | Viewer |
| Clean team | kumar+showcase-cleanteam@pactlab.ai | Reviewer, an approved clean-team member on the clean pact |
| Buyer after the LOI | kumar+showcase-loi@pactlab.ai | Viewer on the clean pact only: reads the customer names the seller released |

Codes arrive in the kumar@pactlab.ai inbox. Notification email to demo organizations stays suppressed, as for the main demo.

### What it builds

- **Northwind Analytics (synthetic):** everything agrees.
  - **Verified sources, connected by the seller:** QuickBooks Online (`northwind-clean`), the Plaid bank feed, HubSpot (`wren-clean`), Salesforce (`finch-clean`), all level 4.
  - **The buyer's sources:** the Stripe billing export (level 2), GitHub and Jira (`brightwave`), an MCP evidence server (Dependabot alerts), the data room on Google Drive (`brightwave-saas`), and an MCP `submit_evidence` record (level 2).
  - **The trust ladder on one figure:** the seller's typed FY revenue as a claim (level 1), the Stripe export (2), the QuickBooks pull (4), and level 5 once ledger, Stripe, bank and CRM agree (no forensic flag).
  - **Disclosure:** NDA recorded (pseudonymised detail); the clean-team seat approved by both sides.
  - **Level 3:** the seller uploads the Northwind folder finished in Pactlab Rinse as its zip (`northwind-rinsed`: income statement, balance sheet and a customer agreement, rinsed; a hand-sourced debt schedule; the billing gap noted). Every file is matched to the manifest by SHA-256; the income statement states the same FY2025 revenue the QuickBooks pull holds, and the debt schedule becomes a hand-sourced claim. A seller cannot connect a fixture folder of their own, so the zip (injection path b) is the seller's route.
  - **The letter of intent:** one base scenario, the value investor's pricing, terms proposed and accepted, both signatories named, the letter drafted, sent, signed and countersigned in Pactlab. Exclusivity runs, so the pact is at the LOI stage; the seller then releases the three largest customers by name. The LOI seat sees those three names and letters for the rest; every read that shows a name is audited.
- **Northwind Analytics, cooked (synthetic):** the same claims, faked. QuickBooks `northwind-cooked`, the cooked bank feed, HubSpot `wren-cooked`, Xero `kestrel-cooked` (legal name "Osprey Holdings LLC", not the target), the cooked Stripe export and a OneDrive data room. Forensics raise one cited draft per flag (company age, posting lag, identity, Benford, round amounts, smooth series, duplicate numbers, Stripe and bank triangulation, CRM edits); nothing is accepted. A bank-balance confirmation is answered by the synthetic bank with USD 1,240,000.00 against 1,850,000.00 stated.
- **Riverside Apartments (synthetic)** (T-202b), a multifamily pact; the seller is Briarwood Commons (synthetic).
  - **Connected by the seller (level 4):** Buildium (`briarwood-planted`: rent roll, leases, tenant ledgers, deposits, books), the owner's QuickBooks books (`briarwood-books`) and the rent account through Plaid (`briarwood-rent`).
  - **The buyer's sources:** the AppFolio export set (rent roll, twelve-month statement, delinquency; level 2), saved in Pactlab's standard multifamily templates because a recognised AppFolio layout waits on T-201c; RentCast market rents and the Google Maps photos and public record, all from their fixtures.
  - **Drafts, each cited, nothing accepted:** the property added after leases that predate it, the backdated lease batch, occupied units with no payments, the pre-sale rent bump, the rent roll above the twelve-month statement (the bump again, seen in the books) and rent collected against the owner's books.
  - **Disclosure:** NDA recorded. The buyer side sees "Unit A-12, Tenant 47"; names only once the seller releases them after a letter of intent (Riverside has none yet). The seller sees names; drafts name no tenant or unit number.

### Safety

- **Fixture mode is enforced server-side** (`apps/api/src/connections/fixture-only.ts`, migration `20270217000000_demo_fixture_only`): a demo organization reads "live connectors off" whatever its flags, and creating or switching a connection to live, a live document source, or any live sign-in (QuickBooks, NetSuite, HubSpot, Salesforce, Plaid Link, Google Drive, OneDrive) answers 422 `DEMO_FIXTURE_ONLY`. This holds for the main demo and the shared pool too.
- **No network call:** `demo-showcase.api.test.ts` replaces `fetch` with one that fails, builds the showcase, presses "Sync now" on every connection, and checks it was never called.
- **No RentCast or Google Maps key is read for a demo organization** (T-202b): market rents, the public record and the photos use the fixture providers whenever the organization is a demo one, whatever keys the environment holds (`MarketRentsService`, `PropertyProfileService`, checked from the database through `isFixtureOnly`). An ordinary organization keeps its configured provider.
- **No email:** the bank confirmation goes to `confirmations@bank.example` through a sender that keeps the message in memory and never delivers it; the synthetic bank answers with that link.
- **Re-runnable:** pacts are matched by name; a re-run adds nothing; "Sync now" (Pull again) re-runs the fixture pull and adds nothing.

### Run

```bash
scripts/demo-org.sh stage                    # the demo organization, then the showcase
scripts/demo-org.sh stage showcase           # only the showcase
scripts/demo-org.sh stage showcase --reset   # rebuild the showcase
```

### Left out (not shipped, or no synthetic data yet): never faked

- **E-signature (DocuSign or BoldSign):** the showcase signs its letter of intent in Pactlab. The main demo organization shows e-signature.
- **NetSuite** is shipped but not used: Xero carries the legal-name mismatch.
- **A recognised AppFolio export layout:** T-201c has not shipped; Riverside's AppFolio export set is imported through the standard multifamily templates.

### The 5-minute walkthrough (sales demo)

Sign in as kumar+showcase@pactlab.ai.

1. **0:00 — Connections** (main menu). "Every source on every pact, where its records sit on the trust ladder, when it last synced and what it proves." Point at the amber note: all synthetic, none can go live.
2. **0:45 — Northwind (clean) → Sources → Verified sources.** Open QuickBooks: "the seller granted it; Pactlab pulled it server to server". Show *Where the data came from* (endpoint, time, hash). Point at **Level 5 · Triangulated**: ledger, Stripe, bank and CRM agree.
3. **1:45 — Claims, then back to the QuickBooks staged view.** The seller's typed FY revenue is a claim (level 1); the same year's revenue on the staged view is pulled (4) and triangulated (5); the Stripe export on Evidence is level 2. "The number is the same; what changed is how much you can rely on it." Press **Pull again**: nothing new, nothing duplicated.
4. **2:30 — Northwind (cooked) → Findings.** Drafts, each cited: the company file created weeks ago claiming three years, revenue bulk-posted after year end, ledger revenue above bank deposits, a Xero entity whose legal name is someone else. "Pactlab drafts; a person decides."
5. **3:30 — Cooked → Sources → Verified sources → Independent confirmations.** The bank answered directly, with a different balance, and it became a draft.
6. **4:15 — Staged disclosure.** On the clean pact the letter of intent is countersigned: the seller released three customers by name, the rest stay lettered (sign in as the LOI seat to see it). On Riverside Apartments → Sources → Verified sources → Buildium: "Unit A-12, Tenant 47" at the NDA stage, and the backdated leases, unpaid occupied units and pre-sale rent bump on Findings.
7. **4:45 — Close.** "Every connector here is live in the product, through the same path; this organization just can't leave synthetic data."

## Shared demos (T-113, ADR 0028)

Five more demo organizations, "Pactlab Demo 1–5 (synthetic)", are for lending to prospects through links, with no sign-in.

- **Share one:** Admin console → **Demos** → who it's for and how long (1 day, 3 days or 1 week) → **Share a demo**.
  - **The links:** copy the buyer and seller links straight away; they're shown only once. If one is lost, end the share and share again.
  - **Who gets which:** the buyer link opens the deal team's view; the seller link opens the target's.
- **What a visitor can do:** everything inside the pacts. Invitations, e-signature, AI-assistant connections, live sources, billing and deleting pacts are off, and they're told why.
- **End early:** **End now**. The links and sessions stop at once, and the demo is rebuilt within 15 minutes.
- **Automatic reset:** on live, a scheduled task runs every 15 minutes (`src/ops/demo-pool.ts sweep` on the seed task). It ends shares whose time is up and rebuilds those demos from the original data.
- **First time, stage, or by hand:** `scripts/demo-org.sh live pool` (or `stage`). The first run builds all five, a few minutes each.
- **A failed rebuild:** the slot shows "Last reset failed" with the reason and is retried on every sweep. Fix the cause, then **Reset now**, or run the sweep by hand. The full log is in CloudWatch (`/pactlab/prod/app`, stream `seed/seed/<task id>`).
- **Audit:** `demo.shared`, `demo.ended`, `demo.expired`, `demo.reset`, `login.demo_link`.

## Keeping the demos in step with the app (T-124)

**What happens on its own:**
- **Recorded builds:** every demo organization records the demo build it was made from (`demo_builds`). The build is a hash of the demo builders' source, the pinned synthetic data (`DEMO_DATA_COMMIT`), the pact section list and each pack's import types.
- **After a live deploy:** step "6. Refresh the demos" runs the demo-pool sweep and puts its report in the job summary. The 15-minute schedule does the same anyway. The sweep rebuilds every **idle** slot and the **main demo organization** built by an older release; a slot that is **shared out** keeps its data until its share ends, then rebuilds. Only one sweep runs at a time.
- **CI guards:**
  - `demo-org.api.test.ts`: every section a demo pact shows has data, derived from `DEAL_SECTION_RULES` through `apps/api/src/ops/demo-coverage.ts`. A new section fails until it has demo data, or a reviewed exception with its reason;
  - `demo-data.test.ts`: every pack's import types have a file in the synthetic data set;
  - `apps/web/lib/showcase.test.ts`: every section has its guide copy;
  - `apps/site/lib/try.test.ts`: every "Try it" step names a section the pack really shows.

**When you add to a pact's structure:**
1. **A new section:** give the demo builder a step that fills it (`demo-org.ts` / `demo-enrich.ts`), add its probe to `DEMO_SECTION_COVERAGE`, add its guide copy (`apps/web/lib/showcase.ts`), and a "Try it" step if it belongs in the walk-through.
2. **A new import type or document type:** add the file to `scripts/demo-data`, publish it to `kuramach/pactlab-demo-data`, and bump `DEMO_DATA_COMMIT`.
3. Deploy. The demos rebuild themselves; check the "Demos" section of the deploy's job summary.
