# T-214a: before and after

After-pictures from `SITE_REVIEW_SHOTS=… SITE_REVIEW_LOCALES=en,de SITE_REVIEW_PAGES=… pnpm --filter @pactlab/site site:review` (2026-12-01). The before-pictures are the review's own, one folder up.

| Item | Before | After |
|---|---|---|
| 5 Pricing reads the price book | [../en/pricing.desktop.jpg](../en/pricing.desktop.jpg) | [en/pricing.desktop.jpg](en/pricing.desktop.jpg), [en/pricing.phone.jpg](en/pricing.phone.jpg) |
| 7 Industry lead line and closing band | [../en/industries--hotels.desktop.jpg](../en/industries--hotels.desktop.jpg) | [en/industries--hotels.desktop.jpg](en/industries--hotels.desktop.jpg), [de/industries--hotels.desktop.jpg](de/industries--hotels.desktop.jpg) |
| 7 "All 17 industries" on the home slider | [../en/home.desktop.jpg](../en/home.desktop.jpg) | [en/home.desktop.jpg](en/home.desktop.jpg) |
| 7 Try title ("The E-commerce and DTC pact") | [../en/try--ecommerce-dtc.desktop.jpg](../en/try--ecommerce-dtc.desktop.jpg) | [en/try--ecommerce-dtc.desktop.jpg](en/try--ecommerce-dtc.desktop.jpg) |
| 17 Chat button: round, translated, clear of the text | [../en/pricing.phone.jpg](../en/pricing.phone.jpg), [../de/home.phone.jpg](../de/home.phone.jpg) | [en/pricing.phone.jpg](en/pricing.phone.jpg), [de/home.phone.jpg](de/home.phone.jpg) |
| 18 `/api` on a phone | [../en/api.phone.jpg](../en/api.phone.jpg) | [en/api.phone.jpg](en/api.phone.jpg) |
| 19 Footer tap targets (32 px) | [../chrome/en.footer.phone.jpg](../chrome/en.footer.phone.jpg) | [chrome/en.footer.phone.jpg](chrome/en.footer.phone.jpg), [chrome/de.footer.phone.jpg](chrome/de.footer.phone.jpg) |
| 20 A useful 404 | [../en/404.desktop.jpg](../en/404.desktop.jpg) | [en/404.desktop.jpg](en/404.desktop.jpg), [en/404.phone.jpg](en/404.phone.jpg) |

Item 11 (titles and descriptions) is in `index.partial.json` and guarded by `apps/site/lib/meta-lengths.test.ts`; item 24 is a dashboard step (`tasks/ready/T-198.md` C4) and the lab check in `apps/site/e2e/site-sweep.spec.ts`.
