# Website (pactlab.ai)

Hosting: S3 + CloudFront (`infra/cdk/lib/site-stack.ts`, ADR 0003).
Publishing: `.github/workflows/site.yml`.

## Publish

1. Merge to `main` with changes under `apps/site/` (or run the `site`
   workflow manually).
2. Read the `diff` job's output: what changes in AWS.
3. Approve the `deploy` job in GitHub (Environment `site`).
4. The job prints the site URL. Check home, a product page, an industry page,
   `/product` (no slash) and a missing page (404).
5. Languages (T-171): `/locales.json` lists the published languages. Check
   `/de/` (or any published language) and that the language menu offers it.
   Writing, reviewing and publishing a language: `docs/runbooks/site-translations.md`.

## Prices come from the price book (T-214 item 5)

- Every site build reads the live price books before `next build` (`apps/site/scripts/price-books.ts`): from `SITE_PRICE_BOOKS_URL`, else `<SITE_APP_URL>/v1/public/pricing/books`. Pricing, its OfferCatalog structured data and the help chat's corpus quote those numbers; nothing on the site types a price (`apps/site/lib/price-books.test.ts` fails on one).
- **Order:** the app must serve `/v1/public/pricing/books` (any release after T-214a) before the site is published, or the build stops with "Could not read the live price books". Deploy the app first.
- A book published in Admin → Pricing reaches the site at its next publish.
- To build from the seeded books on purpose (no app reachable): `SITE_PRICE_BOOKS=seed`. The log says which it used.

## Connector status comes from the app (T-214j)

- Every site build reads which connectors are live before `next build` (`apps/site/scripts/connector-status.ts`): from `SITE_CONNECTOR_STATUS_URL`, else `<NEXT_PUBLIC_APP_URL>/v1/public/connectors/status`, into `apps/site/lib/connector-status.json`.
- The endpoint answers, per connector that waits on a key of Pactlab's, only whether that key is loaded (set and not `unset`), plus the Buildium switch. No values, secret names or ids. It is cached for five minutes and rate-limited per address; the signed-in app reads the same answer at `/v1/connectors/status`.
- A key loaded with `scripts/channel-key.sh` (or a connector key script) restarts the API, and the connector shows **Live** at the next site build, with no code change. Until then it shows **Coming soon**.
- If the app can't be reached, the build logs a warning and uses the static gate (everything waiting on a key shows "coming soon"). It never fails the build. To use the static gate on purpose: `SITE_CONNECTOR_STATUS=static`.
- A catalog entry with `hidden` (WhatsApp, deferred by Kumar 2026-11-27) never appears on the site or in the app's Collect step. Remove the flag to show it.

## Product screens (T-214h)

The site shows real app screens on synthetic data, never mocks, one set per language (en, de, fr, ja).

- **Retake them** when the product changes: `pnpm --filter @pactlab/site site:screens`. It runs the app walk on the e2e harness (`apps/e2e/site-screens/screens.capture.ts`: its own database, synthetic demo data, the fixture AI provider), framing each screen at 800 × 500 CSS px, twice the density, in every language, then encodes AVIF, WebP and PNG at 800 and 1600 px into `apps/site/public/screens/<locale>/` and writes `apps/site/lib/screens.manifest.json`. Commit both.
- **Faster runs:** with the e2e API and web app already up on their ports, `SCREENS_REUSE=1`; `SCREENS_ONLY=hotel,rinse` retakes only those steps (the rest of the folder stays); `pnpm --filter @pactlab/site site:screens:encode` re-encodes the last walk without taking anything.
- **A page uses a screen only once the walk has it**: `apps/site/lib/screens.test.ts` fails a page that names a screen missing in any language, a callout count that differs from the caption's, or a page over 600 KB of images at first load on a phone.
- **Not every screen is translated by the app:** the Rinse window is English only, so every language shows the English window; data on the screens is synthetic and English (names, finding titles).
- **The patterns** that frame them (screen + caption, diagrams, icon row, before/after, big number) are in `docs/ui-patterns.md`.

## Edge functions (T-171)

- **Moved pages (T-214b):** the viewer request answers a permanent 301 from an
  old address to where the page lives now, in every language, query kept:
  `/how-it-works` → `/product/`, `/trust` → `/security/`, `/pilot` → `/demo/`,
  `/about/vision` → `/about/` (and `/de/how-it-works` → `/de/product/`, …). The
  list is `MOVED_PAGES` in `apps/site/lib/redirects.ts`, published in
  `/locales.json` as `redirects`; `apps/site/lib/redirects.test.ts` runs the
  function on every old address. To move another page: add it there, update its
  links, publish. It takes effect with the next site and stack publish; an older
  build without the list moves nothing.
- **Viewer request** (`infra/cdk/functions/site-viewer-request.js`): a first
  visit to an entry page with no language prefix is sent (302) to the
  language chosen in the menu (cookie `pactlab_locale`, always wins) or,
  without one, to the visitor's market (CloudFront-Viewer-Country: DE/AT/CH →
  de, FR/BE → fr, JP → ja; everyone else stays on English). Then the
  directory index rewrite (`/product` → `/product/index.html`).
- **Viewer response** (`site-viewer-response.js`): sets `pactlab_country`
  for a day so the pilot request pre-fills the country.
- Their configuration comes from the export's `/locales.json` at synth; a
  language is routed to only once its native review is complete.
- A redirect loop or a wrong language: set `NATIVE_REVIEW.<locale>.complete`
  back to `false` and republish; the function stops routing to it.

## Roll back

Re-run the `site` workflow from an earlier commit (Actions → site → the run
for that commit → Re-run all jobs), and approve.

## Configuration (GitHub → Settings → Secrets and variables → Actions → Variables)

| Variable | Meaning |
|---|---|
| `AWS_ACCOUNT_ID` | 12-digit account hosting the site |
| `AWS_DEPLOY_ROLE_ARN` | Output `SiteDeployRoleArn` of `PactlabDeployAccess` |
| `SITE_APP_URL` | App origin for Log in / Sign up links (optional) |
| `SITE_CONTACT_EMAIL` | Address for "Request a pilot" (optional) |

## Accounts and region

- Site account: **PactLab Dev** (`379959319207`). The CLI reaches it from the
  management account's console login through `OrganizationAccountAccessRole`:
  `aws login --profile pactlab-mgmt` (choose the Management Account session),
  then use `--profile pactlab-dev`.
- Region: **us-east-2**. The organization's guardrail (SCP
  `AdvancedModeRegionRestrictionSecurityControlPolicy`) allows CloudFormation
  only there; us-east-1 is limited to global services (IAM, CloudFront, ACM).

## One-time bootstrap (operator)

```bash
aws login --profile pactlab-mgmt --region us-east-2
aws sts get-caller-identity --profile pactlab-dev
pnpm --filter @pactlab/cdk exec cdk bootstrap aws://<account>/us-east-2 --profile pactlab-dev
pnpm --filter @pactlab/cdk exec cdk diff PactlabDeployAccess --profile pactlab-dev -c pactlab:site:account=<account>
pnpm --filter @pactlab/cdk exec cdk deploy PactlabDeployAccess --profile pactlab-dev -c pactlab:site:account=<account>
```

Then create GitHub Environments `site-diff` (no reviewers) and `site`
(required reviewer, `main` only) and set the variables above.

## Custom domain (DNS at Namecheap)

1. Request the certificate in **us-east-1** (CloudFront requires it there;
   the guardrail allows ACM but not CloudFormation in that region):
   ```bash
   aws acm request-certificate --profile pactlab-dev --region us-east-1 \
     --domain-name pactlab.ai --subject-alternative-names www.pactlab.ai \
     --validation-method DNS
   aws acm describe-certificate --profile pactlab-dev --region us-east-1 \
     --certificate-arn <arn> --query 'Certificate.DomainValidationOptions[].ResourceRecord'
   ```
2. Namecheap → Domain List → pactlab.ai → **Advanced DNS** → add each
   validation record as a **CNAME** (host = name without `.pactlab.ai.`).
   Leave the Google Workspace **MX** records alone.
3. When the certificate is `ISSUED`, set
   `domain: { name: 'pactlab.ai', certificateArn: '<arn>' }` in
   `infra/cdk/config/site.ts` and publish.
4. Namecheap: **ALIAS** record `@` → the CloudFront domain, and **CNAME**
   `www` → the CloudFront domain.
