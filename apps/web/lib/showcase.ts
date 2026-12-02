/**
 * The guided tour and "Why this matters" callouts (Kumar, 2026-11-13): context on each part of a
 * pact, so a demo sells itself and a new customer learns the loop. Plain copy, no figures Pactlab
 * cannot back. Shown to everyone; each person can hide it (Settings, or "Hide guide").
 */
export interface ShowcaseEntry {
  /** What this part is, in a line. */
  readonly title: string;
  /** Why a deal team cares: the job it replaces and the decision it supports. */
  readonly why: string;
  /** What to point at on the screen. */
  readonly lookFor: readonly string[];
}

/** One entry per deal section path (`DEAL_SECTION_RULES`); a test keeps them in step. */
export const SHOWCASE: Readonly<Record<string, ShowcaseEntry>> = {
  '': {
    title: 'The whole deal on one page',
    why: 'Where the pact stands, what is still open and what the evidence says so far: the page a partner opens before the investment committee.',
    lookFor: ['The phase: Pre-Diligence, Diligence or Post-Close', 'Open findings and their priced impact', 'The asking price next to the valuation'],
  },
  '/bidders': {
    title: 'A sale run like a process, not an inbox',
    why: 'Every bidder sees only their own bid, questions and answers. The seller compares offers side by side, shortlists and awards without a spreadsheet of emails.',
    lookFor: ['Each bidder’s NDA, questions and offer', 'Answers sent to everyone without naming who asked', 'Shortlist and award, recorded'],
  },
  '/listing': {
    title: 'An anonymous teaser that finds buyers',
    why: 'Publish the opportunity without naming the company, with property facts filled in for you, and let interested buyers come to the process.',
    lookFor: ['The anonymous public page', 'Property facts looked up from the address', 'Asking range and highlights'],
  },
  '/screening': {
    title: 'Go or no-go before spending on diligence',
    why: 'A quick, recorded screen from the teaser and headline figures. Red flags carry forward as questions diligence must answer, so nothing raised early is lost.',
    lookFor: ['Headline figures against the asking range', 'Red flags that became seller statements to test', 'The verdict, who made it and why'],
  },
  '/team': {
    title: 'The right people, and only them',
    why: 'The deal team, reviewers and the seller’s contributors each see what their role allows. The seller never sees your pricing or your notes.',
    lookFor: ['Roles on the pact', 'The seller as a guest, limited to what you share', 'Invitations with an audit trail'],
  },
  '/suggestions': {
    title: 'Your AI assistant suggests; your team decides',
    why: 'Connected apps such as Claude can suggest a term on a priced risk or a request for missing documents. Nothing changes until someone here approves it, and amounts always come from Pactlab.',
    lookFor: ['Each suggestion with the app’s reasoning', 'The amount Pactlab would add, from the finding', 'Approve or reject, with a note the app can read'],
  },
  '/documents': {
    title: 'The data room, read and filed for you',
    why: 'Drop in the data room as one zip. Pactlab reads each file, files it as what it is, and only asks a person when it is unsure: no hours of labelling.',
    lookFor: ['Files sorted into contracts, financials and extracts', 'Questions only where the AI was unsure', 'Exact citations behind every extracted term'],
  },
  '/findings': {
    title: 'Every risk, evidenced, priced and decided by a person',
    why: 'Rules, scans and AI draft findings; your team submits them and a second person decides. Each accepted risk carries its price range into valuation.',
    lookFor: ['Drags (price down) and value confirmed (kept confidential)', 'A finding accepted, one sent back for support, one rejected', 'Every finding linked to the evidence behind it'],
  },
  '/sources': {
    title: 'The systems behind the numbers',
    why: 'Billing, code and delivery connect once and stay in sync, so metrics are rebuilt from records, not from the management deck.',
    lookFor: ['Connected sources and their last sync', 'Imported extracts with every row validated', 'Nothing changed at the source without a new sync'],
  },
  '/evidence': {
    title: 'Every number traces to a record',
    why: 'The evidence behind each metric and finding, with where it came from. When someone asks “says who?”, the answer is one click away.',
    lookFor: ['Records with their source and sync run', 'Links from evidence to the findings it supports'],
  },
  '/finances': {
    title: 'Cash, debt and what sits in between',
    why: 'Balance-sheet items cited to the page they came from, feeding the bridge from enterprise value to the price you actually pay.',
    lookFor: ['Cash, a term loan and debt-like items', 'Each item cited to its source page', 'Loan terms on the debt'],
  },
  '/qoe': {
    title: 'Quality of earnings, cited line by line',
    why: 'Reported EBITDA normalized into adjusted EBITDA, the seller’s add-backs verified or not, and a working-capital peg with its derivation. Platform-prepared analysis for you and your advisors, not a QoE opinion.',
    lookFor: ['Unverified add-backs kept out until a reviewer includes one', 'Claimed and counted figures side by side', 'The peg, ready to add to your draft terms'],
  },
  '/engineering': {
    title: 'The codebase and team, read from the repository',
    why: 'Commit history and delivery data show who really built the product and whether the team can ship the plan. Source code is never kept.',
    lookFor: ['Key-person concentration, as aggregates', 'Delivery against commitment, sprint by sprint', 'Every technical finding tied to a commit'],
  },
  '/regulatory': {
    title: 'Deal certainty, not just deal value',
    why: 'Clearance terms, the regulator’s posture and the commitments in the agreement, each cited, so the team knows the risk of the deal not closing.',
    lookFor: ['Efforts standard, divestiture cap and termination fee', 'The enforcement climate, dated and cited', 'Commitments the buyer would make'],
  },
  '/claims': {
    title: 'What was said, against what was found',
    why: 'Every seller statement is tracked as verified, contradicted or still open, linked to the findings that settled it. Credibility, made visible.',
    lookFor: ['A statement contradicted by billing data', 'A statement verified from the data room', 'One still waiting for evidence'],
  },
  '/raise': {
    title: 'A founder’s view of the round',
    why: 'Competing offers modelled side by side: dilution, preferences and terms explained as consequences, plus a clean view to share with investors.',
    lookFor: ['Three offers compared', 'The round model for each', 'The investor view: verified facts only'],
  },
  '/syndication': {
    title: 'The offering, checked against its own documents',
    why: 'Fees, the preferred return and the promote read from the PPM and operating agreement, confirmed by you, and the waterfall recomputed. Diligence support, not legal advice.',
    lookFor: ['Projected returns against the recomputed waterfall', 'Track-record claims against prior-deal actuals', 'Fees in the agreement missing from the PPM'],
  },
  '/property': {
    title: 'The property, filled in from its address',
    why: 'Type, area, lot, year built, tax and sale history and the owner of record, proposed from the public record for you to review and accept, with Street View and Places photos. Third-party reference data, never evidence: a seller document always wins.',
    lookFor: ['A sale price shown as not published in a non-disclosure state', 'A field the record lacks, shown as not in public record', 'A rent roll unit count that contradicts the record'],
  },
  '/catalog': {
    title: 'The catalog, checked work by work',
    why: 'The works register, royalty income by source and catalog age, and the income whose grants become terminable inside your hold: every figure from statements and the chain of title. Diligence support, not legal advice.',
    lookFor: ['A hit with no assignment behind it', 'Termination windows inside the hold, quantified', 'Splits that do not add up to 100%'],
  },
  '/energy': {
    title: 'The plants and the wells, checked against their evidence',
    why: 'Plant capacity and contract coverage; well production, decline, decimals and leases; every environmental and retirement obligation against what was booked. Reserves are the engineers’. Diligence support, not legal or engineering advice.',
    lookFor: ['An ash-pond closure estimate the liability schedule leaves out', 'An ARO booked well below the decommissioning study', 'Acreage not held by production expiring inside the hold', 'A division-order decimal the lease chain does not support'],
  },
  '/spv': {
    title: 'The round and your vehicle, both checked',
    why: 'The startup’s cap table recomputed with every SAFE converted, each deck claim against its evidence, and your vehicle’s fee and carry against what investors were told. Investors see only the view you publish. Diligence support, not legal advice.',
    lookFor: ['A post-round share count that misses a conversion', 'Carry in the operating agreement that differs from the summary', 'A side letter or an accreditation gap only you should see'],
  },
  '/fintech': {
    title: 'Payments and licences, checked against the processor and the documents',
    why: 'Volume, take rate and loss rates recomputed from the processor exports; the deck’s claims checked against them; each licence’s status and expiry; the P&L across every year. Diligence support, not legal advice.',
    lookFor: ['A deck TPV that counts one processor month twice', 'A state licence that lapsed months ago', 'A chargeback rate over the sponsor agreement’s threshold', 'Fraud losses growing faster than revenue across three years'],
  },
  '/healthcare': {
    title: 'Collections, payer mix and credentials, checked against the remittances and the documents',
    why: 'Collections, denials and payer mix recomputed from the remittances; the deck checked against them; every clinician’s licence; concentration without a non-compete; the P&L by year. Documents, dates and arithmetic, not legal advice.',
    lookFor: ['A denial rate that rose for three years while the deck says it fell', 'Two clinicians still collecting after their licences expired', 'A payer mix drifting toward the lowest-paying payer', 'One clinician carrying 31% of collections with no non-compete on file'],
  },
  '/clinics': {
    title: 'The owner, the referrer and the lease, checked against the exports and the documents',
    why: 'The selling owner’s share by service line, referral sources recomputed from the schedule, and the lease’s end date, renewal and assignment; collections and credentials on the Practice tab. Documents, dates and arithmetic, not legal advice.',
    lookFor: ['58% of visits from one referral source', 'A lease ending 14 months after closing with no renewal option', 'The selling owner as the only provider of the highest-margin service line', 'Supplies outpacing revenue across three years'],
  },
  '/pharma': {
    title: 'The pipeline, the patents and the payments, checked against the documents',
    why: 'Claimed phases and readouts against the registry records and correspondence; patent expiries against the hold; the agreements’ payments against the seller’s model; dependence and R&D by year. Documents, dates and consistency, never the science.',
    lookFor: ['The lead asset claimed Phase 2 while the registry record says Phase 1', 'The key patent expiring 18 months after closing, priced on the bridge', 'A milestone due at the next phase start missing from the seller’s model', 'R&D flat across three years while the readout is brought forward'],
  },
  '/ecommerce': {
    title: 'Channels, unit economics and platform accounts, from the exports',
    why: 'Revenue by channel reconciled to the P&L; lifetime value on a contribution basis against the deck; who holds each storefront, marketplace and ad account; stock age; acquisition cost and contribution by year. Exports and documents only, never a scrape.',
    lookFor: ['The deck’s LTV computed on gross revenue, contradicted by the contribution recompute', '64% of revenue through a marketplace account the founder holds personally', '22% of stock older than 180 days, priced on the bridge', 'Acquisition cost rising and contribution compressing across three years'],
  },
  '/services': {
    title: 'Realization, concentration and the people the fees depend on',
    why: 'Realization from the time-and-billing export, reconciled to the P&L; fees by client and partner book against the deck’s ceilings; covenant cover for every rainmaker; WIP and debtor ageing by year. Never an assessment of a person.',
    lookFor: ['The top client at 27% of fees while the deck says no client exceeds 15%', 'Realization falling across three years', 'Two rainmakers with no non-solicit on file', 'WIP over 90 days doubled in a year, priced into working capital'],
  },
  '/telecom': {
    title: 'Subscriber claims, rights windows and revenue concentration',
    why: 'Churn and ARPU recomputed from the billing export against the deck; each agreement’s end date against the closing; ad and affiliate revenue by counterparty; content cost per subscriber against ARPU. Never a content or market judgment.',
    lookFor: ['The deck’s 0.9% churn contradicted by the billing export', 'The largest affiliate agreement ending nine months after the closing', 'One advertiser at 34% of ad revenue', 'Content cost per subscriber rising across three years while ARPU stays flat'],
  },
  '/valuation': {
    title: 'Valuation (Sextant): what to pay, and why',
    why: 'Scenarios from stored inputs, accepted risks priced in, comparables and negotiation anchors: a price you can defend line by line.',
    lookFor: ['Downside, base and upside, moved by priced risks', 'The bridge from enterprise value to equity price', 'Comparables, anchors and the judgement of the ask'],
  },
  '/foresight': {
    title: 'Where the business is heading',
    why: 'Forecasts of the metrics that matter, with your own view alongside, so the price reflects the next years, not just the last one.',
    lookFor: ['Metric forecasts with ranges', 'Your forecast next to the baseline', 'Scenarios that move the outlook'],
  },
  '/terms': {
    title: 'Terms tied to the risks that justify them',
    why: 'The price and each escrow or indemnity proposed, countered and agreed in one place, each term traceable to the finding behind it.',
    lookFor: ['The seller’s counter on the headline price', 'The revised version, accepted', 'Terms linked to findings'],
  },
  '/criticals': {
    title: 'Your red lines, rated on this pact’s evidence',
    why: 'The organization’s criticals, and this deal’s own, each rated Good, Even, Bad or No evidence from recomputed figures or cited pages. A missed org standard is a policy breach. Sellers never see it.',
    lookFor: ['The occupancy floor missed in the latest year, with each year’s figure', 'An override shown next to the org standard it replaces', 'No evidence naming the document that would settle it'],
  },
  '/ic': {
    title: 'The committee decides, on the record',
    why: 'The deal team submits a versioned pack; the investment committee approves, declines or sets conditions, and signing can wait for it. The seller never sees any of it.',
    lookFor: ['The IC pack: what is asked, the largest risks, open blockers', 'The decision, who made it and why', 'Conditions the team works off before signing'],
  },
  '/confirmation': {
    title: 'Nothing material closes unconfirmed',
    why: 'Every figure the price rests on, checked for its source page, agreement across documents and whether it is evidence or a claim. Each closing item completes on its evidence or on the buyer’s recorded waiver. Sellers never see it.',
    lookFor: ['An inconsistent figure naming the pages compared', 'A hand-sourced entry still shown as a claim', 'Every waiver with who, when and why, flagged to the committee'],
  },
  '/seller': {
    title: 'Advice in the seller’s interest',
    why: 'On a sale the seller runs: where to ask, the defensible top and the floor, each likely buyer objection with the seller’s answer, a justification pack cited line by line, and, to sell fast, the price moves that buy speed. Bidders never see any of it.',
    lookFor: ['Every figure marked evidence (with its source) or claim', 'The moves under sell fast and what each buys', 'A pack line that lost its citation when edited, shown as a claim'],
  },
  '/structuring': {
    title: 'Structure early, on the record',
    why: 'For the seller only: the checklists their CPA and estate attorney run before a sale, with the timing window, documents and advisor confirmations kept as pact records. Pactlab gives no tax or legal advice; the buyer never sees it.',
    lookFor: ['The window turning at risk once a letter of intent is issued', 'Each step with its documents and who confirmed it', 'The trust named as seller of record once the transfer completes'],
  },
  '/loi': {
    title: 'Intent agreed, exclusivity secured',
    why: 'A letter of intent written from the agreed terms: the economics as non-binding intent, exclusivity and confidentiality binding, signed by both sides.',
    lookFor: ['Non-binding and binding provisions side by side', 'The agreed price quoted exactly', 'Exclusivity days left after countersignature'],
  },
  '/financing': {
    title: 'How the buyer pays, before anyone signs',
    why: 'Cash, an SBA loan, a lender’s commitment, earnest money with a title company: the seller sees how the deal is funded and how far each piece has got, so certainty of close is a fact, not a promise.',
    lookFor: ['Each source of funds and where it stands', 'Coverage against the agreed price', 'Letters the buyer chose to share, and earnest money confirmed by the seller'],
  },
  '/closing': {
    title: 'Both sides sign, funds are confirmed',
    why: 'Named signatories sign the agreed version, the closing checklist is worked by both sides, and the seller confirms the funds arrived.',
    lookFor: ['Both sign-offs on the agreed version', 'The closing checklist, ticked by both sides', 'Funds recorded by the buyer, confirmed by the seller'],
  },
  '/post-close': {
    title: 'Protect what you paid for',
    why: 'Diligence becomes the first 100 days: the assets behind the value, the risks to watch and the claims windows, each with an owner and a date.',
    lookFor: ['Preservation actions with owners and due dates', 'One already done', 'Escrow and indemnity watch items'],
  },
};

/** The tour: the story of a pact, in order. Sections a pact does not show are skipped. */
export const TOUR_PATHS: readonly string[] = [
  '',
  '/screening',
  '/documents',
  '/findings',
  '/claims',
  '/engineering',
  '/finances',
  '/regulatory',
  '/valuation',
  '/raise',
  '/terms',
  '/loi',
  '/ic',
  '/financing',
  '/closing',
  '/post-close',
  '/bidders',
];

/** The guide preference: on unless the person hid it on this browser. */
export const GUIDE_COOKIE = 'pactlab_guide';
