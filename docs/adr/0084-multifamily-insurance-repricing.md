# ADR 0084: Multifamily insurance repricing lens (T-240)

**Status:** accepted for build (Kumar, 2026-12-04, PE deal-trend sweep). Uses the lens selection mechanism in ADR 0083.

## Decision

1. Add `multifamily.insurance-repricing`, off by default, to the selectable multifamily lenses. Enabling it adds its import, rule and Rinse input through `applyLenses`; a pact with the lens off has no quote request or findings from this rule.
2. Import quote figures through `MULTIFAMILY_INSURANCE_QUOTE` as confirmed entries: status (`BOUND` or `INDICATION`), total annual premium, property/liability split, deductible and insured value, optional named-storm deductible, and policy term. An indication is unbound and is labelled in every finding that relies on it.
3. Compare the trailing twelve months of monthly insurance lines (or the latest annual line) in the imported financial history with the supplied quote. A material increase is a draft drag; a missing quote against those lines is a named evidence gap. Compare a fixed insurance-assumption sentence in a readable deal document with a bound quote: an unsupported decline/flat assumption drafts a drag; a bound quote below the assumption is a buyer-side confirmed cushion only.
4. Compare the named-storm deductible with insured value. Above the pack threshold, report the exposure as informational unless an explicit capital-plan reserve sentence leaves some of it uncovered, in which case draft a drag.
5. Keep materiality and deductible thresholds alongside the multifamily rules. Quote premiums are also exposed through the versioned multifamily metrics calculator.

## Guardrails

- This compares supplied figures and documents; it does not advise on insurance placement, coverage or adequacy.
- All money uses decimal strings. Each finding cites its quote, financial rows and any page sentence it reads.
- Rules draft only. The buyer-side cushion is confirmed value and never a price increase.

## Consequences

- The import target extends the enum in an expand-only migration; rollback leaves the unused enum value in place.
- Acceptance coverage proves stale premium, unsupported pro-forma decline, supported quote, indication labelling, deductible reserve handling, and off-lens silence.
- The shared generated demo-data writer lives under `scripts/`, outside T-240's declared Touches paths; its public demo scenarios are not changed in this slice.
