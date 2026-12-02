# Reports (T-110, ADR 0026)

## For users
- **Where:** **Reports** in the menu, or the **Report** button on a pact.
- **Two kinds:**
  - **Executive report:** every pact you can see, by phase. It shows asking and priced value, open risks and what needs you next, and totals that add up from those rows.
  - **Pact report:** the complete record of one pact (evidence, findings, claims, valuation, terms and post-close), from your side's view only.
    - **Quality of earnings (T-135, ADR 0035):** when the buyer side has recorded QoE figures, the report carries the adjusted-EBITDA schedule, the add-back register (claimed and counted apart, with each status) and the working-capital peg and its derivation, labelled platform-prepared analysis. Seller-side reports never include it.
- **Valuation scenario to Excel (T-208):** **Export to Excel** on a scenario that has been run downloads its latest stored run as a workbook. *Summary* (pact, scenario and version, who exported it, from which side, when, the headline outputs as computed, the method's computed values), *Assumptions* (every input with its value, source and trust level), *Findings* (the accepted findings carried, each with direction, price effect and citation) and *Bridge* (the price bridge as live formulas over *Assumptions*: change an input there and the bridge moves). Numbers are exactly the stored run's, in the pact currency at its minor unit (JPY whole yen). A buyer-side export adds the buyer persona and the confirmed-value ledger; a seller-side export never holds either. Counterparties cannot export valuation at all.
- **Versions:** each generation is a new version (v1, v2, …). Earlier versions never change, and every page shows its version and "data as of" time.

## Support
- **Status "Failed":** the generation hit an error, logged as `report generation failed` with the report id. Generating again makes a new version.
- **Deleted pacts:** a pact's report files are deleted with the pact. The history keeps the row, marked "Removed with its pact".
- **Excel export errors:** "Run the scenario first" (422 `RUN_FIRST`) means the scenario has no run yet. 422 `NOT_REPRESENTABLE_IN_EXCEL` means a figure has more significant digits than Excel stores exactly; the export is refused rather than rounded.
- **Audit:** each Excel export is `valuation.exported` on the scenario; a refused one is `valuation.exported` with outcome DENIED.
- **Audit:** who generated and who downloaded each version is in the audit log (`report.generated`, `report.downloaded`).
