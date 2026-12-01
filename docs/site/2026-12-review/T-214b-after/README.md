# T-214b: before and after

After-pictures from `SITE_REVIEW_SHOTS=… SITE_REVIEW_LOCALES=en,de,fr,ja SITE_REVIEW_PAGES=/,/product/,/security/,/demo/,/about/,/for/pe-firms/,/de/product/,/fr/product/,/ja/product/,/de/about/,/ja/about/ pnpm --filter @pactlab/site site:review` (2026-12-01). The before-pictures are the review's own, one folder up. Translations are machine-made and flagged for native review (T-171).

| Item | Before | After |
|---|---|---|
| 1 Top bar of five, Log in, one Book a demo | [../chrome/en.header.desktop.jpg](../chrome/en.header.desktop.jpg), [../chrome/de.header.desktop.jpg](../chrome/de.header.desktop.jpg) | [chrome/en.header.desktop.jpg](chrome/en.header.desktop.jpg), [chrome/de.header.desktop.jpg](chrome/de.header.desktop.jpg), [chrome/fr.header.desktop.jpg](chrome/fr.header.desktop.jpg), [chrome/ja.header.desktop.jpg](chrome/ja.header.desktop.jpg) |
| 1 Phone menu with Resources | [../chrome/en.menu-open.phone.jpg](../chrome/en.menu-open.phone.jpg) | [chrome/en.menu-open.phone.jpg](chrome/en.menu-open.phone.jpg), [chrome/ja.menu-open.phone.jpg](chrome/ja.menu-open.phone.jpg) |
| 1 Footer in five groups | [../chrome/en.footer.desktop.jpg](../chrome/en.footer.desktop.jpg) | [chrome/en.footer.desktop.jpg](chrome/en.footer.desktop.jpg), [chrome/de.footer.desktop.jpg](chrome/de.footer.desktop.jpg), [chrome/en.footer.phone.jpg](chrome/en.footer.phone.jpg) |
| 2 One tagline, one positioning line, one button name | [../en/home.desktop.jpg](../en/home.desktop.jpg) | [en/home.desktop.jpg](en/home.desktop.jpg) (under the logo, the eyebrow, the announcement and the closing band) |
| 6 How it works merged into Product (`/how-it-works` → 301) | [../en/how-it-works.desktop.jpg](../en/how-it-works.desktop.jpg), [../en/product.desktop.jpg](../en/product.desktop.jpg), [../de/how-it-works.desktop.jpg](../de/how-it-works.desktop.jpg) | [en/product.desktop.jpg](en/product.desktop.jpg), [en/product.phone.jpg](en/product.phone.jpg), [de/product.desktop.jpg](de/product.desktop.jpg), [fr/product.desktop.jpg](fr/product.desktop.jpg), [ja/product.desktop.jpg](ja/product.desktop.jpg) |
| 13 Trust renamed Security (`/trust` → 301) | [../en/trust.desktop.jpg](../en/trust.desktop.jpg) | [en/security.desktop.jpg](en/security.desktop.jpg) |
| 16 About as one page (`/about/vision` → 301) | [../en/about.desktop.jpg](../en/about.desktop.jpg), [../en/about--vision.desktop.jpg](../en/about--vision.desktop.jpg) | [en/about.desktop.jpg](en/about.desktop.jpg), [de/about.desktop.jpg](de/about.desktop.jpg), [ja/about.desktop.jpg](ja/about.desktop.jpg) |
| 22 Audience pages published (in the footer, sitemap, llms.txt; indexed) | [../en/for--pe-firms.desktop.jpg](../en/for--pe-firms.desktop.jpg) | [en/for--pe-firms.desktop.jpg](en/for--pe-firms.desktop.jpg) |
| 1–2 Book a demo page (`/pilot` → 301 to `/demo`) | [../en/pilot.desktop.jpg](../en/pilot.desktop.jpg) | [en/demo.desktop.jpg](en/demo.desktop.jpg) |

The redirects are proven by `apps/site/lib/redirects.test.ts` (the CloudFront Function, every old address in every language), `infra/cdk/test/site-stack.test.ts`, and `apps/site/e2e/site-sweep.spec.ts` (through the e2e edge server).
