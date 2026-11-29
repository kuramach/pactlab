# ADR 0025: Pricing and packaging (T-087)

**Status:** accepted (Kumar, 2026-11-09)

## Context
Live keeps manual organization approval until Pactlab can charge (2026-11-05). T-087 designed the billing engine, with prices as data, and left the numbers to Kumar. A competitor review on 2026-11-09 (sources below) found:
- **AI research tools** sell per seat (Hebbia about $10k per seat per year, Rogo about $3.3k; estimates).
- **Deal-management tools** sell flat or by module (DealRoom $1–3k a month with unlimited users, published; Midaxo median about $52k a year, estimate).
- **Data rooms** sell per page or per project (Firmex about $5–10k per 3-month project; Datasite and Intralinks often above $50k per deal).
- **Per-deal AI diligence** is emerging (Keye about $5–15k per active diligence, estimate).
- **Sellers** pay $75–200 a month to list (BizBuySell), or nothing (Axial).
- **Founders** pay $59–300 a month (Visible, DocSend).
- **Buyers already spend** $25–50k on a QoE report and $150–400k in third-party diligence on a lower-mid-market deal.
- **Pactlab's own AI cost** is about $3.5–10.5 per pact (spec §AI cost planning).

## Decision
Per-deal pricing is the core unit, with subscriptions for repeat buyers. Every plan has unlimited users. Counterparty guests are always free.

| Plan | Price (USD) | Includes | At launch |
|---|---|---|---|
| **Pact** | $2,500 one-time | One buyer pact, every module, live for 12 months, then read-only forever | Yes |
| **Team** | $18,000 a year (shown as $1,500 a month), or $1,800 monthly | 10 pacts a year; extra pacts $1,500 each | Yes |
| **Venture Raise** | $99 a month, $990 a year, or $500 per round; the readiness screen is free | Founder-side pact | Yes |
| **Firm** | $42,000 a year (shown as $3,500 a month) | 30 pacts a year; extra $1,500 each; company SSO; `mcp:confidential`; DocuSign; invoice billing; priority support | In the price book, offered on request |
| **Sell-side** | $1,500 per sale | Seller-led pact with teaser, bidders, Q&A and close; live for 6 months | In the price book, offered on request |
| **Enterprise** | custom | | Sales-led |
| **Pilot** (`pilotMode`) and counterparty guests | free | | Yes |

- **One pact price for every pack** at launch. Complex packs may get their own price-book row later.
- **After the live period** (12 months for Pact, 6 for Sell-side), a pact becomes read-only, never deleted. A customer's diligence record is never held hostage. A further fee may reopen it.
- **Annual billing** gets two months free; Team's monthly option is priced to reflect that.
- **Design partners** move to Team at 50% off for their first year (a Stripe coupon), or stay on pilot while their pilot agreement runs.
- **MCP:** read access (`mcp:read`) comes with every paid plan; `mcp:confidential`, company SSO and DocuSign come with Firm.
- **Prices are data:** price-book rows hold Stripe price ids and display copy, never literals in code. Changing a price is a price-book change, not a release.
- **Currency:** prices are in USD. Stripe presents local currency where enabled (GBP for UK customers). Business customers only: UK and EU customers account for VAT under the reverse charge, and their VAT number is collected at checkout. The US sales-tax setting (Stripe Tax) is decided with a CPA before go-live.

## Consequences
- **Build:** T-087 builds this in Stripe test mode. Going live needs a legal entity, an EIN, a business bank account, an activated Stripe account, Terms, Privacy and DPA pages, and the tax setting. Then live sign-up approval is switched off.
- **Review:** prices get a review after the first 10 paying customers, feeding into T-088's go-to-market work.

## Sources (2026-11-09)
- **Deal management:** DealRoom pricing (Capterra, datarooms.co).
- **Data rooms:** Ansarada pricing guide; Papermark and Peony data-room cost guides.
- **AI research and diligence:** Hebbia and Rogo estimates (insearch.ai, investables.ai); AI due-diligence tools 2026 (CT Acquisitions; Devaland).
- **Enterprise M&A platforms:** Midaxo and DealCloud alternatives (corpdev.ai).
- **Deal data:** PitchBook pricing (investordatarooms).
- **Sellers:** BizBuySell fees (Baton); Axial pricing (raises.com).
- **Founders:** DocSend pricing (Peony); Visible pricing.
- **Diligence spend:** QoE report cost (Bedrock); buy-side diligence cost (Papermark).

## Addendum: the engine (T-087 build, 2026-11-09)
- **Mirror:** Stripe is the source of truth. Pactlab mirrors it in `billing_accounts`, `pact_credits` and `stripe_events`.
- **Access:** those tables, plus `billing_plans`, `promo_codes` and `promo_redemptions`, are reached only through SECURITY DEFINER functions owned by a no-login role, `pactlab_billing`, the same pattern as sign-in state.
- **Paying for a pact** happens in the pact's own transaction (`app_billing_consume`). An unpaid pact is never created, and two requests can never spend the same credit.
- **Rollout:** `BILLING_ENFORCEMENT` (default off) gates creation, so the engine ships dark on live.
- **Webhooks:** verified with Stripe's signature over the raw body, and idempotent. A purchase credit is unique per Stripe event, and a period resets usage only when its start date changes.
- **Promo codes** (Kumar, 2026-11-09) are created by operators in Admin:
  - free pacts (optionally for some packs) or a discount (mirrored to a Stripe coupon and promotion code);
  - a validity window, a maximum number of redemptions, once per organization;
  - "skips sign-up approval" by default;
  - checks are rate-limited per address.
- **Provider adapters:** `StripeBillingProvider` and `FixtureBillingProvider`. The fixture signs events with Stripe's own scheme. Production without keys uses an unconfigured provider that refuses everything.
- **Runbook:** `docs/runbooks/billing.md`, including the go-live checklist.

## Addendum: per-deal pricing is a fixed fee plus a size variable (T-177, Kumar, 2026-11-26)
- **Supersedes** the single $2,500 Pact price and the "one pact price for every pack" line above, and the research guardrail against pricing as a percentage of deal value (`docs/pricing-research.md` §6 records why).
- **The model:** a fixed fee per pact plus basis points on the deal's enterprise value in declining bands, capped. USD book at launch: $5,000 fixed; 5 bps on the first $25M, 2 bps to $100M, 1 bp above; variable capped at $50,000; pilot $5,000 flat. A $100M pact quotes $32,500 ($5,000 + $27,500).
- **The basis:** the enterprise value declared when the pact is purchased; no post-hoc true-up.
- **One book per market currency** (USD, EUR, GBP, JPY, INR), versioned and audited independently, each rounded in its own currency; the pact's currency selects the book. A new book may start from a suggested conversion of the USD book, shown with its rate and date, which Kumar edits and confirms; no book is ever derived by silent conversion.
- **The engine** is deterministic and decimal-only (`packages/domain/src/pricing`): `quotePact` itemizes the fixed line and each band's line, rounded once per line so they foot; `liveBook` picks the version live at quote time; `priceCheckout` applies a partner (reseller) code and a promo code, the single better discount unless the promo is stackable. The book's shape and checks are `priceBookSchema` (`packages/contracts`).
- **Not yet built** (see `tasks/blocked/T-177.md`): storing book versions and promo campaigns (a migration in `packages/db`), the admin pricing screen, quote-to-Stripe checkout, and the T-093 and T-087b interactions.


## Addendum: read-only after the live period, refunds, nightly reconcile (T-087b, 2026-11-29)
- **One check for every write.** A global guard after authentication (`LivePeriodGuard`, `apps/api/src/deals/live-period.ts`) refuses every non-read request whose route names a `:dealId` once `deals.live_until` has passed: 422 `PACT_READ_ONLY`, audited as a denial. Reads, including GET exports and the report, are unchanged. MCP suggestion tools call the same `LivePeriod.assertWritable`. `DealAccess.require` still decides who may act; the guard decides whether the pact can change at all, so a new write route is covered without opting in.
- **Exceptions are named.** `@AllowedAfterLivePeriod()` marks the few writes that stay open: deleting the pact, revoking an invitation, the regulatory export. A route without it is read-only after the period.
- **Not leaked across tenants.** The guard only answers for a pact in the caller's tenant scope; anyone else still gets DealAccess's 404.
- **Refunds.** A one-time purchase records its Stripe payment intent. A full `charge.refunded` voids the credit if it is unused (`pact_credits.voided_at`, never deleted). A credit that already paid for a pact stays used, and the pact keeps its live period. Partial refunds void nothing.
- **Nightly reconcile.** An EventBridge-scheduled ECS task on stage and live runs `src/ops/billing-reconcile.ts` with the schema owner's credentials and Stripe's keys. The keys come from one Secrets Manager secret per environment, and its `unset` placeholder means no Stripe.
