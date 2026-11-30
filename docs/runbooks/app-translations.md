# App translations

How the web app's languages are added, reviewed and switched on (T-172, ADR 0064).

## Where the words are
- `apps/web/messages/en/*.ts`: the English source. Every user-facing string the app has moved out of its screens.
- `apps/web/messages/<locale>/*.ts`: a translation of the same shape, typed `Localized<…>`.
- Offered languages: `APP_OFFERED_LOCALES` (env, comma-separated, default `en,de`), read at request time by `offeredLocales()` in `apps/web/lib/i18n/locales.ts`; the catalog for each in `TRANSLATIONS` (`apps/web/lib/i18n/index.ts`). All of de, fr and ja have complete catalogs, so enabling one is a config flip, not a deploy.

## Adding or changing copy
1. Put the words in the English catalog and read them with `const t = await getI18n()` (`t.m…`, `t.fill`, `t.plural`).
2. Write the same key in every offered translation. `pnpm --filter @pactlab/web test` fails on a missing key or a placeholder that differs.
3. Money, numbers and dates go through `t.money`, `t.number`, `t.date`; never `Intl` directly.
4. If you moved copy out of a screen, lower the baseline: `UPDATE_LITERALS_BASELINE=1 pnpm --filter @pactlab/web test`.

## Native review before a language is offered
The translations are machine-made. Before adding a language to `APP_OFFERED_LOCALES`, a native speaker checks, in the PR:
- [ ] Deal terms match the glossary (`docs/translation-glossary.md`): escrow, indemnity, holdback, bridge, finding, drag, cushion; the glossary's open differences are settled.
- [ ] Plurals read correctly at 0, 1, 2 and 1,000.
- [ ] Dates and numbers are in the language's format; amounts keep the pact's currency code.
- [ ] Long strings fit: the pact home, the findings table and one finding at desktop and mobile widths.
- [ ] Nothing reads as a promise or legal advice that the English does not make.

German, French and Japanese are machine-made and awaiting this review. The checklist is completed once per language, in the PR that turns it on. The catalogs are complete and tested for every language (`lib/i18n/catalog.test.ts`: no missing keys, identical placeholders) but a language stays out of `APP_OFFERED_LOCALES` until its checklist is done. The e2e smoke (`apps/e2e/specs/language.spec.ts`) switches all four on for its own run.

Per-language checklist (copy into the PR):
- [ ] German: glossary terms, plurals at 0/1/2/1,000, formats, fit, no stronger claim than English.
- [ ] French: the same five.
- [ ] Japanese: the same five, plus line breaks (no clipped phrases at 390 px and 1,280 px).
German (pilot surface and the app shell: menu, top bar, account menu) is machine-made and awaiting this review.

## App screens outside the pact (T-172d)
Settings (and its cards and subpages), Developers, Comparables, Start a Pact, Reports, Home, Notifications, Audit log, the design-system page, the error page, the version footer and the bug reporter read from the catalog (`appSettings`, `developers`, `comparables`, `pactWizard`, `reports`, `appHome`, `notificationsInbox`, `audit`, `designSystem`, `appShell`). Client components get their words as a `copy` prop; the error boundary gets them through `AppErrorCopyProvider` in the app layout. Prose with code or bold spans marks them as `<code>…</code>` and `<strong>…</strong>` so a translation can move them. Still English: strings built outside TSX (server-action error messages, `describeAction` audit names, the pilot control register, the comparables CSV template) and five non-copy literals (URL and currency-code placeholders, the `v` version prefix, `PDF`, the `/device` path).

## Operator console and deals list (T-172e)
The operator console (layout, every tab except pricing, resellers and feature requests, the bug page, shared demos, AI models, hosting cost, public data sources) reads from `admin`; the deals list, the delete-deal dialog and the panels shared across a pact (ask the seller, confirmed value, evidence pager, buyer financing, market rents, e-signature, the guide, the multiple in context, negotiation anchors, property metrics, how Sextant reached its value) read from `dealsHub`. Shared server panels take an optional `t` (default English) and client panels an optional `copy`; the pages that render them pass the reader's own as their slices move. Prose with a link or a bold figure uses `{slot}` placeholders (`deals/_lib/slots.tsx`) so a translation can move them. Still English: the console's outcome banners (`OUTCOMES` in `app/admin/page.tsx`), the benchmark and anchor outcome banners, the tranche, purpose and scorecard labels, the comparables' own sentences (`describePlacement`, `describeSet`), and one non-copy literal (the model-ID placeholder in `hosting-cost.tsx`).

## A pact's money screens (T-172f)
Valuation (scenarios, asking price, P&L basis, balance sheet, buyer-persona pricing), Sources (the source plan, connected sources, GitHub, synthetic data and every import step), Finances (billing metrics, ARR reconciliation, pack metrics, debt and cash) and Quality of earnings read from `valuation`, `sources`, `finances` and `qoe`. Server pages take `t` from `getI18n()`; client components (the scenario, balance-sheet and mapping forms, the reading card, the guidance panel and field, the GitHub form) take a `copy` prop that defaults to English. Prose with a link or a bold span uses `{slot}` placeholders (`deals/_lib/slots.tsx`). Catalogs are objects, not arrays, because the completeness test addresses strings by dotted path. Still English: sentences built in code outside TSX (`readingFacts`, `describeRead`, `describeTrailing`, the multiple hint on a scenario, `WITHDRAWAL_CONSEQUENCES`, `GUIDANCE_STARTERS`, the domain's QoE category and verification labels, metric labels from the API) and three non-copy literals (the `v` before a version number on the valuation page, the `v` in the import history, `sha256`).

## A pact's diligence screens (T-172g)
Documents (library, uploads, intake, data-room sources, review queue, Pactlab Rinse sets and the page beside them), Foresight, Engineering (overview, a month's activity, one contributor), Regulatory, Seller statements, Deal Criticals and Screening read from `documents`, `foresight`, `engineering`, `regulatory`, `claims`, `criticals` and `screening`. Server pages take `t` from `getI18n()`; client components (the uploader, library, intake panel, extraction assistant, review queue, sources panel, ask box, folder chooser, PDF view, prep invites, requests card, Rinse import, Foresight's ask box and line editor, the people map and network) take a `copy` prop that defaults to English. The helpers that build sentences from data (`provenanceLine`, `provenanceDetails`, `rinseLines`, `readsWith`, `readsWhat`, `categoryCell`, `scanLine`, `aiMissingReason`) take the catalog as an optional last argument. Still English: tag names and help on Engineering profiles (`TAG_LABELS`), `describeLookback`, the AI-unavailable and upload-problem messages (`ai-messages.ts`, `upload-rules.ts`), server-action messages, the question-and-answer guidance the extraction assistant sends to the model, and one non-copy literal (the `pactlab-manifest.json` file name in `rinse-import.tsx`).

## A pact's pack pages, part 1 (T-172h)
Startup equity SPV, Energy, Healthcare, Music rights (Catalog), E-commerce, Telecom, Multifamily syndication and Pharma read from `spv`, `energy`, `healthcare`, `catalog`, `ecommerce`, `telecom`, `syndication` and `pharma`. Server pages take `t` from `getI18n()`; sections that are separate components (the SPV round, claims, economics and scenarios) take the catalog slice as `c`. Sentences built from data (hold and window lines, PPA cliffs, decimals, claim lines) are `{placeholder}` templates, filled with `t.fill`, `t.plural` or `Slots`, so a translation can reorder them. Still English: domain labels (`ACCREDITATION_STATUS_LABELS`, `ENERGY_ITEM_REGISTRY`, `MUSIC_ITEM_REGISTRY`, `OFFERING_*` labels and units), strings from the API (guardrails, conventions, kind, flow, payer and stage labels), server-action messages, and the amount format (`formatAmount`, or the currency code before `grouped` on Telecom).

## Signed-out surfaces and the rest (T-172c)
Sign in (and an organization's own sign-in page), sign up, pact invitations, device and OAuth consent, the organization picker, not-found, an ended demo, the test checkout, the public listing pages (request form, confirmation, the seller's preview and the teaser) and the AI routing diagram read from `auth`, `publicListing` and `aiRouting`. Signed-out pages have no person, so `getI18n()` resolves the device's `pactlab_locale` cookie, then the organization default if any, then English; there is no `Accept-Language` step yet, so a first-time visitor sees English until they choose a language in Settings. Client components (`PasskeySignIn`, `RoutingFlow`) take a `copy` prop; the public form and teaser take `c` and default to English. `packages/ui` does not import the web catalog: `AppShell` takes `environmentNote`, `FileDrop` takes `copy` and `Breadcrumbs` takes `label` (the app passes `shell.nonProduction` and `common.fileDrop`; the breadcrumb label stays "Breadcrumb" for screen readers until a caller passes its own). Prose with a link, a bold name or a code span uses `{slot}` placeholders (`Slots`). Pillar text on the sign-in panel is an object keyed `rigor`, `view`, `sextant`, `security`, because the completeness test addresses strings by dotted path.
Still English: the brand promise and tagline (`PACTLAB_PROMISE`, `PACTLAB_TAGLINE`, which await the site's approved renderings), the routing graph's own labels (`routing-graph.ts`: job titles, flow names, role titles), the `TRUST_CHOICES` labels in `lib/device-label.ts` (the sign-in page reads the catalog's `login.trust` instead), organization role names on the picker, server-action messages, and the non-copy literals kept as named constants (currency and URL examples, the device-code and model-ID placeholders, the `/device` path, the `pnpm login:code` command, `PDF`, the `v` before a version).

## The no-literal check is final (T-172c)
`apps/web/lib/i18n/literals-baseline.json` is `{}`: every TSX file in the app and `packages/ui` must have no JSX text, string in JSX or read attribute (title, label, placeholder, aria-label, alt…) written inline. A new screen is written against `apps/web/messages`; a language added later needs a key in each of de, fr and ja or the catalog test fails.

## Switching languages
Settings → Language. The choice is stored on the person (`users.locale`, through `PUT /v1/me/locale`), so it follows them to every device, and on the device (`pactlab_locale` cookie) for signed-out pages; it applies on the next page and changes nothing else the API does. "Your organization's default" clears the person's choice. Owners and administrators set the organization default beside it (`PUT /v1/organization/locale`), which applies to members who have not chosen. Order: the person's stored language, the device's, the organization's, English; a language that is not offered is skipped. Both changes are in the audit log (`user.locale_set`, `organization.locale_set`).
- **A person sees the wrong language:** check their stored choice (`GET /v1/me` → `user.locale`) before the cookie: the stored one wins on every device.

## Emails (T-174, ADR 0067)
- **Where:** `apps/api/src/email-login/email-catalog.ts`, one typed catalog per language (`satisfies EmailCopy`, so a missing string fails typecheck). The branded layout (logo, colours, footer tagline and note) is shared; its words are in the catalog's `layout`.
- **Covered:** sign-in and sign-up codes, pact invitations, "act now" notification emails and the digest, in en, de, fr and ja. Other emails (listing interest, passkeys, demo invites, operator emails, contact verification) are English until they move.
- **Which language:** the first offered of the person's choice, the organization's default and the page the request came from (`resolveEmailLocale`); today only the sign-in and sign-up pages' language is sent (`locale` on the start request), since no language is stored on the person or organization yet (T-172b).
- **Review:** the German, French and Japanese emails are machine-made and need the same native review as the app; the tagline uses the site's renderings, which await Kumar's approval (`docs/runbooks/site-translations.md`).

## Generated documents (T-174c, ADR 0067 addendum)
- **Where:** `apps/api/src/document-copy/`: `document-copy.ts` (the `DocumentCopy` shape and the English source), `de.ts`, `fr.ts`, `ja.ts`. Covers the pact report, IC pack, executive report, term sheet and letter of intent. Adding a string to the English catalog fails typecheck until every language has it; `document-copy.test.ts` checks the key paths of every enumeration map.
- **Which language:** the pact's working language, else the organization's default, else English; the executive report follows the reader, else the organization. The report version records it (`captured.language`).
- **A sent or signed document never changes language.** A letter keeps the language it was sent in (its snapshot and stored PDF); a term sheet under e-signature is rendered in the language that reproduces its envelope's digest. Changing the pact's language affects only documents generated afterwards.
- **Japanese font:** Noto Sans JP, embedded and subset (`apps/api/assets/fonts/noto-sans-jp/README.md`). A "?" in a Japanese document means a character outside the font; in a German or French document, Japanese entries print as "?" because the Latin brand fonts carry no Japanese.
- **Review:** machine-made, like the app and emails; every translated document says it was translated from English. Native review of the letter of intent's wording matters most: it is a legal template.

## Turning a language on (T-173)
1. A native speaker completes that language's checklist above, in the PR or issue that records it (the layout sweep below is part of it).
2. Set `APP_OFFERED_LOCALES` for the web app, e.g. `en,de,fr` (see `.env.example`); English is always offered, unknown tags are ignored. It is read on each request, so a restart of the web service picks it up; no build.
3. To turn one off, remove it from the list. People who chose it fall back to their organization's default, then English (`resolveLocale` skips a language that is not offered); nothing stored is changed.

## Layout sweep (per language, part of its checklist)
Open these ten surfaces at 1,280 px and 390 px with the language set, and fix overflow by wording in the catalog or by layout tokens, never by shrinking fonts for one language: pact home, Findings, a finding, Valuation, Sources (import step), Documents, Engineering, Settings, Deals list, Operator console. German: long compounds in table headers and buttons (shorten the wording or allow the header to wrap). Japanese: no clipped phrases, no line breaks inside a term. French: punctuation spacing before `:` and `;` and longer button labels.
The sweep is done by a person against the running app and recorded in the checklist; the e2e smoke proves only that each language renders the pact home's section tabs.
