# ADR 0072: Buyer protection at close: an evidence confirmation pass, integrity signals and a closing checklist that completes only on evidence or a recorded waiver (T-197)

**Status:** accepted for the first slice (Kumar directed the task, 2026-11-28; `docs/product-principles.md`, the buyer's core essence). Two choices below are flagged for Kumar's review.

## Context
- For the buyer, Pactlab's essence is no surprises after the purchase: every material number confirmable before closing, and protection against forged or inconsistent figures.
- The parts existed separately: page-anchored citations, the claims register (with PACK_RULE and HAND_SOURCED origins), the packs' deterministic claim checks, QoE's conflict between a filed statement and the imported P&L (ADR 0035), Rinse's conversion audit and source discrepancies carried in at injection (ADR 0058), the two-sided closing items (ADR 0022) and the investment committee (ADR 0029). Nothing turned them into one explicit confirmation and a closing gate.

## Decision
1. **The confirmation pass is run explicitly** (`POST /v1/deals/:id/confirmation/run`, deal lead or analyst) and stored as an append-only `confirmation_runs` row (engine `confirmation-1`), stamped with an evidence mark: the screen says when evidence has changed since (stale), and never re-runs on its own.
2. **Material figures are what the price rests on**, gathered by the API and judged by a pure domain function (`confirmFigure`, `packages/domain/src/confirmation`):
   - every **claim** in the register, with the pages and records that bear on it (its linked findings' evidence links and its evidence items);
   - the **figures the valuation reads**: trailing revenue and EBITDA from the imported P&L (T-149), with the files and rows;
   - every **bridge line**: each active balance-sheet item (cash, debt, debt-like) on its cited page.
3. **Each figure is confirmed, inconsistent or unconfirmed**, with the documents and pages compared:
   - (a) **provenance**: a document page or imported rows behind it;
   - (b) **footing**: a contradicted claim, an imported EBITDA that a filed statement for the same period disputes (QoE's conflict), a bridge quote no longer on its page, or an original that does not foot (a Rinse source discrepancy on a document it rests on) is **inconsistent**;
   - (c) **status**: an unverified claim is **unconfirmed**; a hand-sourced entry stays an unconfirmed claim until a reviewer verifies it against documentary evidence linked to it (never on its own say-so).
4. **Integrity signals** are document-level, shown to the buyer, never conclusions: Rinse source discrepancies and resolved conversion mismatches carried in at injection; near-duplicate documents (≥ 0.9 five-word-shingle similarity, the Rinse threshold) whose figures differ; and PDF metadata inconsistent with the date a document states (created before that date, or modified more than 180 days after creation). A signal holds a figure resting on that document back from confirming on its own (a source discrepancy makes it inconsistent).
5. **Findings through the existing machinery.** An inconsistent figure already carried by a finding (a pack rule's, QoE's) links to it; otherwise it is drafted through `VALUATION_DIRECTION_MAP` under `confirmation.figure`, signals `inconsistent` and `footing-failed`, both −1 ASSUMPTION drags a person prices: the same shape as every other drag, no new direction rule. Fingerprints make a re-run idempotent.
6. **The closing checklist is derived on read** from the latest run, the latest agreed terms, the joint closing items and the waivers:
   - one item per material figure; one per required pack input (as received at the run); agreed terms in conditions-precedent style (the purchase price needs every valuation figure and bridge line confirmed; the working-capital peg needs its QoE derivation; a term resting on a finding needs that finding accepted);
   - joint closing conditions from Closing, completed by the two-sided flow there and never waivable by one side;
   - an item completes only by a passed confirmation or a **waiver**: `closing_waivers`, append-only, the deal lead's, with who, when and a required reason (10–1,000 characters, a database CHECK). Withdrawing is a new row; the latest counts.
7. **The gate.** Once a run exists, the buyer's close view lists every open non-joint item as missing, so `close` refuses with `CLOSE_NOT_READY` until each is confirmed or waived. *Flag for Kumar:* the gate turns on with the first run, so pacts that never run the pass close as before; making it required from the start (an organization setting, as the IC gate is) is a small follow-up.
8. **The investment committee** (T-118) sees unconfirmed material items and every waiver by name: on the IC page (`IcView.closingFlags`) and on the IC pack's first page (its blockers).
9. **Walls.** Both tables are buyer-side under RLS (`app_is_buyer_side`); every route needs `BUYER_ANALYSIS_READ`, so a target contributor gets 403 and the tab is own-side only. The seller's close view carries joint closing items only: no confirmation result, no waiver, no "confirm before close" line (contract test in `confirmation.acceptance.api.test.ts`).

## Consequences
- **Migration** `20270203000000_buyer_confirmation` is expand-only (two tables). Rollback: drop `closing_waivers`, then `confirmation_runs`.
- Bounds: one run reads at most 200 documents' first three pages, the metadata of the 50 newest PDFs up to 10 MB each, and 25 sources per claim.
- **Not in this slice:** tax returns and bank statements as typed comparison sources (they compare today only where a pack rule or a filed QoE entry states the figure); per-figure footing of pack-calculator metrics; metadata of the seller's originals behind Rinse copies (the pact holds only the canonical copy); notifications for waivers.
- **New UI pattern:** the Confirmation tab awaits Kumar's approval (`docs/ui-patterns.md`).
