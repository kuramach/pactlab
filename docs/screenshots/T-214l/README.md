# T-214l — translated pages link to translated pages

After screenshots, from a preview build (`NEXT_PUBLIC_LOCALE_PREVIEW=true next build`, served by `e2e/edge-server.ts`), 1,280 px:

- `ja-pricing.png`: Pricing in Japanese, every figure from the price book.
- `ja-product-revenue.png`, `de-try-multifamily.png`, `fr-for-founders.png`, `ja-case-study.png`: a module page, a sample deal, an audience page and the case study, each in its language.
- `ja-footer-english-markers.png`: the Japanese footer; only the API, the legal pages (and the Academy, once listed) carry （英語）.
- `terms-from-ja-english-only-note.png`: Terms reached from a Japanese page (`?from=ja`), with the one-line note in Japanese.

Before: every one of those links from `/ja/` opened the English page (the bug Kumar reported on 2026-12-02); no before images were captured in this run.
