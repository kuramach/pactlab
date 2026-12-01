# ADR 0081: Law firm pack: the two-entity platform deal, revenue quality by year, rainmakers, conflicts and compliance (T-209)

**Status:** accepted for build (Kumar filed the pack, 2026-11-30). Not released: preview environments only until Kumar adds it to `RELEASED_COMPANY_TYPES` and `RELEASED_INDUSTRY_SLUGS`.

## Context
- PE platforms are buying US law firms (the WSJ, 2026-11-30, on Charlesbank's ~$700M stake in a litigation-defence firm), with growth planned through acquisitions.
- The Professional Services pack (T-167) is generic people-business diligence. A law firm's evidence starts somewhere else: in most states only lawyers may own a practice or share its fees, so the deal runs through a management services organization (MSO) that owns everything except the practice, beside a lawyer-owned professional entity, joined by a management services agreement (MSA).

## Decision
1. **A new company type, `LAW_FIRM`** (label "Law firm", slug `law-firm`, cluster `services`), built (`built: true`), valuation methods DCF and the revenue multiple, unchanged. No new table: every check is deterministic over imported rows and quoted document pages (migration `20270217000000_law_firm_pack` adds the enum values only).
2. **Imports (CSV, ADR 0010):**
   - `LAW_OFFICES` → `law.office`: office, state, lawyers (a count).
   - `LAW_ENTITY_MAP` → `law.entity_item`: each item (legal fees, lawyer staff, client trust accounts, client files, non-lawyer staff, leases, technology, the management fee…) and the entity it sits in, MSO or PC; staff as counts.
   - `LAW_MATTER_BILLING` → `law.billing_month`: fees by month, client, fee arrangement (hourly, contingency, flat, subscription), originating partner (pseudonymous) and carrier panel; standard value, billed, collected.
   - `LAW_AGEING` → `law.ageing_band`; `LAW_PANEL_RATES` → `law.panel_rate`; `LAW_PARTNERS` → `law.partner` (pseudonymous: age, tenure, MSO equity, guarantee years, non-compete, bar status, public discipline; never a name, bar number or pay); `LAW_CONFLICTS` → `law.conflict_hit` (the conflicts-check record itself); `LAW_TRUST_RECONCILIATIONS` → `law.trust_reconciliation` (bank, book and client-ledger balances by month and account label, never an account number).
   - Documents: the MSA, the malpractice policy and bar standing records (`MANAGEMENT_SERVICES_AGREEMENT`, `MALPRACTICE_POLICY`, `BAR_STANDING_RECORD`).
3. **Ownership regime by the office's state, as the pack records it:** Arizona → alternative business structures licensed by the Arizona Supreme Court; Utah → the Utah Supreme Court's regulatory sandbox; every other state → the standard prohibition (the state's version of ABA Model Rule 5.4). The regime is a record for counsel; the pack never says a structure complies.
4. **Checks (`law-practice-1`), drafts only, cited:**
   - Structure: `law-structure-record` (0, the map and regimes); `law-structure-leakage` (−1, a practice item on the MSO's side where an office it touches is under the standard prohibition; an office missing from the register reads as standard and says so); `law-msa-terms` (−1, the MSA fee set as a share of legal fees, collections or revenue where a standard-prohibition office exists; −1, the MSA terminable without cause on a year's notice or less).
   - Revenue quality: `law-realization-trend` (−1, realization falling every year across three or more years by `REALIZATION_DECLINE_POINTS` 2 points; titled "Revenue growing while realization falls" when fees billed grew every one of those years); `law-collection-trend` (−1, 3 points); `law-ageing-drift` (−1, WIP or receivables over 90 days ×1.5 in a year, priced into working capital); `law-fee-mix` (0, the split with the risk each arrangement carries); `law-panel-concentration` (−1, one carrier's panel at 25% of trailing fees); `law-panel-rates` (−1 a partner rate cut; 0 held flat three years or more).
   - Rainmakers: `law-origination-concentration` (−1, the top two originators at 50% or more, ages and tenure stated); `law-rainmaker-retention` (−1, a top-two or 15%+ originator with no MSO equity and no guarantee — a non-compete is named as not retention, because most states adopt a version of ABA Model Rule 5.6).
   - Conflicts: `law-conflicts` (−1 per open adverse hit neither cleared nor waived).
   - Compliance: `law-trust-reconciliation` (0, HIGH: months with no record, balances that disagree or no reconciliation date — a noted gap, never a clean pass); `law-malpractice-coverage` (0, a claims-made policy with no tail described); `law-bar-standing` (−1 suspended, 0 other status or public discipline).
   - The shared P&L rules `law-pnl-trend`, `-margin-drift`, `-expense-outpacing` (key expenses: lawyer and staff compensation, contract attorneys, malpractice insurance, rent and occupancy) and `law-recent-run`.
5. **Every year cited.** Trend findings state each year's figure and cite rows from every year (`citeByYear`), not only the first year's rows. History (ADR 0057): fees, realization and collection by year beside the P&L.
6. **Directions:** every outcome names a signal in `VALUATION_DIRECTION_MAP` (eight `law.*` evidence types, and `malpractice-tail-missing` on `document.finding`); `apps/api/src/packs/law-firm-directions.test.ts` checks each against the demo firm.

## Guardrails
- No legal conclusions: the pack reports rows, documents and arithmetic. Whether a structure complies, a covenant is enforceable or a conflict can be waived is counsel's.
- People data (rule 7): partners and originators are pseudonymous references; nothing about them reaches a model.

## Consequences
- Demo firm: `law-firm/{USD,EUR,GBP}` (Marlowe Ashby, a fictional insurance-defence firm, offices in CA, AZ and UT) with planted defects (a) fees growing every year while realization falls 93% → 85% across FY2022–FY2025, (b) O-01 and O-02 originating 71% of fees, aged 64 and 61, held only by non-competes, (c) three IOLTA months not reconciled. `apps/api/src/packs/law-firm.acceptance.api.test.ts` runs it end to end.
- The published demo-data repository needs a refresh (and `DEMO_DATA_COMMIT` a bump) before deployed demo organizations can build a law firm pact.
- Not in this slice: a dedicated law firm tab (Finances, Findings and Claims carry it); reading the memorandum's retention claim into the claims register; office regimes beyond the three recorded; a model-proposed register for MSAs the sentence patterns do not read.
- Rollback: nothing to drop; the enum values stay unused.
