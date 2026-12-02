# T-213h before and after

Before: the review's own pictures (`docs/ux/2026-12-review/`); before this slice a dark device drew the same light screens (the review run recorded `darkSameAsLight`). After: the same screens from the review script on this branch:

```bash
UX_OUT=/tmp/t213h-after UX_ONLY='lead shell,hotel pact,rinse' pnpm --filter @pactlab/e2e ux:review
```

| Item | Screen | Files |
|---|---|---|
| 27 | Findings: the one-slice severity donut and the one-bar review chart become lines of text | `27-findings.{before,after}.jpg` |
| 28 | Home in dark mode (device set to dark) | `28-home.{before,after}.jpg` |
| 28 | Findings in dark mode | `28-findings-dark.{before,after}.jpg` |
| 28 | Finances in dark mode: charts on the dark tokens | `28-finances-dark.{before,after}.jpg` |
| 28 | Rinse in dark mode | `28-rinse-dark.{before,after}.jpg` |

The 150 ms fades (item 27) do not show in a still picture; the review run turns them off with reduced motion.
