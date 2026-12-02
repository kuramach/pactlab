# Marketing: guide requests, nurture email and the audience pages (T-088)

Everything is built and **switched off** (Kumar, 2026-11-29: "build it and not start the marketing"). Turning it on is configuration, in the order at the end of this page. Design: [ADR 0077](../adr/0077-marketing-leads-and-nurture.md). The weekly routine that uses it: [docs/growth/ops.md](../growth/ops.md).

## What exists

| Piece | Where | Off means |
|---|---|---|
| Audience pages `/for/pe-firms`, `/for/corp-dev`, `/for/founders` | `apps/site/app/(en)/for/[slug]`, copy in `apps/site/lib/segments.ts` | Built and reachable by direct URL for review; `noindex`; not in navigation, sitemap or `llms.txt` |
| Three guides (PDF) | Built from `packages/domain/src/marketing` by `pnpm --filter @pactlab/site magnets` (every site build) into `public/downloads/` | Still built; linked only from the confirmation email and page |
| Guide form | `apps/site/components/guide-form.tsx` → the app's `/guides/request` → `POST /v1/leads` | The page says the guide is not open yet; the API answers 503 `MARKETING_OFF` |
| Confirmation and download | Email `leadConfirm`; the app's `/guides/confirm/<token>` (a button, then the download and "Run a pact") | — |
| Nurture series (3 × 5 emails) | `apps/api/src/leads/nurture.ts`; trigger map in [docs/growth/nurture.md](../growth/nurture.md) | Never sent without `MARKETING_POSTAL_ADDRESS` |
| Unsubscribe | The app's `/guides/unsubscribe/<token>`; RFC 8058 one-click `POST /v1/leads/unsubscribe/<token>` | Always works |
| Admin → Leads | Counts by audience, guide and step; **Export confirmed leads (CSV)**, audited as `operator.leads_exported` | Shows both switches as off |

## The switches

| Variable | Read by | Values | Effect |
|---|---|---|---|
| `MARKETING_ENABLED` | API (task environment, from `service.marketing.enabled` in `infra/cdk/config/<env>.ts`) | `on` / `off` (default) | Guide requests are taken |
| `MARKETING_POSTAL_ADDRESS` | API (`service.marketing.postalAddress`) | One line, 10–300 characters | Nurture email may be sent; it is printed in every one (CAN-SPAM) |
| `SITE_ORIGIN` | API | URL; defaults to the site beside the app (`app.<host>` → `<host>`) | Where download and "Run a pact" links point |
| `MARKETING_ENABLED` | Site build | `on` / `off` (default) | The form is shown (needs `NEXT_PUBLIC_APP_URL` too) |
| `SITE_MARKETING_PAGES` | Site build | `on` / `off` (default) | The audience pages are published |

An unknown value stops the API at startup (`apps/api/src/leads/marketing-config.ts`) and fails the site build (`apps/site/lib/config.ts`). Until `packages/config` lists the API's two, they are read directly, like `SUPPORT_TEAM_EMAIL`, and are not in `.env.example`; locally, put them in your `.env` by hand.

## Everyday checks

- **Did a lead come in?** Admin → Leads: *Requested* and *Confirmed* by audience.
- **Is nurture running?** Admin → Leads shows *Nurture email: on*, and *Emails sent* moves over the days. The API logs `nurture email failed` (by error class only) when a send fails; the lead stays due and is retried after its 10-minute lease.
- **Someone asks to be removed by reply.** Find nothing by address in the console (it shows none): use the unsubscribe link from their email, or as the schema owner `SELECT app_lead_unsubscribe(encode(sha256(convert_to('<token>', 'UTF8')), 'hex'))` with the token from their link. Their address is blanked at once.
- **A complaint or bounce** is on the do-not-send list (ADR 0032): the sweep stops that lead's series without sending.
- **Data requests:** a lead's address is kept until 12 months after the last email, or until unsubscribe; unconfirmed requests go after 7 days. The CSV export is personal data: import it into the pipeline table and delete the file.

## Book a demo requests (T-214g)

Not marketing, and **always on**: the site's `/demo` page (every language) posts to the app's `/demo/request` → `POST /v1/demo-requests`. Every main button on the site opens it; no button opens an email app.

- **Where they arrive:** an email to `SUPPORT_TEAM_EMAIL` (else `OPERATOR_EMAIL`), subject `Demo request: <company>`, and Admin → Leads → *Book a demo requests*, newest first. Reply from your own mailbox; Pactlab sends the visitor nothing.
- **"Not emailed" in the console:** no team address is set, or the send failed (the API logs `demo_request.email_failed` by error class). The request is stored either way; reply from the console.
- **The site has no app address** (`NEXT_PUBLIC_APP_URL` unset): `/demo` shows "The form opens here soon" with the `NEXT_PUBLIC_CONTACT_EMAIL` link instead.
- **Spam:** a hidden honeypot field and rate limits (5 a client address an hour, 3 an address a day); the visitor always sees "received". No captcha.
- **Data requests:** a request holds only what the form asks for and is deleted 12 months after it arrives (on the next submission's housekeeping). To delete one sooner, as the schema owner: `DELETE FROM demo_requests WHERE email = '<address>'`.

## Turning marketing on

Do these in order; each step has its check. Stop at any step to keep the rest off.

1. **Review the pages and guides.** Open `https://pactlab.ai/for/pe-firms/`, `/for/corp-dev/` and `/for/founders/` (they are live but unlisted), and the three PDFs at `/downloads/pre-diligence-screening-checklist.pdf`, `/downloads/post-close-asset-preservation-guide.pdf`, `/downloads/raise-readiness-checklist.pdf`.
   *Check:* each page shows "Run a pact" and "See pricing", and says its guide is not open yet. View source shows `<meta name="robots" content="noindex, nofollow">`.
2. **Get SES out of the sandbox** (Kumar): SES console → Account dashboard → **Request production access** for the live account, use case "transactional and opt-in marketing email, double opt-in, one-click unsubscribe".
   *Check:* the SES account dashboard shows *Production access*; a test request to a non-verified address of your own arrives.
3. **Set the postal address** (Kumar provides it): in `infra/cdk/config/prod.ts`, under `service`, add `marketing: { enabled: false, postalAddress: '<street, city, state, ZIP, country>' }`; deploy.
   *Check:* the API starts (an invalid address stops it, so a running API means it was accepted); Admin → Leads still shows *Guide requests: off*.
4. **Open guide requests on the API:** set `marketing.enabled: true` in the same config; deploy.
   *Check:* Admin → Leads shows *Guide requests: on* and *Nurture email: on*.
5. **Show the form on the site.** The site workflow (`.github/workflows/site.yml`) passes repository variables into the build; add `MARKETING_ENABLED: ${{ vars.SITE_MARKETING_ENABLED }}` to its `env` (a one-line change, not yet made: it is outside T-088's paths), set the variable `SITE_MARKETING_ENABLED=on`, and run the site workflow.
   *Check:* on `/for/founders/`, ask for the guide with your own address: the confirmation arrives, **Confirm and download** gives the PDF and "Run a pact", and within 10 minutes the first nurture email arrives with the postal address, an unsubscribe link, and (in Gmail, "Unsubscribe" beside the sender) the one-click header. Unsubscribe; Admin → Leads counts one *Unsubscribed*.
6. **Publish the pages:** as step 5, add `SITE_MARKETING_PAGES: ${{ vars.SITE_MARKETING_PAGES }}` to the workflow's `env`, set `SITE_MARKETING_PAGES=on`, run the site workflow.
   *Check:* the three pages are in `https://pactlab.ai/sitemap.xml` and `https://pactlab.ai/llms.txt`, listed in the footer, and no longer carry `noindex`.
7. **Start the routine:** [docs/growth/ops.md](../growth/ops.md), week 1 of [docs/growth/calendar.md](../growth/calendar.md).

**Turning it off again:** step 6 off (unpublish), step 5 off (no form), `marketing.enabled: false` (no new leads and nurture pauses; confirmations, downloads and unsubscribes still work), remove `postalAddress` (nurture stops at the next sweep). Nothing is deleted; retention keeps running.
