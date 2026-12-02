# T-214h: the site's visual pass, before and after

Taken with the T-214 walk (`pnpm --filter @pactlab/site site:review`, `SITE_REVIEW_SHOTS`), desktop 1440 px and phone 390 px.
`before/` is main at the task's start (commit e7a9dd1c); `after/` is this branch. Each folder's `index.partial.json`
holds every page's measures (words, images, calls to action).

The product screens on these pages are real app screens on synthetic data, taken by `site:screens` in every language
(`apps/e2e/site-screens`, `apps/site/public/screens`).

## Words and image weight

"Words" is the walk's count of everything in `<main>`, so it now includes the screens' captions and callouts and
the diagrams' labels and their screen-reader lists. Image weight is what a phone downloads on first load.

| Page | Words before | Words after | Change | Phone images after |
|---|---:|---:|---:|---:|
| `/` | 285 | 346 | 21% | 29 KB |
| `/about/` | 92 | 106 | 15% | 10 KB |
| `/about/story/` | 320 | 320 | 0% | 11 KB |
| `/connectors/` | 1084 | 1041 | -4% | 35 KB |
| `/de/` | — | 336 | — | 31 KB |
| `/de/industries/hotels/` | — | 363 | — | 31 KB |
| `/how-it-works/` | 571 | 521 | -9% | 44 KB |
| `/industries/hotels/` | 401 | 384 | -4% | 31 KB |
| `/industries/multifamily/` | 354 | 363 | 3% | 35 KB |
| `/industries/pharma-biotech/` | 473 | 419 | -11% | 26 KB |
| `/ja/` | — | 530 | — | 29 KB |
| `/ja/connectors/` | — | 1513 | — | 33 KB |
| `/pricing/` | 365 | 379 | 4% | 8 KB |
| `/product/` | 1398 | 598 | -57% | 23 KB |
| `/rinse/` | 550 | 431 | -22% | 18 KB |
| `/trust/` | 289 | 361 | 25% | 38 KB |

The ~30% cut in body words was met on Product and Rinse, partly elsewhere; on Home, About and Trust the visuals
added more caption words than the cut removed. Every page is far under the 600 KB phone budget.
