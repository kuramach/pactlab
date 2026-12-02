# T-214b2 after-pictures

"Deal", not "pact", across the site's copy (en, de, fr, ja), and the FAQ pages' links to the audience pages.
Compare with the review's before-pictures in `docs/site/2026-12-review/<lang>/` (same file names).

Taken with:

    SITE_REVIEW_SHOTS=../../docs/site/2026-12-review/T-214b2-after SITE_REVIEW_LOCALES=en,de,ja SITE_REVIEW_CHROME=off \
    SITE_REVIEW_PAGES=/faq/acquirers/,/faq/founders/,/case-studies/,/try/,/de/faq/acquirers/,/de/case-studies/,/ja/case-studies/,/de/connectors/ \
    pnpm --filter @pactlab/site site:review

## Where "pact" stays, and why
- **The name story and the tagline** (`TAGLINE`, `STORY`, `NAME_STORY`, `/about/story`, their de/fr/ja overlays): the name's meaning.
- **Legal pages** (`lib/legal.ts`) and **the API reference** (`lib/api-docs.ts`): contract terms, and `pact` is the resource's name.
- **In-app names the site points at:** the app's **Start a Pact** button (`lib/try.ts` `where`) and the **Pact report** (Product → Reports). Renaming them on the site alone would send people to a button that does not exist.
- **The help-corpus plan title** reads "the price of one deal (a pact in the app)", so a question about "a pact" still finds the price.
- **Connector one-liners for Pactlab MCP, Slack, Teams, LINE and Telegram** ("Pact activity …"): their English source lives in `packages/ui/src/components/provider-button/catalog.ts`, outside this task's paths; the de/fr/ja overlays stay matched to it. Follow-up: change all four together.
- **Code identifiers** (`plan.id === 'pact'`, route `/pacts/new`) are not copy.

Translations are machine-made and flagged for native review (`docs/runbooks/site-translations.md`).

After merging main (T-214c2 removed the home page's carousel and slide copy), the carousel, slide and demo copy this task had changed is gone; the rest stands as pictured.
