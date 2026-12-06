# ADR 0084: Multifamily build-to-rent: a lens inside MULTIFAMILY, read home by home (T-241)

**Status:** accepted for the build (Kumar approved the addition in the PE deal-trend sweep, 2026-12-04). Builds on ADR 0083 (pack lenses) and spec §19 7–7c (the multifamily pack).

## Context
- Build-to-rent (BTR) has become an institutional, securitisable product: Freddie Mac K-Deals carry BTR and townhome loans at scale, single-borrower SFR securitisations of BTR communities exist, and sponsors sign programmatic builder JVs with forward-sale takeouts agreed before construction (SCP Research, "Townhome & Build-to-Rent 2026").
- The multifamily pack assumes one apartment asset: one unit grid, one T-12. It has no per-home register, no phased delivery and no forward purchase agreement in its evidence, so it cannot see value placed on homes that are not built or not leased, a lease-up slower than the takeout assumes, or costs underwritten per apartment unit for homes on scattered lots.

## Decision
1. **A lens, not a company type.** `multifamily.build-to-rent` (version 1) registers in `PACK_LENSES` for `MULTIFAMILY` only, off by default, with its help in plain words (*applies when: the target is a build-to-rent community — detached homes or townhomes on platted lots, possibly phased, forward-sold, or still leasing up*). Org default per company type and per-pact override with a stamped reason come from ADR 0083 unchanged. Off, it is silent: no rule runs, no import is offered, intake and Rinse ask for none of its evidence. Multifamily syndication is another company type and is not offered the lens.
2. **Evidence (lens import targets, ADR 0010/0042),** each imported through a mapping a person confirms and read by code:
   - `MULTIFAMILY_BTR_HOMES` → `multifamily.btr_home`: one row per home or lot — phase, build status (complete, under construction, platted), delivery date, lease status, rent, lease start and expiry, the register date. It stands in for the unit grid on a BTR pact.
   - `MULTIFAMILY_BTR_EXPENSES` → `multifamily.btr_expense`: cost lines by month (turns, scattered-site maintenance, HOA, repairs and the rest), per home or community-wide.
   - `MULTIFAMILY_FORWARD_COMMITMENTS` → `multifamily.forward_commitment`: the forward purchase agreement or builder JV terms per phase — builder, forward buyer, homes, scheduled delivery, takeout price and basis, the occupancy and absorption the takeout assumes, completion guarantee, conditions and whether they are met. Confirmed entries from the agreements; the pack never values the builder's credit beyond what the documents state.
   - `MULTIFAMILY_BTR_PRO_FORMA` → `multifamily.btr_proforma`: the pro forma by phase — homes, value basis (stabilised, as is, forward sale), assumed occupancy, phase value, per-home operating cost and its turn and scattered-site lines.
   - Document categories `FORWARD_PURCHASE_AGREEMENT` and `BUILDER_AGREEMENT`, offered and asked for only with the lens on.
3. **Checks (`multifamily-btr-1`, `packages/calculations/src/packs/multifamily/btr.ts`), drafts only, cited to the rows:**
   - `multifamily-btr-unstabilised-value`: phases the pro forma values at stabilised occupancy that are not stabilised at the register date (not every home built, or leased below the assumed occupancy less the tolerance) — −1 with their value and its share of the total stated, when the share reaches the materiality threshold.
   - `multifamily-btr-absorption`: per delivered phase, homes leased ÷ homes delivered month by month from the register, against the takeout's assumed homes a month — −1 when leasing trails the schedule by more than the tolerance, each period's figures stated.
   - `multifamily-btr-expense-realism`: the history's per-home cost (the latest months, annualised over delivered home-months) against the pro forma's — −1 when the pro forma is below it by the tolerance or carries no per-home turn or scattered-site line while the history does; both figures stated.
   - `multifamily-btr-builder-concentration`: one builder across every phase — 0, surfaced against the completion guarantees as written.
   - `multifamily-btr-forward-takeout`: a takeout conditional on milestones not yet met that the pro forma values the phase on (forward-sale basis) — −1; the same takeout where the value does not rest on it — 0, surfaced; no conditions in the evidence — 0, a gap naming the agreement's conditions as missing evidence.
4. **Thresholds** (`MULTIFAMILY_BTR_THRESHOLDS`, beside the multifamily history thresholds): unstabilised materiality 5% of value (HIGH at 25%), default stabilised occupancy 95%, stabilisation tolerance 3 points, absorption tolerance 10%, expense tolerance 15%, an expense window of the latest 12 months and at least 3. No number lives in a rule body. Starting values for Kumar to confirm.
5. **Directions.** Every outcome names a signal in `VALUATION_DIRECTION_MAP` (`multifamily.btr_proforma`, `.btr_home`, `.btr_expense`, `.forward_commitment`); `apps/api/src/packs/multifamily-btr-directions.test.ts` checks each against the map. The cushion asymmetry is untouched.

## Consequences
- **Migration** `20270222000000_multifamily_build_to_rent_lens` adds four `import_target` values. Rollback: nothing to drop.
- **Demo and acceptance.** `apps/api/src/packs/multifamily-btr-fixture.ts` writes the variant into the generated multifamily folder: Juniper Flats (synthetic), mid-lease-up, with planted stabilised value on a platted phase (and a phase leasing up) at 66.7% of value, and Phase 2 leasing 14 of 40 against the takeout's 30; and Aspen Row (synthetic), fully stabilised, which drafts nothing. `multifamily-btr.acceptance.api.test.ts` runs the planted community in USD, EUR and GBP (and the lens off again by override, silent), and the clean one in USD; `multifamily.acceptance.api.test.ts` covers the apartment pact (lens off by default: no BTR rule, no BTR demand).
- **Not done:**
  - The rent-roll import stays offered on a BTR pact: a lens only adds to its pack (ADR 0083), so "replacing the unit grid" means the BTR checks read the home register, not that the core import disappears.
  - The per-home expense lines are their own import rather than columns on the core P&L import, which every pack shares.
  - The published demo-data repository (`scripts/demo-data/generate.py`) does not carry the variant, so deployed demo organizations cannot build it until it is added and `DEMO_DATA_COMMIT` bumped (as for T-217).
  - No BTR view on the Property tab; the findings, Sources and intake carry it.
  - The site names the lens only once T-241 is in `tasks/done/` (`apps/site/lib/lenses.ts`, T-261).
