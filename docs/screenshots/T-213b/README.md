# T-213b before and after

Before: the review's own pictures (`docs/ux/2026-12-review/`). After: the same screens from the review script on this branch:

```bash
UX_OUT=docs/screenshots/T-213b/after UX_ONLY='signed-out,wizard,seed pact,seller-led sale' pnpm --filter @pactlab/e2e ux:review
```

Kept here: the screens each item changed.

| Item | Screen | Files |
|---|---|---|
| 10 | Sources: **Connect GitHub API** is GitHub's own button (`ProviderButton`) | `10-sources.*` |
| 10 | Bid page and Documents: the shared `FileDrop` instead of the bare "Choose File" | `10-bid-files.*`, `10-documents.*` |
| 14 | Pact summary without negotiation anchors; Valuation shows them only once there's an asking price | `14-pact-summary.*`, `14-valuation.*` |
| 15 | Seller-led pact header: "For sale", stages Preparing → Buyers reviewing → Offers → Signed → Sold | `15-sale-header.*` |
| 16 | Bidders: **Decline** opens a confirmation first (the picture shows the closed state; the e2e opens it) | `16-bidders.*` |
| 17 | Sign-in: one email field; **Trust this device?** on the code step | `17-sign-in.*`, `17-sign-in-code.*` |
| 18 | Wizard: no "Full pack" on every option; only the exceptions are badged | `18-wizard.*` |

Rinse's font (item 18) is a build change: the window now bundles Manrope (`apps/desktop/dist/fonts`); the review script photographs Rinse through the web harness, so there is no new picture.
