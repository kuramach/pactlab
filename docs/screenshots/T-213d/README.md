# T-213d before and after

Before: the review's own pictures (`docs/ux/2026-12-review/`). After: the same screens from the review script on this branch:

```bash
UX_OUT=/tmp/t213d-after UX_ONLY='lead shell,seed pact' pnpm --filter @pactlab/e2e ux:review
```

| Item | Screen | Files |
|---|---|---|
| 7 | Documents: upload and ask, one line on what is missing (linking to Sources), the library, the page and the review queue | `7-documents.{before,after}.jpg` |
| 7 | Sources: the checklist, the data room and Pactlab Rinse under the sources to collect | `7-sources.{before,after}.jpg` |
| 11 | Settings → You, with the left list (desktop and phone); one Profile card instead of two | `11-settings.*`, `11-settings-phone.*` |
| 11 | Settings → Your organization and Billing (new pages; their cards are the ones in the "before" Settings picture) | `11-settings-organization.after.jpg`, `11-settings-billing.after.jpg` |
