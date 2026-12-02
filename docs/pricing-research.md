# Pactlab pricing research — extracted

Compiled 2026-11-09 from the record: the original pricing work (2026-09-30), a competitor assessment (2026-10-07), and how the model was operationalised in task T-087 (2026-10-26) and T-093 (resellers).

**Status:** sections 1–5 are the research record. **Section 6 is the adopted per-deal model** (Kumar, 2026-11-26, T-177): it supersedes the per-pact price points those sections left open, and the 2026-09-30 guardrail against pricing as a percentage of deal value.

---

## 1. The original pricing model (2026-09-30, Kumar approved)

Per-deal pricing, tiered by target size — not per-seat.

**Why per-deal:** M&A is episodic, not daily-use software. A PE firm might run ~5 tech deals a year — per-seat pricing would under-monetise badly. Platform costs are per-deal too (~$3.5–10.50 in AI tokens per deal), so margins stay clean at any price point.

**The anchor:** traditional tech diligence runs **$50k–$300k+ per deal** and takes weeks. Price at a fraction of the displaced cost:

| Target ARR | Price per deal |
|---|---|
| Under $10M | ~$5k |
| $10–50M | ~$12k |
| $50M+ | ~$25k or custom |

**Plus an annual platform fee** for repeat acquirers — ~$30k/yr for the firm (unlimited seats, pipeline/CRM always on), with deals billed on top or a block of deals included. This smooths revenue between their deal cycles.

**The "prices itself" pitch:** one finding — inflated ARR, a copyleft landmine, a key-person flight risk — can move the purchase price by millions. The platform pays for itself 100× over on a single catch.

**Guardrail:** avoid %-of-deal-value pricing — it creates procurement friction and weird incentives. *Superseded 2026-11-26 (section 6): a small, capped, declining size component on top of a fixed fee.*

**Pilot pricing:** flat $5k for the first deal, no platform fee. Get logos and case studies first, optimise price later.

## 2. Competitor anchor (2026-10-07)

**MoneySoft DealSense** — the closest priced comparable found. Middle-market M&A financial modelling and reporting (normalisation, projections, valuation, deal structuring), Windows-desktop. Priced at **$1,595 for a single-seat subscription, $795 renewal**. It overlaps only the valuation-workbench slice: it has no evidence→finding diligence loop, no SaaS-system ingestion, no document AI, no priced risk register. Noted in T-087 as the "valuation-only competitors ~$1,595/seat" reference point — i.e., the per-seat world Pactlab's per-deal model deliberately prices against.

## 3. How it was operationalised — T-087 (2026-10-26)

The Sep 30 model became the billing structure (prices as configuration — a price book of Stripe price IDs — never hardcoded):

- **Per-pact purchase** as the core unit (one payment = one pact, full modules). This is the $5k/$12k/$25k tier idea in product form.
- **Firm subscription** row (annual, pact allowance + overage) for PE firms and advisors — the $30k/yr platform-fee idea in product form.
- **Venture Raise founder-priced row** — cheaper entry pricing for founders raising.
- **pilotMode orgs stay free**, never paywalled (the $5k pilot offer generalises to free design-partner pilots).
- Access states: active → full; past_due → grace (existing pacts completable, no new pacts); cancelled → read-only archive (the diligence record is never held hostage).
- Go-live gated on Kumar setting the real price points + explicit go; everything builds and accepts in Stripe test mode.

## 4. Reseller economics layered on top — T-093 (Kumar's terms)

- Commission on revenue actually collected: **15% year 1 / 10% year 2 / 5% year 3**.
- Customers who come through a reseller get **10% off year one**.
- These figures are confidential — they appear on no public surface (the task includes a test proving it).

## 5. What is still undecided

- The actual per-pact price points (do the $5k/$12k/$25k tiers stand, and what exactly does a tier key on — target ARR vs deal value?).
- The subscription's allowance size and overage rate.
- The Venture Raise founder price.
- Whether the first pilot cohort is $5k flat or free under pilotMode.

*Answered by section 6 for per-deal pricing: the per-pact price is $5,000 fixed plus a size variable on enterprise value, and the pilot cohort is $5,000 flat. The subscription allowance, overage and Venture Raise subscription prices stay as ADR 0025 sets them.*

## 6. The adopted model: a fixed fee plus a small size variable (Kumar, 2026-11-26, T-177)

**The model.** Every pact pays a **fixed fee** plus a **variable** that scales with the deal's enterprise value. A $100M deal carries far more documents and complexity than a $10M deal; one price for both ignores that. The variable is a small percentage on a declining scale, capped, so it stays a modest addition and never the headline.

| | USD book |
|---|---|
| Fixed fee per pact | $5,000 (the workspace, packs, evidence and findings machinery, with a base document and AI allowance) |
| Variable, first $25M of enterprise value | 5 bps (0.05%) |
| Variable, $25M–$100M | 2 bps |
| Variable, above $100M | 1 bp |
| Variable cap per deal | $50,000 |
| Pilot | $5,000 flat, no variable |

**Worked totals:**

| Enterprise value | Fixed | Variable | Total |
|---|---|---|---|
| $10M | $5,000 | $5,000 | **$10,000** |
| $25M | $5,000 | $12,500 | **$17,500** |
| $50M | $5,000 | $17,500 | **$22,500** |
| $100M | $5,000 | $27,500 | **$32,500** |
| $250M | $5,000 | $42,500 | **$47,500** |
| $500M | $5,000 | $50,000 (capped; uncapped $67,500) | **$55,000** |

These are reproduced exactly by the quote tests (`packages/domain/src/pricing/pricing.test.ts`).

**Why the change from "never a percentage of deal value".** The 2026-09-30 guardrail feared procurement friction and incentives tied to the price. The adopted variable avoids both: it is a few basis points, declining, capped at $50,000, and computed on the enterprise value the pact itself declares at purchase (the same figure its IC and LOI surfaces use), never on the price finally paid. It prices the real cost driver (documents and AI scale with the deal), and the scale it pays for is shown to the buyer at checkout as the document count and AI budget included.

**Rules that come with it:**
- **Config, never code:** the fixed fee, bands, cap, pilot rate and each band's inclusions live in a versioned price book Kumar edits in the admin console; a quote binds to the version live when it is made.
- **No true-up:** the variable is on the enterprise value declared at purchase. Truing it to the valuation's base case is a later decision, not taken.
- **Every market its own book:** USD, EUR, GBP, JPY and INR books with locally sensible numbers, each rounded in its own currency (whole yen, round rupees); the deal's currency picks the book, and nothing converts silently.
- **Discounts:** T-093's reseller first-year 10% applies to the total; a promo and the reseller discount do not stack unless the promo says so (the better single discount wins); commissions accrue on what is collected, variable included.
- **Public copy:** the site may say "a fixed per-deal fee plus a small size-based component — a $10M deal and a $100M deal don't cost the same", with the $5,000 fixed fee and the pilot rate. The full band table is shown at checkout and in the sales conversation. Reseller commission figures stay non-public (T-093).
- **Venture Raise** uses the same shape on the raise size.

**Subscriptions now follow the formula (Kumar, 2026-12-02, T-215).** T-177 changed the single pact but left Team ($18,000 a year for 10 pacts, extra pacts $1,500) and Firm ($42,000 for 30) as ADR 0025 set them, so a plan priced pacts at a fraction of the formula: ten $100M deals cost $325,000 one at a time and $18,000 on Team, a 94% discount, and an extra pact cost less than the fixed fee. Adopted instead: **Team is 20% off every pact** (the fixed fee and the size fee, so the cap falls 20% too) **with a 10-pact commitment prepaid as credit** ($40,000 a year in the US book); **Firm is 30% off with a 30-pact commitment** ($105,000). Each pact draws its discounted fee from the credit; once it is used up, pacts are billed at the plan rate, never below it. Ten $100M deals now cost **$260,000 on Team**. Each market's book carries its own plans in its own currency, the prepayment set at the book's discounted fixed fee. Record: ADR 0025 addendum "T-215".


## Enterprise SSO pricing (decided 2026-11-28)

SSO is priced **per org, never per pact**. The cost drivers are per-connection and per-user; Pactlab's revenue is per deal. A per-pact surcharge mis-fires both ways — a one-deal-a-year enterprise (exactly who demands SSO) would pay almost nothing toward a connection that costs money every month forever, and a high-volume firm would pay for the same connection many times over.

**Vendor cost basis (checked 2026-11-28):** Auth0 B2B Essentials is $150/mo at 500 MAU including 3 enterprise connections (one connection = one customer firm's IdP); additional connections are $100/mo each, self-service to 30, and the base price steps up as total MAU grows. Inbound SCIM is included on all Auth0 tiers. The customer's own IdP bill (e.g. Okta at $2/user/mo for SSO à la carte, $6–$17/user/mo in suites) is the customer's cost, never Pactlab's.

**The price:**
- **One-time setup: $2,500 per org** — pays for the human cost: customer-IT coordination, metadata exchange, test cycles, InfoSec questionnaire support.
- **Annual: $3,600 per IdP connection** — covers Auth0's $100/mo marginal connection with margin for MAU step-ups, certificate rotations and support events.
- **SCIM is included** in the same add-on (it carries no extra vendor cost).
- A second IdP at the same firm (e.g. after an acquisition) is a second connection at the same annual rate.

**Rules that come with it:**
- The add-on lives in the price book (T-177) as an org-level SKU alongside the per-pact prices, authored per currency like the rest of the book and tunable in the admin console — it is never folded into the per-pact fixed fee or variable.
- The posture is unchanged: SSO-capable, never SSO-required; passwordless + MFA remains the default for every org. The build/activation trigger remains T-104 — a signed enterprise customer buying the add-on. Nothing is built speculatively.
- Open detail, to settle when T-104 is built: whether the add-on is commissionable when a reseller introduces the enterprise. Recommendation on record: no — it is a pass-through service, not deal revenue.

## Local market price books (researched, approved 2026-11-28)

Kumar approved these books on 2026-11-28. Method: each book is priced against the local alternative — what a financial due diligence / QoE engagement costs in that market — keeping Pactlab's positioning (a total at or below the cost of the diligence workstream alone) rather than holding USD revenue constant. FX snapshot 28 Nov 2026: £1 = $1.310 · €1 = $1.094 · $1 = ¥159.5 · $1 = ₹93.0 · $1 = C$1.425 · A$1 = $0.665. Books are keyed by **market**, not currency alone: Germany and France share the euro and have different books, because French FDD fees run structurally 20–30% below German ones. Executed in T-195: each is version 1 of its market's live book.

| Market | Local diligence anchor | Fixed fee | Variable cap | Pilot | Total on a $100M-equivalent deal |
|---|---|---|---|---|---|
| UK (GBP) | QoE £30–80K; mid-market FDD £20–80K | £4,000 | £40,000 | £4,000 | £25,300 (~$33,100) |
| Germany (EUR) | Standalone FDD €20–80K mid-market | €4,500 | €45,000 | €4,500 | €30,300 (~$33,100) |
| France (EUR) | Full-scope FDD €15–40K (SME); mid-market €30–100K | €3,500 | €35,000 | €3,500 | €29,300 (~$32,000) |
| Japan (JPY) | FDD ¥1–5M typical mid-market | ¥750,000 | ¥7,500,000 | ¥750,000 | ¥4,745,000 (~$29,700) |
| India (INR) | Boutique FDD/QoE ₹5–15 lakh; Big 4 India ₹30–75 lakh | ₹2,00,000 | ₹20,00,000 | ₹1,00,000 | ₹22,00,000 (~$23,700) |
| Canada (CAD) | Boutique QoE C$3.5–12.5K (small deals) | C$7,500 | C$70,000 | C$7,500 | C$46,250 (~$32,500) |
| Australia (AUD) | QoE A$15–50K (SME); DD A$50–150K mid-market | A$7,500 | A$75,000 | A$7,500 | A$49,500 (~$32,900) |

**Bands** (5 bps / 2 bps / 1 bp in every book; thresholds scaled to local deal sizes):
- **UK:** first £20M / £20–80M / above £80M. Worked: £10M deal → £9,000.
- **Germany:** first €25M / €25–100M / above €100M. Worked: €10M deal → €9,500.
- **France:** first €25M / €25–100M / above €100M. Worked: €10M deal → €8,500.
- **Japan:** first ¥3B / ¥3–15B / above ¥15B. Worked: ¥1B deal → ¥1,250,000.
- **India:** first ₹200 crore / ₹200–800 crore / above ₹800 crore — rebuilt in crore because the Indian mid-market lives at ₹50–500 crore and USD thresholds misfire. Worked: ₹100-crore deal → ₹7,00,000 (~$7,500); the $100M-equivalent (₹930 crore) hits the cap → ₹22,00,000. A straight conversion (₹4.65 lakh fixed; ₹30.2 lakh on a $100M deal) was rejected: it prices at 2–6× a quality boutique's entire FDD fee.
- **Canada:** first C$35M / C$35–140M / above C$140M. Worked: C$15M deal → C$15,000.
- **Australia:** first A$40M / A$40–150M / above A$150M. Worked: A$15M deal → A$15,000.

**Exact quotes (T-195):** the table's $100M-equivalent totals for the UK, Germany, France and Australia are the books' quotes rounded to the nearest hundred. At the console's $100M-equivalent sizes (£76.3M, €91.4M, A$150.4M) the books quote exactly £25,260, €30,280 (Germany), €29,280 (France) and A$49,540; Japan (¥4,745,000), India (₹22,00,000) and Canada (C$46,250) are exact as printed. Every small-deal total is exact.

**Notes:** five of the seven markets sit at or near the converted USD book once rounded — their local alternatives cost about what the US one does. France (a lower EUR book) and India (a rebuilt book) are the two genuine localizations. Evidence: published fee guides/provider lists for the UK, Germany, France, Australia and India; boutique list prices for Canada (no published fee survey exists); Japanese-language fee guides for Japan. The yen and rupee are both historically weak at the snapshot — revisit the JPY and INR books if either strengthens materially.

