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

## Addendum: Team and Firm as a volume discount on the per-pact formula (T-215, Kumar, 2026-12-02)
- **Supersedes** the Team and Firm rows of the table above (Team $18,000 a year for 10 pacts, Firm $42,000 for 30, extra pacts $1,500). Since T-177 those had fallen far below the per-pact formula: ten $100M deals cost $325,000 as single pacts and $18,000 on Team, and an extra pact cost less than the fixed fee. Kumar: *"Adopt the proposal"*.
- **The decision** (each market's book, in its own currency):

  | | Single pact | **Team** | **Firm** |
  |---|---|---|---|
  | Fixed fee per pact | the book's (US $5,000) | 20% off (US $4,000) | 30% off (US $3,500) |
  | Size fee per pact | the book's bands, capped | the same formula, 20% off (the cap 20% lower) | the same formula, 30% off (the cap 30% lower) |
  | Commitment | none | 10 pacts a year, prepaid (US $40,000) | 30 pacts a year, prepaid (US $105,000) |
  | The prepayment | — | a credit balance each pact draws its discounted fee from; once used up, pacts are billed at the Team rate | the same, at the Firm rate |
  | Extra pacts | — | the Team rate | the Firm rate |
  | Users | unlimited | unlimited | unlimited, plus company SSO, priority support, invoice billing |

- **Worked check (US book):** ten $100M deals cost $325,000 single and $260,000 on Team ($40,000 credit used, $220,000 billed at the Team rate); a test runs it (`packages/domain/src/pricing/plans.test.ts`). The brief's second check (ten $10M deals at $55,000 and $44,000) assumes a $500 size fee at $10M; the stored US book charges $5,000 there (5 bps), so at this book the figures are $100,000 and $80,000. The discount is 20% either way; flagged for Kumar.
- **In the book, not in code.** Each book version carries its plans (`price_book_plans`: percent off the fixed fee, percent off the size fee, included pacts, prepaid amount), frozen with the version like its bands, edited in the console as a new version. The engine (`quotePact(book, { plan })`) itemizes the plan discount as its own line; `drawPlanCredit` draws a pact's plan fee from the balance and bills the rest at the plan rate, so `drawn + billed` is always the plan fee.
- **Every market:** the same discounts; the prepayment is the commitment at the book's own discounted fixed fee, rounded to its unit (UK £32,000 / £84,000; Germany €36,000 / €94,500; France €28,000 / €73,500; Japan ¥6,000,000 / ¥15,750,000; India ₹16,00,000 / ₹42,00,000; Canada and Australia 60,000 / 157,500 in their dollars). Never a conversion. The migration (`20270219000000_price_book_plans`) filled these onto each market's live version, as T-195 filled in the market: plans change no single-pact price, so every quote already made re-shows as it was. Kumar confirms each book's plans in the console.
- **Unchanged:** design partners' 50% first-year coupon now applies to the new Team; Venture Raise and Sell-side; partner and promo codes apply to the discounted price by the single-better-discount rule. No live subscriber exists yet; one that does when this ships stays on its plan until renewal.
- **Built here:** the engine, the plans in every book (stored, versioned, served by the API and the public books), the plan fields in the admin pricing screen (edit, history, figures), and the site (plans read from the book per market, a Team column in the worked table, the OfferCatalog and the help corpus).
- **Not yet built (T-215b):** the credit balance stored per organization with its draws and expiry (visible to the organization's admin, audited), Stripe products and prices for the plans following the book, and checkout on a plan (the plan line and the remaining credit). Until then plans are priced and published but not sold; the old `billing_plans` Team and Firm rows must not be sold meanwhile (docs/runbooks/billing.md).

## Addendum: what the site publishes (T-215b, Kumar, 2026-12-02)
- **Decision** (after the competitor check: most hide prices, only Ansarada publishes; Kumar: *"Yes"*): the site publishes **one deal** in full (the fixed fee plus the size fee, with the worked table by deal size, the self-serve path for founders, sellers and first-time buyers) and **Team** in full (20% off every deal, the 10-deal commitment and its prepayment in each market's currency, with **Get Team**). **Firm and Enterprise** show only **"From 30% off · Talk to us"**, read from the book's Firm discount, and **Book a demo** opens the demo form with "Firm or Enterprise pricing" already in its note. Firm's commitment and prepayment stay in the book and the console; they are never published.
- **Where that holds:** the Pricing page, the OfferCatalog structured data (One deal and Team per market, nothing else: Venture Raise is no longer an offer there, though its price stays on the page), llms.txt and the help chat's corpus. The browser never receives the books: no client component imports `lib/content`, `lib/price-books` or `lib/pricing-page` (the logo's tagline moved to `lib/tagline.ts`, which had carried every book, Firm included, into every page's script). `apps/site/lib/price-books.test.ts` fails on any Firm figure, in any market and any spelling, in the site's copy, catalogs, structured data, llms.txt or the generated corpus, and on any client import of the books.
- **Not built here:** Get Team goes to the app's sign-up with `?plan=team`; the app does not yet read it. Checkout on a plan, the credit balance and Stripe prices for the plans remain open (see the T-215 addendum). The demo form has no topic field (the API's schema is strict), so the pricing question travels in the note.
