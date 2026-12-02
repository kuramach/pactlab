# ADR 0077: Marketing leads and nurture, in the Pactlab API with SES, built switched off (T-088)

**Status:** accepted (Kumar, 2026-11-14: leads go to the Pactlab API and SES, no third-party email tool; 2026-11-29: build it, do not start the marketing).

## Context
- T-088 markets Pactlab to private equity firms, corporate development teams and founders on about 2–3 hours of Kumar's time a week. The website offers each audience a guide (a lead magnet) behind an email form, followed by a short nurture series.
- The people who ask for a guide are not tenants: they belong to no organization, so the tenant RLS model (organization and deal on every row) does not fit them.
- US commercial email law (CAN-SPAM) requires every marketing email to carry a physical postal address and a working opt-out. Gmail and Yahoo's bulk-sender rules ask for one-click unsubscribe (RFC 8058: `List-Unsubscribe` and `List-Unsubscribe-Post`).
- SES is already the sender (sign-in codes, invitations), with a do-not-send list fed by bounce and complaint events (ADR 0032). The account is still in the SES sandbox.

## Decision
1. **One table outside tenancy.** `marketing_leads` (migration `20270208000000_marketing_leads`, expand-only, re-runnable) holds one row per address, keyed by a keyed hash of the address. FORCE RLS with no policy for the runtime role: signed-out visitors and the sweep reach it only through `app_lead_*` SECURITY DEFINER functions owned by `pactlab_public` (the listing-request pattern, ADR 0020); operators read counts and the export through `app_ops_leads_*` owned by `pactlab_ops`. A second table, `marketing_lead_filings`, keeps hashed requests for a day for the rate limits (5 per client address an hour, 3 per email address a day).
2. **Double opt-in.** The only email sent before consent is the confirmation, whose link is also the download. The link opens a page with a button (mail scanners cannot confirm by opening it); it works for 7 days and may be opened again in that time. Nurture starts only at the first confirmation, and only if sending is on at that moment, so turning nurture on later never mails a backlog.
3. **Unsubscribe is immediate and permanent.** The token is an HMAC of the lead's id (never stored; only its SHA-256 is), so every email can carry it. Unsubscribing (the page, or RFC 8058 one-click POST to `/v1/leads/unsubscribe/:token`) blanks the address and name at once; the hash stays as suppression, so asking for a guide again sends that guide but never restarts the series.
4. **Retention.** Unconfirmed leads are deleted after 7 days; a confirmed lead's address is blanked 12 months after the last email (or the confirmation, if none was sent). Housekeeping runs on every request and every sweep.
5. **The sweep runs in the API.** `NurtureSweep` runs every 10 minutes in each API task: it claims due leads with a lease (`FOR UPDATE SKIP LOCKED`), checks the do-not-send list, sends through the branded sender, and advances the step only after the send. The spacing between emails (0, 3, 7, 12, 18 days) is kept even after a pause: the next email is due a full gap after the previous one was sent. No worker, queue or CDK change is needed.
6. **Three switches, all off.**
   - `MARKETING_ENABLED=on` (API and site build) takes guide requests; otherwise the API answers 503 `MARKETING_OFF` and the site shows no form.
   - `MARKETING_POSTAL_ADDRESS` (API) is required for any nurture email; without it, confirmation and download still work and the confirmation email does not promise a series.
   - `SITE_MARKETING_PAGES=on` (site build) publishes the three audience pages: navigation, sitemap, llms.txt and indexing. Unset, they build, open by direct URL and carry `noindex`.
   The API reads its two from the environment directly and validates them at startup (as `SUPPORT_TEAM_EMAIL`), until `packages/config` lists them; CDK sets `MARKETING_ENABLED=off` and `SITE_ORIGIN` per environment and a postal address only when the environment config names one.
7. **Copy is code.** The guides are built from product rules in `@pactlab/domain` (`marketing/`), rendered to PDF at site build (`pdf-lib`, already in the repo), and posture-tested with the site's banned-claims rules; the nurture copy is typed data in `apps/api/src/leads/nurture.ts`. No customer, logo, result or statistic appears in either.

## Consequences
- Turning marketing on is configuration only (docs/runbooks/marketing.md, "Turning marketing on"), but SES must first leave the sandbox, which is Kumar's request to AWS.
- Operators see counts in Admin → Leads and can export confirmed leads as CSV (audited as `operator.leads_exported`) for the pipeline table; the export holds addresses, so it is handled like any personal-data export.
- Rollback: drop the `app_lead_*` and `app_ops_leads_*` functions, then both tables; switching `MARKETING_ENABLED` off stops new leads at once, and unsetting the postal address stops nurture at the next sweep.

## Alternatives considered
- **A third-party email tool** (Mailchimp, ConvertKit and similar): rejected by Kumar (2026-11-14), a new vendor holding personal data, a cost, and a second suppression list.
- **Single opt-in**: rejected; the confirmation step is what keeps the list clean and the sender's reputation shared with sign-in codes safe.

## Amendment (T-214b, 2026-12-01): the audience pages are published

Kumar approved the site review (T-214, item 22). The three `/for/…` pages are published with the site's navigation: in the footer, the sitemap and `llms.txt`, and indexed. The `SITE_MARKETING_PAGES` switch (decision 6) is removed. `MARKETING_ENABLED` and `MARKETING_POSTAL_ADDRESS` are unchanged: until they are on, the pages say the guide is not open yet and no email is collected.

## Addendum (T-214g, 2026-12-01): the Book a demo form

Kumar approved the site review's item 21 ("Do everything in site review"): every "Request a pilot" was a `mailto:` link, which opens nothing on many locked-down laptops and phones. The site now has one Book a demo form.

- **Same shape as guide requests, a separate store.** `demo_requests` and `demo_request_filings` (migration `20270218000000_demo_requests`, expand-only): no organization, FORCE RLS with no runtime policy, reached only through `app_demo_request_*` (owned by `pactlab_public`) and `app_ops_demo_requests_page` (owned by `pactlab_ops`). Not a lead: a demo request carries no consent to marketing and never starts nurture.
- **Only what the form asks for** (data minimization): work email, name, company, buying / selling / advising, an industry slug from the site's list, an optional note (1,000 characters), and the page's language. Plus keyed hashes of the address and the client address for the rate limits (5 a client address an hour, 3 an address a day; the filings kept a day). Deleted 12 months after the request. The privacy page says so.
- **Spam:** a hidden honeypot field; no third-party captcha (none approved). Every answer is the same `202 RECEIVED`, stored, rate limited or caught, so the form reveals nothing.
- **Always on,** unlike guide requests: asking to be contacted is not marketing, so there is no `MARKETING_ENABLED` switch. `POST /v1/demo-requests` is public; the site posts to the app's `/demo/request` (the site's CSP allows only its own origin), which forwards the client address and sends the visitor back to `/demo?sent=…#book`.
- **Pactlab is told** by email to the team address (`SUPPORT_TEAM_EMAIL`, else `OPERATOR_EMAIL`, the help chat's hand-off address) and in the operator console (Admin → Leads, newest first, paged, operators only). A failed send leaves the request stored and marked "not emailed" there. The visitor is sent nothing: the address is unconfirmed, and emailing it would let the form send mail to anyone.
- **Rollback:** drop the four functions, then both tables. Removing the `/demo` page sends the buttons nowhere; restore `contactHref` on them.
