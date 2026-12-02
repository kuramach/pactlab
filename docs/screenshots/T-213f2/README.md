# T-213f2 before and after

Before: the review's own pictures (`docs/ux/2026-12-review/`). After: the same screens from the review script on this branch:

```bash
UX_OUT=/tmp/t213f2/after UX_ONLY='lead shell,seed pact,empty pact,hotel pact' pnpm --filter @pactlab/e2e ux:review
```

| Screen | What moved | Files |
|---|---|---|
| Audit log | `DataTable`: label-size heads on the cloud row, hairline rows | `audit.*` |
| Comparables | `DataTable`, the `Pager` in its footer | `comparables.*` |
| Findings | One `DataTable` per domain; the "bring in from documents" box is a warning `Notice` with its button as the action | `findings.*` |
| Valuation | Bridge, persona comparison and term tables on `DataTable`, figures right-aligned (`numeric`) | `valuation.*` |
| Evidence | `DataTable` | `evidence.*` |
| Investment committee | Closing flags as a warning `Notice`; the empty record as an `EmptyState` | `ic.*` |

No figure, column or decision moved: only the table, notice and heading look changed.
