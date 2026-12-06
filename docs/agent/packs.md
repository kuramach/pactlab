# Writing an industry pack

A pack adds a sector's evidence, checks, metrics and valuation method to the core loop. It never forks the loop. Two packs follow this recipe: fintech (T-058) and multifamily (T-059). Copy whichever is closer.

**Read first:**
- ADR 0008 (pack framework);
- ADR 0009 (packs before pilot);
- ADR 0010 (CSV imports for pack evidence);
- spec §19 (activation bar).

**Rules that do not bend:**
- Rules are deterministic, cite their evidence and propose DRAFTs only. A person decides.
- People data appears only as aggregates or pseudonymous keys. The people-column guard refuses names, contact details, identity, health and pay columns.
- Upside is confirmed value (a +1 cushion), never a price increase.
- Money is decimal (`D` from `@pactlab/calculations`). Never use a JS float.

## 1. Spec amendment

Add the pack's §19 activation section before any code:
- its targets;
- its findings (with direction and pricing);
- its valuation method;
- its demo data and acceptance journey.

## 2. Import targets (evidence)

- **`packages/domain/src/imports/targets.ts`:** one `TargetDefinition` per extract:
  - fields: name, kind, required flag, hint;
  - `recordIdField`, `fileName` (it must match the demo data), `people`, `refusesPeopleColumns`.
- **Migration (expand only):** add the target to the `import_target` enum (`packages/db/prisma/schema.prisma` plus a migration).
- Extracts without a currency column are read in the deal's base currency. Say so on the target hint.
- Uploads accept CSV, TSV and Excel, and large files import in the background. The target gets all of this for free (T-075).

## 3. Registry

In `packages/domain/src/packs/registry.ts`, give the pack its `importTargets` (billing first), `findingRules`, `metricCalculator`, `valuationMethods` and `built: true`.

The source plan then adds **Industry data** (`pack_upload` connections) automatically.

## 4. Finding rules

- **Where the code goes:** `packages/calculations/src/packs/<pack>/rules.ts`, implementing `PackFindingRule` from `packs/rule-types.ts`.
  - The types mirror the domain registry types; this is a decision recorded in the ADR 0008 addendum.
- **What a rule reads:**
  - `RuleContext.evidence`: the newest version per record, loaded by `apps/api/src/packs/pack-evidence.ts`;
  - `RuleContext.pages`: readable document pages only, never HR, pay or performance.
- **What a rule proposes:** a `RuleProposal` that cites evidence ids and/or exact page quotes.
  - Quotes are verified by `SourceIndex`; an unverifiable quote is not drafted.
- **Fingerprints:** stable, so re-runs create nothing.
- **Registration:** add the rules to `apps/api/src/findings/pack-rules.ts`.
- **When rules run:** after every inline pack import, and from "Run … checks" on Findings.
- **Unpriced drags:** a drag with no defensible amount is proposed −1 without a price. Findings shows it as **Needs pricing**, and acceptance waits for a person to price it.

## 4b. Multi-year P&L trend (every pack, Kumar 2026-11-26)

- **Reuse, never fork:** `pnlTrendRules('<pack>', KEY_EXPENSES)` (`packages/calculations/src/packs/pnl-trend.ts`) gives three rules over the imported P&L (`finance.pnl_line`): the trend record (0), margin drift (−1) and a key expense outpacing revenue (−1). Name the vertical's key expenses (label and line-name pattern); list the three rule ids in the registry (fintech: `fintech-pnl-trend`, `-margin-drift`, `-expense-outpacing`; healthcare: `healthcare-pnl-…`; small clinics: `clinics-pnl-…`).
- **Years:** a year the file states, or all twelve of its months; partial years are left out, never scaled up. One year still reads as one year.
- **Demo data:** at least three years of P&L with one planted trend defect a single year misses; the acceptance test imports it through `FINANCIAL_PNL` with the line kinds a person confirms.

## 4c. Five years of history (every pack, ADR 0057)

- **Expect five fiscal years** of income and expenses (the P&L import) and of the pack's operating drivers, plus the current year or the T-12. Accept less: every history figure carries `coverage` ("FY2025–FY2026 (2 of 5 years): ask the seller for FY2022–FY2024 …") and the report's `history` table lists one ask per kind of history with missing years. Never extrapolate a missing year.
- **Years** are labelled by the year they end in; monthly data is read in twelve-month years ending with the latest imported month; part years are left out.
- **Reuse:** the multifamily calculator (`packages/calculations/src/packs/multifamily/history.ts`) and the generic `PackHistory` table; the Home **History** strip and the Finances years table read them unchanged.
- **Multifamily thresholds** (`history-rules.ts`):

  | Constant | Value | Drafts when |
  |---|---|---|
  | `OCCUPANCY_EROSION_POINTS` | 0.03 | average occupancy is down 3 points or more, first year to last |
  | `OCCUPANCY_FLOOR` | 0.90 | …or a year's average is below 90% in any of the last three years |
  | `RENT_EXPENSE_GAP_POINTS` | 0.02 | operating expenses or a key expense grow 2 points a year or more faster than average rent |
  | `NOI_SPIKE_POINTS` | 0.05 | the latest year's NOI growth is 5 points or more above the earlier years' average |
  | `MARGIN_DRIFT_POINTS`, `EXPENSE_OUTPACING_FACTOR` | 0.03, 1.25 | the shared P&L trend rules (4b) |

- **Demo data:** five years with seasonality, a rent step each lease year, expense inflation and the planted defects; the 12-month files stay equal to the last twelve months of the history. Draw the history from its own random generator so the pack's other files are unchanged.

## 4d. History for any pack (T-184)

- **Name drivers, don't write a reader.** Declare the pack's operating drivers as `DriverSpec`s over a monthly import it already has (`packs/history.ts`), with its key expenses, in a `PackHistorySpec`. `packHistory(spec, evidence)` gives the years side by side (`report.history`), coverage and asks; `withHistory(metric, result, driverKey)` puts a History strip under a figure on Home.
- **Trend rules:** `driverTrendRule({ id, driver, adverse, threshold, domain, advice }, spec)`, one per driver that matters; thresholds are named constants in the pack's rules.

  | Pack | Constant | Value | Drafts when |
  |---|---|---|---|
  | Fintech | `TAKE_RATE_COMPRESSION_POINTS` | 0.001 | take rate falls every year, 0.10 points or more first to last |
  | Fintech | `LOSS_RATE_CLIMB_POINTS` | 0.0005 | (chargebacks + fraud) ÷ volume rises every year, 0.05 points or more |
  | Telecom & media | `CHURN_CLIMB_POINTS` | 0.001 | disconnects ÷ opening subscribers rises every year, 0.10 points a month or more |
  | Professional services | `UTILIZATION_DECLINE_POINTS` | 0.03 | billable ÷ available hours falls every year, 3 points or more |
  | Healthcare, small clinics | `VISITS_DECLINE_SHARE` | 0.05 | visits fall every year, 5% or more first to last |
  | E-commerce | `DISCOUNT_CLIMB_POINTS` | 0.01 | discounts ÷ gross sales rises every year, 1 point or more |
  | Pharma | `PRODUCT_DECLINE_SHARE` | 0.1 | a product's billed revenue falls every year, 10% or more |
  | Software & SaaS | `NRR_DECLINE_POINTS` | 0.05 | net revenue retention falls every year, 5 points or more |
  | Music rights | `INCOME_DECLINE_SHARE` | 0.1 | statement income falls every year, 10% or more |
  | Energy | `GENERATION_DECLINE_SHARE` | 0.1 | a plant's net generation falls every year, 10% or more |
  | Hospitals | `ADMISSIONS_DECLINE_SHARE` | 0.05 | admissions in the census fall every year, 5% or more (T-162) |
  | Hotels | `OCCUPANCY_DECLINE_POINTS` | 0.03 | rooms sold ÷ rooms available falls every year, 3 points or more (T-184c) |
  | Commercial property | `OCCUPANCY_EROSION_POINTS` (multifamily, by reference) | 0.03 | leased ÷ rentable sq ft falls every year, 3 points or more (T-184c) |
  | Hotels | `BRAND_FEE_OUTPACING_FACTOR`, `PIP_WINDOW_MONTHS`, `FRANCHISE_WINDOW_MONTHS` | 1.25, 12, 60 | brand fees ÷ rooms revenue rising every year to 1.25× (T-166); a PIP item due within 12 months of closing unfunded; a franchise ending within five years of closing |
  | Commercial property | `RECOVERY_SHORTFALL_SHARE`, `RECOVERY_TREND_MIN_YEARS` | 0.02, 3 | recoveries billed short of the leases' triple-net shares by 2% or more in every one of three consecutive years (T-165) |
  | Law firm | `REALIZATION_DECLINE_POINTS`, `COLLECTION_DECLINE_POINTS` | 0.02, 0.03 | realization or collection falling every year across three or more years (T-209) |
  | Law firm | `PANEL_CONCENTRATION_SHARE`, `ORIGINATION_TOP_TWO_SHARE`, `LAW_RAINMAKER_SHARE`, `SUCCESSION_AGE` | 0.25, 0.5, 0.15, 60 | one carrier panel at a quarter of fees; the top two originators at half; a rainmaker's retention read; succession in view (T-209) |

- **Driver options (T-184b):** `numeratorWhere` / `denominatorWhere` (a field's value, or `contains`: a payer class's share, consumer channels, a product's billing lines), `numeratorLess` (net = gross − discounts − returns), `multiplier` (subscriber-months from opening + closing), `complement` (repeat orders = 1 − new ÷ orders), and `compute` for a driver no sum expresses (ARR and retention from recurring revenue; income from half-year statements). A pack may build its spec from its evidence (pharma: one driver per product the patent schedule names).
- **Software:** the SaaS engine keeps 36 months, so ARR at each December, NRR, GRR and logo churn by year come from the month-by-month recurring revenue the pack's rules read (`software/history.ts`); `GET …/metrics/pack` returns them as the history beside the P&L, and Finances shows the years card.
- **Direction map:** every evidence type a driver trend reads carries the `driver-trend` signal (−1, ASSUMPTION) in `VALUATION_DIRECTION_MAP`; the pack's `*-directions.test.ts` points its trend rules at it.
- **Where history does not apply:** *Venture Raise* is a founder's pre-seed to Series A round: there are rarely five years of anything, the round is priced on traction since launch, and the cap table and runway are point-in-time; its billing and P&L still import and read as they do. A *startup SPV* is a vehicle with no operating business: it is checked on the round's math and the vehicle's terms, so it has no history to expect. Neither pack asks for five years.
- **Demo data:** extend the existing monthly export back five years from its own random generator (so the last 24 months, and every planted finding read from them, are unchanged), keep the P&L's revenue lines equal to the export where a rule reconciles them, and plant one driver defect. Billing that runs back sets `ds.billing_months = HIST_MONTHS + MONTHS`.

## 4e. History of any length (T-185)

- **Every complete year is read**, up to `MAX_HISTORY_YEARS` (30); the trend rules and five-year figures keep reading the latest `RECENT_YEARS` (5). Pass the calculator input to `packHistory(spec, evidence, input)` / `multifamilyHistory(evidence, currency, input)` so the pact's history start applies.
- **Expected years:** max(latest − 4, `historyStartYear`) … latest. A missing year before the first read, with no start set, is asked "…or tell us the business started later"; a gap inside the history is asked for alone; years before the start never are.
- **Long-run figures** (`longRunMetrics`, on `PackHistory.longRun`): ten-year and full-history growth, the worst year and its recovery, through-cycle averages. Name the pack's key ratio driver with `keyDriver` when the first ratio driver is not it.
- **The recent run against the long run:** add `recentRunRule('<prefix>', SPEC)` to the pack's rules and `'<prefix>-recent-run'` to its registry entry.

  | Constant | Value | Drafts when |
  |---|---|---|
  | `RECENT_RUN_MIN_YEARS` | 10 | only over ten years or more |
  | `RECENT_RUN_WINDOW`, `RECENT_RUN_MIN_RECENT` | 5, 3 | the last five years (three at least) |
  | `RECENT_RUN_POINTS` | 0.03 | their average margin or key ratio driver is 3 points or more above the full history's |
  | `LONG_RUN_YEARS` | 10 | the ten-year growth rate (FY2017 ÷ FY2026 ^ 1/9) needs ten years read |


## 5. Metrics

- **Calculator:** in `packages/calculations/src/packs/calculators.ts`. It returns the generic `PackMetricsReport` (`packs/metrics-types.ts`): label, value as a decimal string, unit, formula and source count.
- **API and screen:** `GET /v1/deals/:id/metrics/pack` serves it, and Finances renders it. No new screen is needed.

## 6. Valuation method

- **Reuse first:** a method in `packages/calculations/src/valuation/engine.ts` (`METHOD_ENGINES` / `METHOD_RULES`). Real-estate packs reuse `NOI_CAP_RATE`.
- **Adding a method:** add it there with validation and its sensitivity variables. Outputs of existing methods must not change.

## 7. Demo data and acceptance

- **Demo data:** `scripts/demo-data/generate.py` writes `<slug>/{USD,EUR,GBP}`:
  - one file per target;
  - documents;
  - a README listing the planted findings.
- **Contract test:** `apps/api/src/ops/demo-data.test.ts` checks every file against the code. It covers new targets automatically through the registry.
- **API acceptance:** `apps/api/src/packs/<pack>.acceptance.api.test.ts`, using `acceptance-kit.ts`:
  - import everything in each currency;
  - the planted findings appear as cited drafts, and a re-run adds none;
  - accepted findings reach valuation with their direction;
  - contributors and other tenants are refused.
- **Browser test:** one fast spec in `apps/e2e/specs/` covering the pack's main import. Anything slow is tagged `@slow`, so it runs only at promotion.

## 8. Checks

`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm test:fixtures`, `pnpm test:e2e`, and `prisma migrate diff` (empty).

## 8b. Checks that read documents (T-163)

- **Wait for the documents.** Rules run after every import, often before the data room. A rule whose answer a document can change (a record that governs a date, a retention agreement that clears a finding, correspondence that settles a claim) returns nothing while `pages` is empty, so no stale draft is left behind.
- **Order imports by dependency.** When one extract checks another (pharma's registry records against the pipeline), list the evidence first in `importTargets`.
- **Read the right documents.** Recognise a document by its heading (a patent record, regulator correspondence) before reading its sentences: the paged extracts PDF repeats every CSV row and must never verify itself.

- **One draft per independent signal (T-164).** A trend that reads two imports (the orders export and the P&L) drafts each part on its own key: rules run after every import, and a combined draft keyed on what was present at the time is left stale when the second import arrives.

- **Extending a shared register in place (T-162).** A child pack that needs one more column on a reused target (a hospital privilege's department, a payer agreement's rate basis) adds it as an optional field in code; the parent's files keep importing as they are, and no migration is needed.

- **Documents that govern an import (T-165).** When a document is the primary source for an imported summary (a lease behind a rent roll), read it by its heading, match it to the import's rows by name, and let it govern: the rent roll is checked against the lease, never the other way round. A row with no document is a 0 gap, never a guess.

- **Pseudonymous people, reused helpers (T-167).** A target that carries people by reference declares `people: 'PSEUDONYMOUS'`; whole-token matching of a reference in a document reuses `refPattern` (healthcare). A sentence that names the person with "no" covenant is shown as stated, never read as cover.

## 9. Extending a parent pack (small clinics on healthcare, T-161)

- **By reference:** list the parent's import targets and rule ids in the child's registry entry; never copy a rule. The parent's tab may open for the child too (`DEAL_SECTION_RULES`), with only what differs (e.g. the P&L key expenses) chosen per pack.
- **Required inputs:** a common document the child's rules need (a clinic's lease) goes in `requiredInputs`, so the intake checklist asks for it.

- **A fee read against what it is charged on (T-166).** When a vertical's fee is a share of one revenue line (a hotel's brand fees on rooms revenue), read it against that line in its own rule and leave it out of the shared P&L trend's key expenses, so one defect drafts once.

## 10. Optional modules (T-199, ADR 0078)

- **When evidence applies to some of a pack's targets only** (an AI-first biotech's code, datasets and models), add a module to `PACK_MODULES` (`packages/domain/src/packs/modules.ts`) instead of the registry entry: its packs, import targets, rules and the source kinds it adds. Off, the pack is its registry entry, unchanged.
- **Read the pack through `packWithModules(companyType, deal.packModules)`** (or `applyModules` on a test registry) wherever the pack is read: imports, rule runs, metrics (`PackMetricsInput.packModules`), document categories, `sourcesFor(type, modules)` and `SectionContext.packModules`.
- **Reuse by reference:** a module that needs code lists the `CODE` / `DELIVERY` sources; it never copies a connector or an analysis. Its rules may read the connector's evidence (`code.contributor_activity`).
- **Metadata-only registers** set `metadataOnly: true`; `dataContentProblems` refuses data content before any model, store or row sees it.
- **Demo data for a module** is a variant folder inside the pack's currency folders (`<pack>/<CUR>/<variant>`, `VARIANTS` in `generate.py`), so the pack's own files stay byte for byte as they were.

## 11. A pack whose structure is the evidence (law firms, T-209)

- **Model the structure as an import, on the shared register.** Where the deal depends on a line between two entities (an MSO beside a lawyer-owned practice), the pack imports `STRUCTURE_OWNERSHIP_REGIME` and `STRUCTURE_REGISTER` (§12) and lists the three `structure-*` rules by reference; it adds only what is its own as rules reading the shared evidence (`law-structure-record`: each side's kinds with headcounts and annual amounts, the offices and their lawyers, each state's regime as counsel states it). Draft only items on the wrong side, and leave compliance to counsel.
- **Moving a pack onto a shared register is expand/migrate/contract (T-210c).** The pack stops offering its old target (`LAW_ENTITY_MAP`); its old rules stay at the same version and read the old rows only while the pact has no shared rows (`onSharedRegister`), so an existing pact drafts nothing new until the register is imported, and then one defect drafts once. Metrics never ask for the retired target. The old target, evidence type and reads go in a later contract step.
- **Cite every year a trend states.** Use `citeByYear` (law) rather than the first rows of a flattened list, so a trend finding cites rows from each year it names.

## 12. A variant of a pack, and two-entity structure evidence (T-210, ADR 0082)

- **A variant inside a pack is a module, not a company type.** The dental practice variant of small clinics is `DENTAL` in `PACK_MODULES`, offered on `SMALL_CLINICS` only: its imports, rules and document categories join the clinics pack's when a pact switches it on. The pack's calculator adds the variant's section and history drivers only when `input.packModules` includes it (`clinicsMetrics`).
- **Rules ride with the parent's export.** The variant's rules are appended to `CLINICS_RULES`, so the API's rule registry finds them by id without a change of its own; the module's `findingRules` decide where they run.
- **Two-entity structure evidence is shared** (`packs/structure.ts`): `STRUCTURE_REGISTER` (what the management company and the licensed entity each hold, per state, and the services agreement's fee basis) and `STRUCTURE_OWNERSHIP_REGIME` (each state's rules as counsel states them, with a required source). A pack whose buyer cannot own the practice (dental DSOs) lists `structure-across-the-line`, `structure-fee-basis` and `structure-evidence-gaps` by reference. Never encode a state's law in code: a state with no regime row is an ask. The law firm pack (§11) reads it too (T-210c): one structure pattern; a third pack uses it, never a register of its own. The register carries `annual_amount` and `headcount` (a count) for any pack that needs them.

  | Constant | Value | Drafts when |
  |---|---|---|
  | `WRITE_OFF_CLIMB_POINTS` | 0.02 | adjustments ÷ gross production rises every year, 2 points or more |
  | `RECALL_DECLINE_POINTS` | 0.03 | hygiene recalls kept ÷ due falls every year, 3 points or more |
  | `ACTIVE_PATIENTS_DECLINE_SHARE` | 0.05 | active patients at December fall every year, 5% or more |
  | `FEE_SCHEDULE_CONCENTRATION_SHARE` | 0.35 | one PPO plan carries 35% or more of trailing collections |
  | `ASSOCIATE_SHARE_THRESHOLD`, `ASSOCIATE_INSTRUMENT_WINDOW_MONTHS` | 0.3, 12 | one associate produces 30% or more with no retention instrument running past twelve months |

- **Trend citations cover every year** (`citeEveryYear` in `history.ts`): a trend over monthly rows shares its citations across the years it names.
- **A variant's demo is a subfolder** (`VARIANTS` in `scripts/demo-data/generate.py`): `small-clinics/<CUR>/dental` builds the clinics pack's files as they are, then the variant's. Its acceptance run passes `variant` and `packModules` to the acceptance kit; the wizard and Sources render a module's words from `pactWizard.party.moduleOptions`, one entry per `PackModuleId` in every catalog (T-210b).


## 13. Lenses: the 2026-12 additions are selectable (T-218, ADR 0083)

- **A deal-shape-specific addition registers as a lens**, never as always-on pack rules: one entry in `PACK_LENSES` (`packages/domain/src/packs/lenses.ts`) with its id (`<pack>.<lens>`), version, company type, its help in plain words (`introduction`, `example`, `evidenceAsked`, `whenOn`, `appliesWhen`), its rule ids, evidence types, import targets and document categories. Never retrofit a lens onto a pre-existing core rule.
- **Set `available: true` only once its rules ship**; until then it is not offered anywhere.
- **Off is silent for free:** every reader of the pact's pack already applies `applyLenses`, so a lens's rules, imports and documents exist only for pacts whose selection has it on. Do not add a per-pact flag of your own.
- **Bump `version`** when the lens's rules or evidence change; valuation runs stamp it.
- **Tests:** the lens's rules on with the planted defects drafting once, and off drafting nothing and asking for nothing (`applyLenses` with the lens off, the intake checklist, `rinseGaps`).
- **First lens built: `energy.abs` (T-217).** Its thresholds live beside the pack's (`ENERGY_ABS_THRESHOLDS`):

  | Constant | Value | Drafts when |
  |---|---|---|
  | `maxAdvanceRate` | 0.70 | the note amount ÷ the reserve report's PDP value is above it |
  | `minDscr` | 1.25 | trailing net revenue ÷ annual debt service is below it (a stated minimum replaces it) |
  | `maxFieldShare`, `maxOperatorShare`, `maxBasinShare` | 0.35, 0.50, 0.75 | one field, operator or basin carries more of the pool's production, where the term sheet is silent |
  | `hedgeRequiredShare`, `hedgeRequiredMonths` | 0.70, 36 | the next twelve months are hedged below it, or the hedges run shorter, where the term sheet is silent |

- **A lens may decorate core rules, never duplicate them.** `LENS_FEED_INS` (`packages/calculations/src/packs/energy/securitization.ts`) names the core rules a lens adds a sentence to when it is on; `withLensFeedIns` keeps their id, version and keys, so fingerprints do not change. Readers that run rules apply it with the pact's enabled lenses.

- **Second lens built: `software.ai-cost` (T-220).** Three imports (`SOFTWARE_AI_COST` spend by provider and month with the seller's optional plan, `SOFTWARE_AI_ARR` the AI-attributed ARR the seller states and where, `SOFTWARE_AI_PROVIDER_TERMS` price protection) and one document category (`AI_PROVIDER_AGREEMENT`). Two rules, with thresholds beside the pack's (`SOFTWARE_AI_COST_THRESHOLDS`, `packages/calculations/src/packs/software/ai-cost.ts`):

  | Constant | Value | Drafts when |
  |---|---|---|
  | `overPlanShare` | 0.10 | a month's AI spend is above the seller's plan for it by more than this share (−1; spend, plan and variance per month) |
  | `providerConcentrationShare` | 0.60 | one provider carries more of the evidenced AI spend: −1 with no price protection in force, 0 with the protection stated, 0 and a named gap when no provider contract is in the room |

  Inference cost as a share of revenue and per unit of stated AI ARR is `GET /v1/deals/:id/metrics/pack` → `aiCost`, present only while the lens is on. Pactlab never attributes revenue to AI features: an unstated AI ARR is an ask of the seller (`needs: SOFTWARE_AI_ARR`). Import the provider terms first, or the spend alone drafts the missing-contract gap.
