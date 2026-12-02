# T-213e before and after

Before: the review's own pictures (`docs/ux/2026-12-review/`). After: the same screens from the review script on this branch:

```bash
UX_OUT=/tmp/t213e-after UX_ONLY='signed-out,lead shell,seed pact,hotel pact' pnpm --filter @pactlab/e2e ux:review
```

| Item | Screen | Files |
|---|---|---|
| 12 | Sign-in: one tagline ("Test the pact before you sign it."), "AI rigor. Human judgment." retired | `12-sign-in.*` |
| 12 | My pacts: "pact" in the menu, the title and the list | `12-my-pacts.*` |
| 13 | Valuation: "Valuation (Sextant)", "Save asking price", "Admin controls" in the menu, the tab named Valuation | `13-valuation.*` |
| 13 | Documents: "AI is on" for members; upload dates in the reader's language | `13-documents.*` |
| 19 | A finding: decision dates in the reader's language and time zone; origin in plain words | `19-finding-detail.*` |
| 19 | Audit log: times in the reader's time zone, the zone named | `19-audit.*` |

Typed date fields still show the browser's own pattern (`mm/dd/yyyy`): that is T-213e2.
