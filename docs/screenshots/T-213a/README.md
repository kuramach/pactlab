# T-213a before and after

Before: the review's own pictures (`docs/ux/2026-12-review/`). After: the same screens from the review script on this branch:

```bash
UX_OUT=docs/screenshots/T-213a/after UX_ONLY='lead shell,seed pact,empty pact,hotel pact,seller guest' pnpm --filter @pactlab/e2e ux:review
```

(`seller guest` needs `empty pact` in the same run: it invites the seller into that pact.) Kept here: the screens each item changed.

| Item | Screen | Files |
|---|---|---|
| 1 | Findings register: evidence as a count, plain status words | `1-findings.{before,after}.jpg` |
| 2 | Phone: What's new panel with its buttons under the text; one "?" corner button | `2-home-phone.*`, `2-pact-phone.*` |
| 3 | A seller (guest): their own organization in the sidebar, "Guest of" the host | `3-seller-guest.*` |
| 6 | Pact header: one stage track instead of the phase and stage badges and the stage dropdown | `6-pact-header.*` |
| 8 | Sources: "Coming soon" text instead of greyed buttons | `8-sources.*` |
