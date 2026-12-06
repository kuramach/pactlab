# ADR 0084: The shared real-estate loan-terms layer, and the multifamily assumable-debt lens (T-239)

**Status:** accepted for the build (Kumar approved the addition in the PE deal-trend sweep, 2026-12-04). Builds on ADR 0010 (pack imports), ADR 0042 (deterministic imports), ADR 0068 (commercial property) and ADR 0083 (lenses).

## Context
- Buyers pay explicit premiums to take over sellers' 2021-vintage 3–4% agency loans rather than borrow at about 7% (Northmarq 2026 outlook; Teez Research, "Pricing Assumable Multifamily Debt", Oct 2026). Neither real-estate pack modelled debt: the premium a price rests on was invisible.
- T-245 and T-246 add their own debt checks on the same evidence, so the evidence is a shared layer, defined once.
- A lens that is off must demand nothing (ADR 0083), yet the evidence must be importable on both packs whether or not a lens reads it.

## Decision
1. **One evidence type, `realestate.loan_terms`** (import target `REALESTATE_LOAN_TERMS`, `packages/domain/src/imports/targets.ts`): each row a loan or a mezzanine or preferred position as its documents state it (lender, position, instrument class agency, HUD, bank, CMBS or private, fixed or floating rate with index, spread and cap, balance and its date, maturity, prepayment and its lockout, assumption terms, fee, transfer costs, assumption lockout, the lender's approval timeline, consent rights), or a new-debt quote (`kind` = quote). Every figure is a confirmed entry; `source` names the document and section. No currency column: amounts are in the pact's currency. No people data.
2. **Importable, never demanded: `PackDefinition.importableTargets`.** Multifamily and commercial property list the layer there: it is offered on Sources, classifiable at intake and in Rinse's categories (`categoriesForPack`), and imported like any target, but it is not an expected input, so intake, the checklist and Rinse's gap list never ask for it. A lens that needs it lists it in its own import targets; `applyLenses` then makes it expected (REQUIRED) on the pacts that switch the lens on. Multifamily syndication inherits it by reference.
3. **Evidence only.** `packages/calculations/src/packs/realestate/loans.ts` reads the rows into their stated terms. No debt-service or refinance model lives in the layer.
4. **The multifamily lens `multifamily.assumable-debt`** (version 1, off by default; applies when *"the offering price assumes the buyer takes over the seller's existing loan instead of placing new debt"*), rule `multifamily-assumable-debt`:
   - **The priced premium** is read from the price basis ("assumption premium of USD …"); with none stated, only approval timelines are drafted.
   - **The supportable premium** (`recomputePremium`): the loan rate against the lowest-rate new-debt quote in evidence (the conservative comparable; never a live rate feed) on the outstanding balance, every month from the closing (stated in the room, else the balance's date) to maturity, discounted monthly at the new-debt rate, interest-only, less the documents' assumption fee and transfer costs, never below zero. A loan whose documents bar assumption, or whose assumption lockout outlasts the closing, supports nothing. HUD 223(f) and agency loans run through the same arithmetic: a HUD loan's long remaining term simply carries more months.
   - **Pack config, not rule bodies:** `ASSUMABLE_DEBT_CONFIG` (`assumable-debt-1`) beside the multifamily thresholds: the discount rate (the new-debt rate), monthly compounding, the interest-only balance basis and the 2% tolerance before a priced premium above the supportable one is a finding.
5. **Findings, through `VALUATION_DIRECTION_MAP` on `realestate.loan_terms`:**

   | Signal | Direction | When |
   |---|---|---|
   | `assumption-premium-unsupported` | −1, priced (price reduction: low the gap, high the whole premium) | the priced premium exceeds the supportable one by more than the tolerance; both figures, the workings and a memorandum fee that differs from the documents are stated |
   | `assumption-consent-missing` | −1 | the documents bar the assumption, or require the lender's consent and no granted consent is in the room, while the price assumes the takeover |
   | `assumption-premium-supported` | +1, confirmed value only | the supportable premium is at or above the priced one |
   | `loan-documents-missing` | 0, a gap | a premium is priced and no loan terms are in evidence |
   | `new-debt-quote-missing` | 0, a gap | no new-debt quote (or no closing date) to recompute against |
   | `assumption-approval-timeline` | 0, informational | an agency or HUD loan's approval days, set against the closing as a date to apply by |

   The rule waits for the room (no draft before documents are read), so no stale gap is left behind.

## Consequences
- **Migration** `20270221000000_realestate_loan_terms` adds one `import_target` value; no table. Rollback: nothing to drop.
- Commercial property offers the layer with no lens on it yet; T-245 and T-246 add theirs.
- Demo data: `multifamily/<CUR>/assumable-debt` (a 3.40% Fannie Mae loan inside an assumption lockout past the closing, the memorandum's fee understated at 0.50% against 1.00%, no consent in the room) and `multifamily/<CUR>/assumable-debt-clean` (a 3.10% HUD 223(f) loan whose documented premium recomputes above the price, consent granted). `apps/api/src/packs/multifamily-assumable-debt.acceptance.api.test.ts` runs both with the lens on, and the planted folder with it off (silent).
- The published demo-data repository needs a refresh (and `DEMO_DATA_COMMIT` a bump) before deployed demo organizations can build these pacts; the demo organization does not build them yet.
- Multifamily pacts now show the wizard's lens step (ADR 0083).
