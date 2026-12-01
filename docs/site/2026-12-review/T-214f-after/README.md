# T-214f: before and after

After-pictures from `SITE_REVIEW_SHOTS=… SITE_REVIEW_CHROME=off SITE_REVIEW_PAGES=/trust/,/,/industries/multifamily/,/rinse/,/de/industries/multifamily/,/ja/rinse/ pnpm --filter @pactlab/site site:review` (2026-12-01). The before-pictures are the review's own, one folder up.

| Item | Before | After |
|---|---|---|
| 13 Security: a facts table a reviewer can copy (12 rows, each what runs on live today), **Copy the table**, new hero; the two card grids gone | [../en/trust.desktop.jpg](../en/trust.desktop.jpg), [../en/trust.phone.jpg](../en/trust.phone.jpg) | [en/trust.desktop.jpg](en/trust.desktop.jpg), [en/trust.phone.jpg](en/trust.phone.jpg) |
| 23 The section patterns as one shared set (`apps/site/components/sections.tsx`: table, example finding, four steps, link list, questions). The pages that already used them now render from the shared components, unchanged in look | [../T-214c-after/en/home.desktop.jpg](../T-214c-after/en/home.desktop.jpg), [../T-214d-after/en/industries--multifamily.desktop.jpg](../T-214d-after/en/industries--multifamily.desktop.jpg), [../en/rinse.desktop.jpg](../en/rinse.desktop.jpg) | [en/home.desktop.jpg](en/home.desktop.jpg), [en/industries--multifamily.desktop.jpg](en/industries--multifamily.desktop.jpg), [en/rinse.desktop.jpg](en/rinse.desktop.jpg), [de/industries--multifamily.desktop.jpg](de/industries--multifamily.desktop.jpg), [ja/rinse.desktop.jpg](ja/rinse.desktop.jpg) |

**Not done here (filed as T-214f2):** the Security page in German, French and Japanese (the trust page has never had a translated route; it gains one with the `/security` rename in T-214b), and moving the remaining one-off step lists (Rinse, Connectors, Resellers, About) onto `StepsDiagram` where they fit.
