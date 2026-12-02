# Billing and promo codes (T-087, ADR 0025)

Stripe is the source of truth for money. Pactlab mirrors it to decide whether a pact can start. Card details never reach Pactlab: Checkout and the Customer Portal are hosted by Stripe.

## Team and Firm plans in the price book (T-215)
- **Where:** each price book version carries its plans (`price_book_plans`): percent off the fixed fee, percent off the size fee, included pacts and the prepaid amount, in the book's currency. `GET /v1/pricing/books/:market` and the public books return them; the site reads them at build time.
- **Changing them:** draft a new version of the market's book from the console or `POST /v1/admin/pricing/books/drafts` with `plans` in the book; publish. A published version's plans never change (`VERSION_PUBLISHED`), and a `PUT` of a draft replaces its plans (omit them to remove the plans).
- **Confirm after the migration:** `20270219000000_price_book_plans` set the standard terms on every market's live version (the prepayment = the commitment × the book's discounted fixed fee). Check each market's figures in the console and publish a corrected version where needed.
- **The arithmetic** (`packages/domain/src/pricing/plans.ts`): a plan quote itemizes the discount as its own line; `drawPlanCredit` draws a pact's plan fee from the balance and bills the rest at the plan rate, never less.

## How it works
- **Plans:** the price book is the `billing_plans` table, seeded with ADR 0025's prices.
  - **Self-serve:** Pact, Team and Venture Raise.
  - **On request:** Firm and Sell-side (an operator comps or arranges these).
  - **Re-priced (T-215, ADR 0025 addendum):** Team and Firm are now a discount on the per-pact formula, set in each market's price book (Team 20% off every pact, 10-pact commitment prepaid as credit, US $40,000; Firm 30% off, 30 pacts, US $105,000). The `billing_plans` rows for TEAM_ANNUAL, TEAM_MONTHLY and FIRM still hold ADR 0025's old prices and are not sold until T-215b moves Team and Firm onto the book (the credit balance, its draws and expiry, and Stripe prices from the book). Do not sell the old Team price meanwhile; arrange a Team or Firm customer by hand (a comped allowance or credits) and record the plan terms from the book.
- **Starting a pact** is paid for, in order, by:
  1. **Pilot:** the organization's `pilotMode` flag; always free;
  2. **Subscription allowance:** Team is 10 per period;
  3. **A prepaid credit:** bought, comped, or from a promo code. A credit limited to certain packs only pays for those packs.
- **When payment is required:** with nothing left, the pact isn't created and the person is pointed to Settings → Billing.
- **`BILLING_ENFORCEMENT=off`** (the default): nothing is gated; purchases and credits still count.
- **Past due or canceled:** existing pacts stay open; only new pacts are blocked. While past due, owners and admins see a banner on every page with a link to Settings → Billing.
- **Live period:** each pact is live for 12 months (6 for a sale), from `deals.live_until`. After that it is read-only (T-087b):
  - **Reads keep working:** every page, the report, exports and the MCP read tools.
  - **Writes are refused:** every change to the pact answers 422 `PACT_READ_ONLY`, audited as `deal.write_after_live_period` (`mcp.write_after_live_period` for an MCP suggestion). One global guard (`apps/api/src/deals/live-period.ts`) checks every non-read request whose route names a `:dealId`.
  - **Still open:** deleting the pact, revoking an invitation and the regulatory export (`@AllowedAfterLivePeriod()`).
  - **What people see:** "This pact's live period ended on …" under the pact's header.
  - **A pact without `live_until`** (started before billing) never expires. Reopening an expired pact will be a purchase option later.
- **Webhook:** `POST /v1/webhooks/stripe`.
  - The signature is checked over the raw body.
  - Every handler is idempotent, so Stripe's retries change nothing.
  - Access is never granted from a browser redirect.

## Promo codes (Admin → Promo codes)
- **Free pacts:** N credits, optionally only for some packs.
- **Discount:** percent or amount off; once, for N months, or forever; optionally only on some plans. Creating one also creates the matching Stripe coupon and promotion code.
- **Limits on every code:**
  - optional start and end dates and a maximum number of redemptions;
  - at most one use per organization;
  - "skips approval" (the default): a new sign-up with the code is ACTIVE at once, with no approval queue.
- **Where people enter codes:** on the sign-up form, or in Settings → Billing → "Have a promo code?". A discount applies at that organization's next checkout.
- **Guessing:** wrong codes are limited to 20 an hour per address.
- **To stop a code:** Admin → Promo codes → Deactivate.

## Per-deal price books and pact promos (T-177a, T-177b, ADR 0061)
Operators use **Admin → Pricing** (T-177b); the same calls are under `/v1/admin/pricing` for scripts.
- **Change a price in the console:** pick the market, **Start a draft from vN**, edit the figures (clear a band's basis points to remove it; the last band's "up to" stays empty), **Save and preview** to see $10M–$500M (or the same in that market's currency) quoted against the draft and the live version side by side, then **Publish** (blank effective time is now; a later time schedules it). The version history shows who drafted and published each version, when, and what changed from the version it was drafted from. Publishing needs a sign-in within 8 hours.
- **A first book for a market:** with no book yet, **Suggest a draft** converts another market's live version at a rate you state (kept with the version) and rounds it in that currency; edit it to the local figures (`docs/pricing-research.md`, local market books) before publishing.
- **Pact promos in the console:** **Pricing → Promo codes for pacts** lists each code's effect, markets, scope, window, caps and uses by market, creates codes (any organization or pilots only; named-organization codes still go through the API), and pauses, resumes or expires them.
- **Markets (T-195):** a book is keyed by market, not currency: US, UK (`GB`), Germany (`DE`), France (`FR`), Japan (`JP`), India (`IN`), Canada (`CA`) and Australia (`AU`). Germany and France both price in euros and hold different books. US v1 is seeded from T-177 ($5,000 fixed; 5, 2 and 1 bps; $50,000 cap; $5,000 pilot); the other seven are seeded as v1 from the local market research approved 2026-11-28 (`docs/pricing-research.md`), shown in their history as "Seeded from the local market price research", and edited like any other version. A quote names its market (`market: 'FR'`); a currency alone selects the one market it names, so a euro quote without a market is refused with 422 `MARKET_REQUIRED`. Promo codes are still scoped by currency.
- **Change a price:** `POST /v1/admin/pricing/books/drafts` with `fromVersionId` (or `suggest` to start a new market from a converted book, rate and date kept), edit it with `PUT …/drafts/:id`, compare with `POST …/drafts/:id/preview`, then `POST …/drafts/:id/publish` (now, or a later `effectiveFrom`; never earlier). A published version never changes: an edit answers 422 `VERSION_PUBLISHED`. Fresh quotes use the new version from its effective time, with no deploy.
- **Quotes:** owners and admins quote with `POST /v1/pricing/quotes`; a quote keeps its version's price for 30 days and re-shows from its stored lines (`GET /v1/pricing/quotes/:id`).
- **Pact promos** (`/v1/admin/pricing/promos`): percent off the total or the fixed fee, an amount off, the variable waived, or a pilot flat price; markets (empty is global; an amount is valid only in its own currency), a window, a total cap and a per-organization cap, stackable or not, any organization, pilots only or named organizations. Pause, resume or expire with `PATCH …/promos/:id`; the effect is frozen once a code has been used. A use is counted when the pact is bought (`…/promos/:id/redemptions`, by market). Codes share one namespace with the organization promo codes above.
- **Checkout from a quote (T-177c):** owners and admins quote for the pact they are buying (`dealId`), then `POST /v1/pricing/quotes/:id/checkout` opens Stripe Checkout with the quote's own lines as `price_data` items in its currency (the fixed fee, one line per band, or one capped variable line), and the applied discount as a single-use coupon for exactly its amount. Amounts go to Stripe at the currency's minor unit (whole yen). Stripe's verified `checkout.session.completed` consumes the quote against its pact, which counts its promo use; it grants no plan credit. Refused: `QUOTE_NEEDS_PACT`, `QUOTE_EXPIRED`, `QUOTE_NOT_OPEN`. A partner code on the quote tags the customer (T-093); the partner's first-year discount and a promo compete, the single better one applies (both stay on the quote's lines), and commission accrues on what Stripe collected. If a paid quote cannot be consumed (its promo's last use went while the buyer paid), the API logs `paid quote not consumed` with the quote id: Stripe has the money, so settle it by hand.
- **Refunds of a quote's payment:** a full `charge.refunded` reverses the partner commission (T-093), marks the quote VOIDED and voids its promo redemption, so the code can be used again under its caps and no longer counts in its uses or revenue forgone. The pact keeps its live period (T-087b). A partial refund reverses that part of the commission and voids nothing.
- **Audit events:** `pricing.book_drafted`, `pricing.book_draft_updated`, `pricing.book_draft_discarded`, `pricing.book_published`, `pricing.promo_created`, `pricing.promo_updated`, `pricing.promo_paused`, `pricing.promo_resumed`, `pricing.promo_expired` (under the operator's organization), `pricing.quote_created`, `pricing.quote_consumed`, `pricing.quote_voided` and `pricing.promo_redemption_voided` (under the buyer's). Each promo change is also kept field by field in `pricing_promo_changes`.

## Support
- **Give a free pact:** Admin → Organizations → Comp a pact (audited as `billing.credit_comped`).
- **A payment didn't show up:** Admin → Organizations → Resync, which re-reads the subscription from Stripe. Check the Stripe dashboard's webhook log for failed deliveries.
- **Refunds:** done in the Stripe dashboard. When a one-time purchase is refunded in full, the `charge.refunded` webhook voids its credit if it is unused (`billing.credit_voided`). A partial refund leaves the credit. If the credit had already paid for a pact, the pact keeps its live period and the refund is audited as `billing.refund_after_use`; decide with the customer whether to end that pact early.
  - Purchases made before T-087b don't record their payment intent, so their refunds void nothing. If one is unused, ask engineering to void it.
- **Nightly reconcile:** on stage and live, `src/ops/billing-reconcile.ts` re-mirrors every subscription from Stripe at 07:15 UTC (EventBridge rule `BillingReconcileNightly`). It runs on its own task, `BillingReconcileTaskDefinition` in the stack outputs, with the schema owner's credentials and Stripe's keys. Its output is in the app log group, stream `reconcile/`.
  - **A night it cannot read a subscription,** the task exits 1 and says how many it missed. Check the Stripe dashboard, then run it again by hand.
  - **Stage** pauses when idle (ADR 0063), so a night when it is asleep fails; it catches up on the next awake night.
  - **To run it by hand**, start the reconcile task definition in the cluster with the app subnets and security group (`aws ecs run-task --cluster <ClusterName> --task-definition <BillingReconcileTaskDefinition> --launch-type FARGATE --network-configuration …`, values from the stack outputs). `scripts/ops-task.sh` uses the migrate task, which has no Stripe keys, so there it only reports that Stripe isn't configured.
- **Audit events:** `billing.checkout_started`, `billing.credit_granted`, `billing.credit_consumed`, `billing.credit_comped`, `billing.credit_voided`, `billing.refund_after_use`, `billing.status_changed`, `deal.write_after_live_period`, `promo.created`, `promo.deactivated`, `promo.redeemed`, `promo.rejected`.

## Local and test runs
With no Stripe keys, checkout goes to `/billing/fixture-checkout`, a stand-in that is never used in production. "Pay (test)" sends the same signed events Stripe would.

## Stage with Stripe test mode
1. In the Stripe dashboard, in **test mode**, create the products and prices from ADR 0025.
2. Put the test keys in the environment's secret `pactlab/stage/billing/stripe`. It is a JSON secret that starts with both fields `unset`, which means no Stripe:
   `aws secretsmanager put-secret-value --secret-id pactlab/stage/billing/stripe --secret-string '{"secretKey":"sk_test_…","webhookSecret":"whsec_…"}'`.
   Then restart the API (`aws ecs update-service --cluster <ClusterName> --service <ApiServiceName> --force-new-deployment`); secrets are read when a task starts.
3. Add a webhook endpoint at `https://<stage>/v1/webhooks/stripe` for these events:
   - `checkout.session.completed`
   - `invoice.paid`
   - `invoice.payment_failed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `charge.refunded`
4. Run `scripts/ops-task.sh stage src/ops/billing-plans.ts set PACT price_…` for each plan, then `… list` to check.
5. Buy a pact with card 4242 4242 4242 4242, confirm the credit appears, and open Manage billing.

## Go-live checklist (Kumar)
1. A legal entity, its EIN, and a business bank account.
2. The Stripe account activated, with live-mode products and prices created. Per-pact prices are no longer an open question: they are the price book's values (`docs/pricing-research.md` §6; ADR 0025 addendum T-177), one book per launch currency, each confirmed by Kumar in the console before its market goes live.
3. Live keys in `pactlab/prod/billing/stripe`, and the live webhook endpoint registered with the events above.
4. `billing-plans.ts set` run for every plan on live.
5. The tax setting decided with a CPA (`STRIPE_AUTOMATIC_TAX`); VAT numbers are collected at checkout either way.
6. Terms, Privacy and DPA pages published.
7. A low-value live charge made, then refunded.
8. Existing customers marked pilot in Admin, or given credits.
9. `BILLING_ENFORCEMENT=on`.
10. Live sign-up approval switched off: `signupRequiresApproval: false` in `infra/cdk/config/prod.ts`.
