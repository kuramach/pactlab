/**
 * Marketing layer for the industry pages. Same voice rules as content.ts:
 * direct, no hype, no statistics or customer claims. Walkthroughs and example
 * findings are illustrative and labelled so on the page. Every pack is written
 * as available, in the present tense.
 */
import { INDUSTRIES, type Feature } from './content';

export interface ExampleFinding {
  readonly title: string;
  readonly severity: 'High' | 'Medium';
  /** The evidence it rests on. */
  readonly evidence: string;
  /** What it becomes in the deal. */
  readonly term: string;
}

export interface IndustryStory {
  /** Big marketing headline for the hero. */
  readonly headline: string;
  readonly subhead: string;
  /** Alt text for the illustration. */
  readonly illustrationAlt: string;
  /** What keeps the deal team up at night. */
  readonly pains: readonly Feature[];
  /** Illustrative run through the decision loop. */
  readonly walkthrough: readonly { readonly step: string; readonly text: string }[];
  readonly findings: readonly ExampleFinding[];
  readonly deliverables: readonly Feature[];
  readonly faq: readonly { readonly q: string; readonly a: string }[];
}

export const INDUSTRY_STORIES: Readonly<Record<string, IndustryStory>> = {
  'software-saas': {
    headline: 'Know the ARR is real before you pay a multiple on it.',
    subhead:
      'Software deals are priced on recurring revenue and on a codebase most buyers never read. Pactlab checks both from the source, and every finding a reviewer accepts flows straight into the price.',
    illustrationAlt: 'Illustration of an application window with code, a rising ARR chart and a commit graph.',
    pains: [
      { icon: 'ChartLine', title: 'ARR that only exists in the deck', body: 'Management ARR rarely matches billing to the dollar, and the gap is where price risk hides.' },
      { icon: 'UserRound', title: 'One engineer holding the product', body: 'Interviews describe the team; the commit history shows who actually builds what.' },
      { icon: 'FileCode', title: 'Licences that come along for the ride', body: 'Copyleft components in a shipped product can change what you are buying.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Billing exports, the repository and the delivery tracker are connected for the deal. Every record is hashed and kept with its source.' },
      { step: 'Finding', text: 'Billed ARR falls short of the data book; a scanner flags a copyleft dependency; commit history shows one engineer behind the billing system.' },
      { step: 'Review', text: 'A reviewer accepts the ARR gap with the bridge attached and asks for support on the licence finding before deciding.' },
      { step: 'Valuation', text: 'The accepted risks become priced adjustments; the scenario re-runs and shows exactly how the price moved and why.' },
      { step: 'Deal terms', text: 'The ARR gap becomes a price adjustment and the licence exposure an indemnity, each linked to its evidence.' },
    ],
    findings: [
      { title: 'Management ARR exceeds billed ARR', severity: 'High', evidence: 'Invoice lines reconciled to the reported ARR figure', term: 'Purchase-price adjustment' },
      { title: 'Copyleft component in the shipped agent', severity: 'High', evidence: 'Software bill of materials at the scanned commit', term: 'Specific indemnity and remediation plan' },
      { title: 'Billing subsystem depends on one contributor', severity: 'Medium', evidence: 'Commit history, aggregated by subsystem', term: 'Retention arrangement in the integration plan' },
    ],
    deliverables: [
      { icon: 'ArrowLeftRight', title: 'An approved ARR bridge', body: 'From the deck to the ledger, with the difference signed off.' },
      { icon: 'ClipboardList', title: 'A priced risk register', body: 'Every accepted finding with its evidence, reviewer and price range.' },
      { icon: 'Snowflake', title: 'A frozen valuation', body: 'Submitted, approved by a second person and never rewritten.' },
    ],
    faq: [
      { q: 'Does Pactlab keep our target’s source code?', a: 'No. Repositories are scanned in short-lived workspaces that are destroyed afterwards. Findings keep paths, hashes and tool versions — never code.' },
      { q: 'Who decides what is a real risk?', a: 'Your reviewers. Analysts, scanners and models can draft findings; only a named person can accept them, and nothing reaches the valuation until they do.' },
      { q: 'What do we need to start?', a: 'One live deal, access to its billing, code, delivery and documents, and the people who will review. That is what a pilot is.' },
    ],
  },

  fintech: {
    headline: 'Test the volume and the licences before you pay for them.',
    subhead:
      'Fintech deals are priced on volume and growth claims that live in processor exports, and on licences that can lapse quietly. Pactlab recomputes the volume, take rate and loss rates from the exports, checks the deck against them, reads every licence’s status and expiry, and runs the software baseline as it is.',
    illustrationAlt: 'Illustration of a payment card, a bank building and a shield, connected by a transaction flow.',
    pains: [
      { icon: 'ChartLine', title: 'A volume claim the exports do not support', body: 'The deck’s TPV counts a processor month twice, and the price is set on it.' },
      { icon: 'Landmark', title: 'A licence that lapsed quietly', body: 'One state licence expired months ago, and the register still says active.' },
      { icon: 'ShieldAlert', title: 'Loss rates near a covenant', body: 'Chargebacks climb past the threshold the sponsor bank wrote into the agreement.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Processor exports, the licence register, the loan tape, AML alerts and the P&L by year arrive as imports; the deck, licences, the sponsor agreement and compliance documents are read with their source.' },
      { step: 'Finding', text: 'Deterministic checks draft contradicted claims, lapsed or expiring licences, loss-threshold breaches, unreconciled revenue, costs outpacing revenue and missing compliance evidence, each cited.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; nothing is decided by the software.' },
      { step: 'Valuation', text: 'ARR-multiple and DCF scenarios as for any software deal, with accepted findings on the purchase-price bridge.' },
      { step: 'Deal terms', text: 'A lapsed licence priced as an escrow or indemnity, or reinstatement as a closing condition; a breach priced as a holdback, each traced to its source.' },
    ],
    findings: [
      { title: 'Deck TPV double-counts one processor month', severity: 'High', evidence: 'The deck’s figure against the processor exports', term: 'A haircut on the volume the price assumes' },
      { title: 'State money-transmitter licence lapsed four months ago', severity: 'High', evidence: 'The licence’s stated expiry against the register', term: 'Reinstatement as a closing condition, or an escrow' },
      { title: 'Chargeback rate over the sponsor agreement’s threshold', severity: 'High', evidence: 'Quarterly rates from the exports against the clause', term: 'A reserve holdback' },
      { title: 'Take rate falling every year for five years', severity: 'Medium', evidence: 'Net revenue ÷ volume by year from the processor exports', term: 'A lower take rate in the scenarios, not today’s' },
    ],
    deliverables: [
      { icon: 'ChartLine', title: 'Volume and take rate you can trace', body: 'TPV, transactions and take rate recomputed from the exports, with the rows behind each figure.' },
      { icon: 'Landmark', title: 'A licence register, checked', body: 'Every licence and sponsor agreement with its status and expiry, from the register and the documents.' },
      { icon: 'TrendingUp', title: 'The P&L across every year', body: 'Revenue, margins and fraud, credit and processing costs against revenue, year by year.' },
    ],
    faq: [
      { q: 'Does the software diligence still run on a fintech target?', a: 'Yes. Fintech targets are technology companies, so revenue, code, delivery, security and contract review run as they do for any software deal. The fintech pack adds the payments, licence, loss-rate and compliance checks on top.' },
      { q: 'What evidence does the fintech pack read?', a: 'Processor or bank settlement exports, the licence and sponsor register, the loan tape, AML alerts and the P&L by year, plus the deck, the licences, the sponsor agreement and compliance documents. Every finding cites the rows or the page it rests on.' },
      { q: 'How much history does it read?', a: 'Up to five years of the P&L and of the processor exports, plus the latest twelve months. Less is accepted: each figure says how many years it rests on, and a missing year is asked of the seller, never estimated. It flags a take rate falling, or a loss rate rising, every year.' },
      { q: 'Does it tell me whether a licence is required, or whether a programme is compliant?', a: 'No. It reports licence status and dates as the register and the documents state them, and compliance evidence as present or absent. Whether a licence is needed, and what a lapse means, is for your counsel.' },
      { q: 'Where do the thresholds come from?', a: 'Only from the documents themselves, such as the sponsor agreement’s monitoring clause. With no stated threshold, rates are shown as computed and nothing is compared.' },
    ],
  },

  healthcare: {
    headline: 'Test the collections and the credentials before you buy the practice.',
    subhead:
      'Provider-services deals are priced on collections that depend on payer contracts, denial behaviour and clinicians staying credentialed. Pactlab recomputes collections, denials and the payer mix from the remittances, checks the deck against them, reads every clinician’s licence, and checks the documents, dates and arithmetic — never the quality of care.',
    illustrationAlt: 'Illustration of a clinic building, a heartbeat line and a claims checklist.',
    pains: [
      { icon: 'Stethoscope', title: 'A denial rate the deck says is falling', body: 'The remittances show denials rising three years running, and the write-offs with them.' },
      { icon: 'BadgeCheck', title: 'A licence that expired quietly', body: 'The register says active; the board says expired, and the clinician kept billing.' },
      { icon: 'UserRound', title: 'One clinician who is the business', body: 'A third of collections from one clinician, with no non-compete on file.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Remittances by payer, collections by clinician, the roster, the credentialing and payer contract registers and the P&L by year arrive as imports; the deck, licence verifications, the non-compete schedule, audits and agreements are read with their source.' },
      { step: 'Finding', text: 'Deterministic checks draft contradicted claims, rising denials, payer-mix drift, expired licences, clinician concentration, expiring payer contracts and costs outpacing revenue, each cited to the rows or the page.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; nothing is decided by the software.' },
      { step: 'Valuation', text: 'DCF scenarios, with ARR multiple for healthtech, and accepted findings on the purchase-price bridge; payer mix and rates as scenario sensitivities.' },
      { step: 'Deal terms', text: 'An expired licence priced as an escrow or special indemnity, or reinstatement as a closing condition; a retention holdback for a clinician without a non-compete; each traced to its source.' },
    ],
    findings: [
      { title: 'Denial rate rising three years running; the deck says it fell', severity: 'High', evidence: 'Denied ÷ adjudicated claims from the remittances, against the deck', term: 'A haircut on the collections the price assumes' },
      { title: 'Two clinicians collecting after their licences expired', severity: 'High', evidence: 'The verification document’s expiry against the register and the collections export', term: 'Reinstatement as a closing condition, or an escrow' },
      { title: 'One clinician carries 31% of collections, no non-compete on file', severity: 'High', evidence: 'Collections by clinician against the non-compete schedule', term: 'A retention holdback or an earn-out' },
    ],
    deliverables: [
      { icon: 'Stethoscope', title: 'Collections you can trace', body: 'Collections, denials, days in receivable and the payer mix by year, with the rows behind each figure.' },
      { icon: 'BadgeCheck', title: 'A credentialing register, checked', body: 'Every clinician’s licence and expiry from the register and the verification documents.' },
      { icon: 'TrendingUp', title: 'The P&L across every year', body: 'Revenue, margins and denial write-offs, clinical staff, supplies and billing costs against revenue, year by year.' },
    ],
    faq: [
      { q: 'Does this involve patient data?', a: 'No. The pack reads payer-level remittances and clinician-level collections by pseudonymous reference — never a patient, a claim line or a diagnosis. Clinician data stays in deterministic code and is never sent to a model.' },
      { q: 'Does it judge quality of care, or whether billing or referrals are lawful?', a: 'No. It checks documents, dates and arithmetic: licence status and expiry as the register and the verification documents state them, and compliance evidence as present or absent. Clinical and legal judgment is for your clinicians and counsel.' },
      { q: 'What evidence does the healthcare pack read?', a: 'Remittance or billing exports by payer, collections by clinician, the roster, the credentialing and payer contract registers and the P&L by year, plus the deck, licence verifications, the non-compete and retention schedule, coding audits, the HIPAA risk assessment and agreements. Every finding cites the rows or the page it rests on.' },
      { q: 'Does it cover healthtech software targets?', a: 'Yes. A healthtech target runs the software diligence as well, so revenue, code and contract findings sit next to the provider ones.' },
    ],
  },

  'telecom-media': {
    headline: 'Subscriber businesses are priced on claims. Check them against the billing.',
    subhead:
      'Churn, ARPU and the agreements the content and distribution run on decide what a telecom or media business is worth. Pactlab reads the billing exports, rights register, statements and agreements you supply, recomputes the subscriber figures and checks the deck and the dates against them — documents, dates and arithmetic, never a content or market judgment.',
    illustrationAlt: 'Illustration of a broadcast tower, a video player and a row of subscribers.',
    pains: [
      { icon: 'Repeat', title: 'Churn the billing contradicts', body: 'The deck says 0.9% a month; disconnects over opening subscribers in the billing export say 1.5%.' },
      { icon: 'CalendarRange', title: 'An agreement ending just after the closing', body: 'The largest affiliate agreement expires nine months in, and the register says 2028.' },
      { icon: 'ChartPie', title: 'One advertiser carrying the line', body: 'A third of advertising revenue comes from one counterparty.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Subscribers by month and subscriber movements from the billing system, the rights and carriage register, advertising and affiliate revenue by counterparty, capex and the P&L by year arrive as imports; the KPI pack, investor presentation and agreements are read with their source. Subscribers appear only as counts; absence is shown as absence.' },
      { step: 'Finding', text: 'Deterministic checks mark the deck’s subscribers, churn and ARPU verified, contradicted or unverified, read each agreement’s end date against the expected closing, measure advertising and affiliate revenue by counterparty, set content cost per subscriber and capex against ARPU by year, and keep the reported-against-billed and regional checks, each cited to the rows or the page.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; nothing is decided by the software.' },
      { step: 'Valuation', text: 'Valuation methods apply unchanged, with recomputed churn and ARPU as scenario inputs and the exposures the reviewer prices on the purchase-price bridge.' },
      { step: 'Deal terms', text: 'A renewal as a closing condition, price adjustments tied to the billed base, and terms linked to the findings.' },
    ],
    findings: [
      { title: 'Churn of 0.9% in the deck; 1.5% in the billing export', severity: 'High', evidence: 'Disconnects over opening subscribers, trailing twelve months', term: 'The recomputed churn in the scenarios' },
      { title: 'The largest affiliate agreement ends nine months after the closing', severity: 'Medium', evidence: 'The agreement’s own end date against the stated closing', term: 'A renewal as a closing condition, or a price adjustment' },
      { title: 'One advertiser is 34% of advertising revenue', severity: 'Medium', evidence: 'Advertising statements by counterparty', term: 'Revenue at risk in the scenarios' },
      { title: 'Content cost per subscriber rising while ARPU is flat', severity: 'High', evidence: 'The P&L by year over the billing export’s subscriber-months', term: 'The latest year’s margin in the scenarios' },
    ],
    deliverables: [
      { icon: 'Signal', title: 'Subscriber figures you can defend', body: 'Subscribers, churn and ARPU from the billing exports, against what the deck says.' },
      { icon: 'CalendarRange', title: 'A rights calendar against the closing', body: 'Every agreement’s end date and renewal, cited to the agreement or shown as the register’s.' },
      { icon: 'ChartPie', title: 'Who carries the revenue', body: 'By region, by advertiser and by distributor, with the rows behind each share.' },
    ],
    faq: [
      { q: 'What does the telecom and media pack read?', a: 'Subscribers by month and subscriber movements from the billing or CRM system, the rights and carriage register, advertising and affiliate revenue by counterparty, capital expenditure and the P&L by year, and the KPI pack, investor presentation and agreements. It checks what is supplied, and shows what is missing as missing.' },
      { q: 'How are churn and ARPU measured?', a: 'Churn is disconnects over opening subscribers and ARPU is service revenue over the average of opening and closing subscribers, over the trailing twelve months and for every calendar year the export covers in full — never a partial year scaled up.' },
      { q: 'Does Pactlab judge the content or the market?', a: 'No. It reports what the exports and documents state, the dates they give and the arithmetic. Whether a counterparty will renew, or a programme will keep its audience, is for the people deciding.' },
      { q: 'How do the findings reach the deal?', a: 'As scenario inputs and adjustments in the valuation, and as closing conditions or price adjustments in the terms, each linked to its finding and accepted by a person.' },
    ],
  },

  'professional-services': {
    headline: 'Services firms are priced on the people the fees depend on.',
    subhead:
      'Utilization, realization and how much of the book walks out if two partners leave decide what a services firm is worth. Pactlab reads the time-and-billing exports, ageing reports and covenant register you supply, recomputes the fee-earner economics and checks them against the deck — documents and arithmetic, never an assessment of a person.',
    illustrationAlt: 'Illustration of a briefcase, a utilization chart and a small team shown in aggregate.',
    pains: [
      { icon: 'ChartPie', title: 'One client above the ceiling', body: 'The deck says no client exceeds 15% of fees; the billing export says the largest is 27%.' },
      { icon: 'Activity', title: 'Realization that slips every year', body: 'Each hour bills for less than the year before, and a single year hides it.' },
      { icon: 'UserMinus', title: 'Rainmakers free to leave', body: 'The partners who carry the book have no non-solicit on file.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Time and billing by client and fee-earner, timesheets and headcount in aggregate, the WIP and debtor ageing reports and the P&L by year arrive as imports; the covenant register, client agreements and memorandum are read with their source. Fee-earners appear only by pseudonymous reference; absence is shown as absence.' },
      { step: 'Finding', text: 'Deterministic checks mark the deck’s client and partner ceilings verified, contradicted or unverified, read realization by year and reconcile fees to the P&L, draft a rainmaker with no covenant on file, ageing drift priced into working capital, utilization below the reported level and the recurring split, each cited to the rows or the page.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; nothing is decided by the software, and no person is assessed.' },
      { step: 'Valuation', text: 'Valuation methods apply unchanged, with realization and concentration as scenario inputs and the ageing drift on the purchase-price bridge.' },
      { step: 'Deal terms', text: 'Signed covenants as a closing condition, retention holdbacks or earn-outs tied to the book staying, and price adjustments linked to the findings.' },
    ],
    findings: [
      { title: 'The top client is 27% of fees; the deck says none exceeds 15%', severity: 'High', evidence: 'Fees by client from the billing export against the memorandum', term: 'The recomputed concentration in the scenarios' },
      { title: 'Realization falling across three years', severity: 'Medium', evidence: 'Fees against standard value, year by year', term: 'The latest year’s realization in the scenarios' },
      { title: 'Two rainmakers with no non-solicit on file', severity: 'High', evidence: 'Partner books against the covenant register', term: 'Signed covenants at closing, or a retention holdback' },
      { title: 'WIP over 90 days doubled in a year', severity: 'High', evidence: 'The year-end ageing reports', term: 'A working-capital reduction off the price' },
    ],
    deliverables: [
      { icon: 'Activity', title: 'Fee-earner economics from the exports', body: 'Utilization, realization and collection with the rows behind them, reconciled to the P&L.' },
      { icon: 'ChartPie', title: 'Who the fees depend on', body: 'Fees by client and by partner book, against the ceilings the deck states.' },
      { icon: 'UserRound', title: 'A covenant register you can rely on', body: 'Each rainmaker’s cover, cited to the document, or shown as missing.' },
    ],
    faq: [
      { q: 'What does the services pack read?', a: 'Time-and-billing exports by month, client, engagement and fee-earner; timesheet summaries and headcount movements in aggregate; WIP and debtor ageing reports; the P&L by year; and the covenant register, client agreements and information memorandum. It checks what is supplied, and shows what is missing as missing.' },
      { q: 'How is people data handled?', a: 'Fee-earners appear only by pseudonymous reference — never a name, email or pay — and nothing about them reaches a model. The pack reports documents, coverage and arithmetic; it never ranks or assesses a person, and never says whether a covenant is enforceable.' },
      { q: 'How is realization measured?', a: 'Fees billed against the standard value of the time worked, for every calendar year the export covers in full, never a partial year scaled up. The fees are reconciled to the imported P&L year by year.' },
      { q: 'How do the findings reach the deal?', a: 'As scenario inputs and adjustments in the valuation, and as covenants at closing, retention holdbacks, earn-outs or price adjustments in the terms, each linked to its finding and accepted by a person.' },
    ],
  },

  'pharma-biotech': {
    headline: 'Pharma deals are priced on claims. Check them against the filings.',
    subhead:
      'A pipeline and a patent estate carry the price, and the checkable failures are consistency failures: a phase the registry filing contradicts, a patent cliff nobody priced, a milestone left out of the model. Pactlab reads the registry records, correspondence, patent records and agreements you supply and checks them against the seller’s claims — documents, dates and consistency, never a view on the science.',
    illustrationAlt: 'Illustration of a DNA helix, a capsule and a patent document with a calendar.',
    pains: [
      { icon: 'FileCheck', title: 'A phase the filings do not support', body: 'The deck says Phase 2; the registry record supplied says Phase 1.' },
      { icon: 'Pill', title: 'A patent cliff inside the hold', body: 'The key patent expires a year and a half after closing, and the price assumes it does not.' },
      { icon: 'Calculator', title: 'A milestone left out of the model', body: 'The licence agreement owes a payment at the next phase start; the seller’s model does not carry it.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The pipeline schedule, the trial-registry records, the patent schedule, the obligations model, the R&D roster and the P&L by year arrive as imports; the regulatory correspondence, patent records, licence and supply agreements and the deck are read with their source.' },
      { step: 'Finding', text: 'Deterministic checks mark each phase, status and readout claim verified, contradicted or unverified, draft a patent cliff inside the hold, an obligation missing from or understated in the model, single-source manufacturing, key-scientist concentration and R&D flat against a timeline brought forward, each cited to the rows or the page.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; nothing is decided by the software, and nothing judges efficacy, approvability or trial design.' },
      { step: 'Valuation', text: 'DCF scenarios, with accepted findings on the purchase-price bridge: the patent cliff priced on the product’s revenue, the omitted milestone at the amount the agreement states.' },
      { step: 'Deal terms', text: 'Milestones and contingent payments, a supply-continuity covenant or a retention arrangement, each traced to its source.' },
    ],
    findings: [
      { title: 'The lead asset is claimed Phase 2; the registry record says Phase 1', severity: 'High', evidence: 'The pipeline schedule against the trial-registry record and the regulator’s minutes', term: 'A later, slower case in the scenarios' },
      { title: 'The key patent expires 18 months after closing', severity: 'High', evidence: 'The patent record’s expiry against the closing date and the hold', term: 'A price reduction on the revenue at risk' },
      { title: 'A milestone due at the next phase start is missing from the seller’s model', severity: 'High', evidence: 'The licence agreement’s clause against the obligations model', term: 'The milestone off the price, or a seller-borne payment' },
      { title: 'R&D spend is flat while the timeline is brought forward', severity: 'High', evidence: 'R&D across every imported P&L year against the deck’s new dates', term: 'The later dates or the extra R&D in the scenarios' },
    ],
    deliverables: [
      { icon: 'FileCheck', title: 'A pipeline claims register', body: 'Every claimed phase and readout, verified, contradicted or unverified, with the filing behind it.' },
      { icon: 'Pill', title: 'The patent estate against the hold', body: 'Each product’s first cliff, the record that dates it, and the revenue behind it.' },
      { icon: 'Handshake', title: 'Obligations the model must carry', body: 'Each milestone, royalty and fee the agreements state, and whether the seller’s model carries it.' },
    ],
    faq: [
      { q: 'What evidence does the pack read?', a: 'The pipeline schedule, the trial-registry records the seller supplies, the patent schedule and patent records, the licence and supply agreements, the seller’s model of what it owes, an R&D roster by pseudonymous reference, regulatory correspondence and the P&L by year. Pactlab does not look registries up itself; it checks what is supplied.' },
      { q: 'Does it judge the science or the chance of approval?', a: 'No. It checks documents, dates and consistency: a claimed phase against the filing, an expiry against the hold, a payment against the agreement. Efficacy, approvability and trial design are for your scientific and regulatory advisers.' },
      { q: 'How are patent cliffs and obligations priced?', a: 'A cliff inside the hold is priced on the billed revenue of the product it protects: low one year of it, high a year for each year of the hold left, before the erosion your reviewer sets. An omitted milestone is priced at the amount the agreement states. A person accepts every price.' },
      { q: 'How is people data handled?', a: 'Scientists appear only as pseudonymous references and counts; their figures stay in deterministic code and are never sent to a model. HR documents are never read by the checks.' },
      { q: 'What if the company discovers drugs with AI?', a: 'Switch on the AI-platform module for the deal. Its code is read through the same GitHub connector and analyses as Software & SaaS, keeping commit metadata, paths and licences, never the source. Its dataset and model registers are imported as metadata, and the checks draft a dataset whose licence bars commercial use feeding a commercial model, a hit-rate claim the lab results do not support, a third-party model licence that restricts use, and code or models resting on one or two engineers. Platform partnership revenue is shown on its own line beside the pipeline, never blended into it.' },
    ],
  },

  'ecommerce-dtc': {
    headline: 'Brands are priced on lifetime value. Recompute it on contribution.',
    subhead:
      'DTC deals are priced on LTV claims and on revenue that may run through accounts the seller owns personally. Pactlab reads the storefront, marketplace and ad-platform exports and the account records you supply, recomputes the unit economics on a contribution basis and checks them against the deck — exports and documents only, never a scrape.',
    illustrationAlt: 'Illustration of a storefront, a shopping bag with a repeat arrow and repeat purchase by cohort.',
    pains: [
      { icon: 'Target', title: 'A lifetime value on gross revenue', body: 'The deck’s LTV counts gross sales; on contribution, after cost of goods, fulfilment and fees, it is a fraction of that.' },
      { icon: 'KeyRound', title: 'The marketplace account is the founder’s', body: 'Most of the revenue runs through a seller account registered to the founder personally, not the company.' },
      { icon: 'Warehouse', title: 'Stock that will not sell', body: 'A fifth of the inventory value was received more than six months ago.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Orders by channel and account, cohorts, ad spend, the stock report and the P&L by year arrive as imports; the platform account records, marketplace terms and the investor presentation are read with their source. Absence of an export is shown as absence.' },
      { step: 'Finding', text: 'Deterministic checks mark the deck’s LTV and CAC verified, contradicted or unverified, reconcile channel revenue to the P&L by year, draft a material account held personally, aged stock priced as a write-down, a rising return rate, and acquisition cost rising and contribution compressing across years, each cited to the rows or the page.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; nothing is decided by the software.' },
      { step: 'Valuation', text: 'Valuation methods apply unchanged, with unit economics on a contribution basis as scenario inputs and the aged-stock write-down on the purchase-price bridge.' },
      { step: 'Deal terms', text: 'The account’s transfer to the company as a closing condition, an escrow until it is done, and price adjustments linked to the unit economics.' },
    ],
    findings: [
      { title: 'The deck’s lifetime value is computed on gross revenue', severity: 'High', evidence: 'The deck against cohorts, orders and contribution from the exports', term: 'The contribution-basis LTV in the scenarios' },
      { title: '64% of revenue runs through a marketplace account the founder holds personally', severity: 'High', evidence: 'Orders by account against the platform account records', term: 'Transfer as a closing condition, an escrow until done' },
      { title: '22% of stock is older than 180 days', severity: 'High', evidence: 'The stock report, aged to its date', term: 'A write-down off the price' },
      { title: 'Acquisition cost rising and contribution compressing across three years', severity: 'High', evidence: 'Orders by year against advertising in every imported P&L year', term: 'The latest year’s unit economics in the scenarios' },
    ],
    deliverables: [
      { icon: 'Target', title: 'Unit economics from the exports', body: 'Lifetime value on contribution, and paid acquisition cost, with the rows behind them.' },
      { icon: 'KeyRound', title: 'Platform dependence', body: 'Each account’s share of revenue and who it is registered to, cited to the record.' },
      { icon: 'Store', title: 'Channel revenue that ties', body: 'Net sales by channel, reconciled to the P&L year by year.' },
    ],
    faq: [
      { q: 'What does the e-commerce pack read?', a: 'Storefront and marketplace order exports by month, channel and account, repeat purchase by cohort, ad-platform spend exports, the stock report, the P&L by year, and the platform account records, marketplace terms and investor presentation. Pactlab never logs in to or scrapes a marketplace, storefront or ad platform; it checks what is supplied, and shows what is missing as missing.' },
      { q: 'How is lifetime value recomputed?', a: 'Orders per customer over the first twelve months come from the cohorts; contribution per order comes from the consumer orders, after discounts, returns, cost of goods, fulfilment and channel fees. The product is set against the deck’s figure; if the deck matches the same orders at gross sales, the finding says so.' },
      { q: 'Does it change how the brand is valued?', a: 'No. The valuation methods are the same; unit-economics findings feed them as inputs and adjustments, and aged stock is priced as a write-down a person accepts.' },
      { q: 'What happens when an account is held personally?', a: 'A storefront, marketplace or ad account carrying a material share of revenue and registered to an individual is drafted for review, with its share and the record’s sentence. Its transfer to the company is a closing condition the reviewer can price as an escrow.' },
    ],
  },

  multifamily: {
    headline: 'Pay for the rent roll, not the offering memorandum.',
    subhead:
      'Multifamily value is net operating income over a cap rate. Pactlab rebuilds the income from the rent roll and the T-12, checks the condition of the units, and prices what it finds.',
    illustrationAlt: 'Illustration of an apartment building, a rent roll and a net operating income chart.',
    pains: [
      { icon: 'Receipt', title: 'Income that only exists in the memorandum', body: 'Pro-forma rents and in-place rents are different numbers, and the price is set on one of them.' },
      { icon: 'Building2', title: 'Deferred maintenance behind every door', body: 'Unit inspections tell a different story from the photographs.' },
      { icon: 'Percent', title: 'Delinquency in a few buildings', body: 'A blended collection rate can hide where the arrears really sit.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The rent roll, T-12, up to five years of income, expenses, rent and occupancy, lease files, delinquency reports, utility bills and unit inspections are connected for the deal and kept with their source.' },
      { step: 'Finding', text: 'Loss-to-lease, deferred maintenance per door, delinquency concentration, occupancy erosion, expenses outpacing rent and a last-year NOI spike are drafted with the rows and inspections behind them.' },
      { step: 'Review', text: 'A reviewer accepts the maintenance finding with its cost range and asks for support on the delinquency trend.' },
      { step: 'Valuation', text: 'Net operating income and the cap rate run in the scenario engine; capex per door lands as remediation.' },
      { step: 'Deal terms', text: 'Deferred maintenance becomes a price adjustment or a repair escrow. Loss-to-lease upside is recorded as confirmed value, never added to the price.' },
    ],
    findings: [
      { title: 'Deferred maintenance above the capex budget', severity: 'High', evidence: 'Unit-condition inspections against the capital plan', term: 'Repair escrow or price adjustment' },
      { title: 'Delinquency concentrated in one building', severity: 'Medium', evidence: 'Delinquency reports reconciled to the rent roll', term: 'Collections covenant and downside case' },
      { title: 'In-place rents below market across the property', severity: 'Medium', evidence: 'Rent roll against current lease files', term: 'Confirmed value in the ledger, not price paid' },
      { title: 'Occupancy eroding over three years', severity: 'High', evidence: 'Five years of occupancy by month', term: 'A haircut on the occupancy the scenarios assume' },
      { title: 'A last-year NOI jump', severity: 'Medium', evidence: 'Five years of operating statements', term: 'Check one-off items and deferred repairs before pricing on the latest year' },
    ],
    deliverables: [
      { icon: 'ArrowLeftRight', title: 'An income bridge', body: 'From the memorandum to the rent roll, with the difference signed off.' },
      { icon: 'ClipboardList', title: 'A capex register per door', body: 'Every accepted maintenance finding with its evidence and cost range.' },
      { icon: 'Calculator', title: 'NOI and cap-rate scenarios', body: 'Run from stored inputs, so every change in price can be traced.' },
    ],
    faq: [
      { q: 'What does the multifamily pack read?', a: 'The rent roll and T-12, lease files, delinquency reports, utility bills and unit-condition inspections. The rent roll maps onto the same revenue ledger Pactlab uses for recurring revenue.' },
      { q: 'How much history does it read?', a: 'Up to five years of income, expenses, rent and occupancy, plus the T-12. Less is accepted: each figure says how many years it rests on, and a missing year is asked of the seller, never estimated. It flags occupancy erosion, expenses outpacing rent, and a last-year spike in NOI.' },
      { q: 'Does loss-to-lease raise the price we pay?', a: 'No. Upside from below-market rents is recorded as confirmed value — evidence that supports the price — and never as a reason to pay more.' },
      { q: 'How is capex handled?', a: 'Deferred maintenance per door is a priced finding. Once a reviewer accepts it, it becomes remediation in the valuation and a price adjustment or escrow in the terms.' },
    ],
  },

  'commercial-property': {
    headline: 'A building is worth the leases inside it.',
    subhead:
      'Office, retail and industrial assets are priced on lease income and how long it lasts. Pactlab recomputes each tenant’s rent from its lease, checks the recoveries the leases allow, maps the expiries over the hold and reads the condition report against the seller’s capex schedule. It never values the property.',
    illustrationAlt: 'Illustration of a commercial building, a lease rollover timeline and an environmental report.',
    pains: [
      { icon: 'ChartPie', title: 'A rent roll the leases do not support', body: 'An escalation applied too early, or a step nobody agreed, inflates NOI and the price on it.' },
      { icon: 'Hourglass', title: 'The biggest lease ends in year one', body: 'One tenant can carry four tenths of the rent and walk out six months after closing.' },
      { icon: 'ShieldAlert', title: 'A roof nobody budgeted', body: 'Condition reports flag work the seller’s capex schedule quietly leaves out.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The rent roll and every lease, CAM reconciliations by year, the seller’s capex schedule, the property condition assessment, the Phase I and the P&L by year.' },
      { step: 'Finding', text: 'Rent above the leases, recoveries short of them year after year, a dominant tenant expiring early in the hold, omitted capex and the obligations the buyer inherits, each citing its row or lease sentence.' },
      { step: 'Review', text: 'Reviewers decide each finding with the lease sentence, the reconciliation rows or the report page in view.' },
      { step: 'Valuation', text: 'NOI ÷ cap rate with a DCF alongside; omitted capex and inherited obligations reach the purchase-price bridge.' },
      { step: 'Deal terms', text: 'Price adjustments, closing credits for tenant improvements and commissions, renewal conditions and environmental indemnities.' },
    ],
    findings: [
      { title: 'Rent roll overstates rent against the leases', severity: 'High', evidence: 'Each lease’s initial rent and escalation, quoted, against the rent roll', term: 'NOI on the leases’ rent, priced at the cap rate' },
      { title: 'Largest tenant expires in year one of the hold', severity: 'High', evidence: 'The lease’s term and the stated closing, with the expiry profile by hold year', term: 'Rollover scenario or a renewal as a closing condition' },
      { title: 'Roof flagged by the condition report, missing from the capex schedule', severity: 'High', evidence: 'The condition report’s item and estimate against the seller’s schedule', term: 'Remediation cost on the purchase-price bridge' },
    ],
    deliverables: [
      { icon: 'FileText', title: 'The rent roll, verified', body: 'Every suite’s rent beside what its lease makes due, and the statements beside both.' },
      { icon: 'CalendarRange', title: 'An expiry profile over the hold', body: 'The share of rent expiring in each year from the stated closing.' },
      { icon: 'SlidersHorizontal', title: 'An obligations register', body: 'Unpaid tenant improvements, leasing commissions and committed capex, priced as a credit at closing.' },
    ],
    faq: [
      { q: 'Which property types does the pack cover?', a: 'Office, retail and industrial assets, single buildings and portfolios.' },
      { q: 'How are leases read?', a: 'Deterministically: each figure is read from one sentence of the lease and quoted, and code recomputes the rent from it. What no sentence states is shown as absent, never filled in, and a named reviewer decides every finding.' },
      { q: 'Does Pactlab value the property?', a: 'No. It reconciles the documents and the arithmetic — the rent roll, the leases, the recoveries, the capex schedule — and the reviewer sets the cap rate and the price.' },
    ],
  },

  hotels: {
    headline: 'A hotel trades on its flag and its competitive set.',
    subhead:
      'The franchise agreement, the brand’s property improvement plan and the STR report decide what a hotel is worth. Pactlab reads them against the deck and the owner’s budget, and prices what falls due before you sign.',
    illustrationAlt: 'Illustration of a hotel building, a RevPAR chart and a brand agreement.',
    pains: [
      { icon: 'ChartLine', title: 'A RevPAR index the STR report does not show', body: 'A deck can claim a fair share of the market the competitive set never gave.' },
      { icon: 'Stamp', title: 'A franchise that ends soon after closing', body: 'Renewing on the brand’s terms or re-flagging can land in the first years of ownership, with damages for leaving early.' },
      { icon: 'Hourglass', title: 'PIP work due before anyone budgets for it', body: 'The brand requires the renovation whoever owns the hotel; an unbudgeted item becomes the buyer’s cash.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The operating history by month, the STR report, the franchise and management agreements and their register, the PIP, the owner’s capex budget, the management presentation and the P&L by year.' },
      { step: 'Finding', text: 'Contradicted performance claims, a franchise ending early in the hold, unfunded PIP items, management terms that survive a sale and brand fees outgrowing rooms revenue, each citing its source.' },
      { step: 'Review', text: 'Reviewers decide each finding with the agreement clause, the STR rows or the P&L years in view.' },
      { step: 'Valuation', text: 'The STR report’s and the operating history’s figures feed the scenarios; the PIP lands as remediation.' },
      { step: 'Deal terms', text: 'Unfunded PIP items held back in escrow, and a franchise renewal or a management-agreement release as closing conditions.' },
    ],
    findings: [
      { title: 'The franchise ends 3 years after closing', severity: 'High', evidence: 'The agreement’s expiry and liquidated-damages clauses, against the stated closing', term: 'A renewal or a new franchise as a closing condition' },
      { title: 'PIP due within 12 months of closing and unbudgeted', severity: 'High', evidence: 'The PIP schedule against the owner’s capex budget', term: 'Escrow at the unfunded estimate' },
      { title: 'STR report contradicts the deck: RevPAR index', severity: 'High', evidence: 'The deck’s sentence against the STR report’s trailing twelve months', term: 'The STR figure in the scenarios' },
      { title: 'Brand fees growing faster than rooms revenue', severity: 'Medium', evidence: 'Every imported P&L year, fees against rooms revenue', term: 'Margin haircut in the valuation' },
    ],
    deliverables: [
      { icon: 'ClipboardList', title: 'A franchise and management register', body: 'Term against the closing, penalties for leaving early and terms that survive a sale, each with its clause.' },
      { icon: 'ChartLine', title: 'A performance claims register', body: 'Each RevPAR index, occupancy, ADR and RevPAR claim marked verified, contradicted or unverified against the reports.' },
      { icon: 'Handshake', title: 'Terms that carry the PIP', body: 'The PIP priced into the deal, and the unfunded near-term items held back.' },
    ],
    faq: [
      { q: 'What does the hotels pack read?', a: 'The operating history by month and the STR report as exports, the agreements register, the PIP schedule and capex budget, the P&L by year, and the franchise agreement, management agreement and deck as documents. Nothing is read from a live property-management system.' },
      { q: 'How is the property-improvement plan priced?', a: 'The whole PIP the franchise agreement estimates is a remediation finding. Items due within a year of closing that the owner’s budget does not fund are drafted as an escrow at the shortfall: a holdback, not a second price cut.' },
      { q: 'Does Pactlab judge the brand?', a: 'No. It reads documents, dates and arithmetic, and never opines on the flag’s worth or the market. Without a brand there are no franchise findings; the operating, PIP and management-agreement checks still apply.' },
    ],
  },

  'venture-raise': {
    headline: 'Walk into diligence knowing what the investor will find.',
    subhead:
      'Investors check the deck against billing, the cap table against the corporate record and the IP against the agreements. Venture Raise runs the same checks for the founder first, models every competing offer, and keeps what you find on your side until you choose to share it.',
    illustrationAlt: 'Illustration of a pitch deck metric checked against billing, a cap table and two term sheets side by side.',
    pains: [
      { icon: 'ChartLine', title: 'A deck number billing does not support', body: 'A headline metric the investor’s first check contradicts costs more credibility than any other finding.' },
      { icon: 'Layers', title: 'SAFEs that convert into more than you think', body: 'Caps, discounts and a forgotten MFN clause decide how much of the company the round really takes.' },
      { icon: 'FileLock', title: 'IP a contractor still owns', body: 'One agreement without an assignment becomes a closing condition.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Billing, the cap table, monthly cash and burn, the corporate record, contractor agreements, the SAFE register and the term sheets you have received.' },
      { step: 'Finding', text: 'The deck’s ARR is checked against billing and its runway against cash; SAFEs, the pool and the IP chain are checked against the documents. Every number in the deck becomes a claim: verified, contradicted or unverified.' },
      { step: 'Review', text: 'You decide what each finding means and fix what you can before an investor sees it. Strengths stay confidential until you choose to show them.' },
      { step: 'Valuation', text: 'Each offer runs through the round model: price per share, SAFE conversion at cap or discount, the pool shuffle in shares and percent, and the founders’ ownership after the round.' },
      { step: 'Deal terms', text: 'Liquidation preference and board composition are explained in plain language. Pactlab shows what a term does; the decision stays with you and your counsel.' },
    ],
    findings: [
      { title: 'Deck ARR above billed ARR', severity: 'High', evidence: 'Invoice lines against the deck’s headline metric', term: 'Correct the deck before the investor’s check' },
      { title: 'MFN SAFE takes a later, lower cap', severity: 'High', evidence: 'Cap table and the SAFE register', term: 'More conversion shares in every scenario' },
      { title: 'Contractor agreement without IP assignment', severity: 'High', evidence: 'The agreement in the data room', term: 'Confirmatory assignment before closing' },
    ],
    deliverables: [
      { icon: 'ListChecks', title: 'A claims register', body: 'Every deck number with its evidence and status.' },
      { icon: 'Handshake', title: 'Offers side by side', body: 'Each investor’s terms and what the founders own after each.' },
      { icon: 'EyeOff', title: 'An investor view', body: 'Verified numbers and the data room, with nothing confidential in it.' },
    ],
    faq: [
      { q: 'Who is this for?', a: 'Founders raising pre-seed, seed or Series A money from angels, incubators and accelerators, or venture funds — the founder is the Pactlab user.' },
      { q: 'Can I compare several investors?', a: 'Yes. Each investor’s bid is an offer in the same raise; the round model runs for every one and shows them side by side, without ranking them.' },
      { q: 'Does it give legal or financial advice?', a: 'No. It shows the mechanics and consequences of each term and the evidence behind each finding. Decisions stay with you and your advisers.' },
    ],
  },
  'multifamily-syndication': {
    headline: 'Test the offering against the property and the agreement.',
    subhead:
      'A syndication is two deals at once: the property the sponsor buys and the offering investors buy into. Pactlab diligences the property with the Multifamily pack, reads the PPM and operating agreement, recomputes the waterfall and checks every claim against its evidence.',
    illustrationAlt: 'Illustration of an apartment community, an offering memorandum and a distribution waterfall.',
    pains: [
      { icon: 'ChartLine', title: 'A projected IRR the waterfall cannot reach', body: 'The deck states a return; the operating agreement’s own terms, on the property’s own income, produce another.' },
      { icon: 'Receipt', title: 'Fees that only the agreement mentions', body: 'A fee in the operating agreement that the PPM summary leaves out changes what investors keep.' },
      { icon: 'History', title: 'Track-record claims with nothing behind them', body: 'A prior deal described in the deck with no actual returns on file is a claim, not a record.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The rent roll, T-12 and inspections run through the Multifamily pack; the PPM, operating agreement, deck and the sponsor’s prior-deal records are read with their source.' },
      { step: 'Finding', text: 'Fees, the preferred return and promote tiers are proposed from the documents with exact quotes. The waterfall is recomputed from the confirmed terms, and every mismatch is drafted as a finding.' },
      { step: 'Review', text: 'The sponsor confirms or corrects each extracted term; a reviewer accepts the findings and settles each claim as verified, contradicted or unverified.' },
      { step: 'Valuation', text: 'The property is priced on NOI and cap rate. Investor returns after pref and promote run on downside, base and upside paths, labelled as scenarios from stated assumptions.' },
      { step: 'Deal terms', text: 'Offering defects are corrected in the documents before investors see them; property findings carry into the price and terms with the seller, behind the wall.' },
    ],
    findings: [
      { title: 'Projected IRR above the recomputed waterfall', severity: 'High', evidence: 'Operating agreement terms on the T-12 income path', term: 'Correct the PPM and deck before the raise' },
      { title: 'Operating-agreement fee missing from the PPM', severity: 'High', evidence: 'The agreement’s fee clause against the PPM fee summary', term: 'Disclose the fee in the PPM' },
      { title: 'Prior-deal claim with no actuals', severity: 'Medium', evidence: 'The deck’s track-record statement against the prior-deal records', term: 'Unverified claim until actuals are supplied' },
    ],
    deliverables: [
      { icon: 'ListChecks', title: 'An offering claims register', body: 'Every material claim with its evidence and status.' },
      { icon: 'Calculator', title: 'A waterfall check', body: 'Stated against recomputed returns, with the conventions written out.' },
      { icon: 'ClipboardList', title: 'A track-record table', body: 'Prior deals, projected against actual, with absence shown as absence.' },
    ],
    faq: [
      { q: 'How is this different from the Multifamily pack?', a: 'The Multifamily pack is a two-party sale. A syndication adds the raise: the sponsor diligences the property, and the offering is diligenced against the property, the operating agreement and the sponsor’s record. The property checks are the Multifamily pack’s, unchanged.' },
      { q: 'Does Pactlab verify accreditation?', a: 'No. Pactlab makes no accreditation determination. It tracks each investor’s status and the evidence pointer from the specialist who verified it.' },
      { q: 'Is this legal advice or a securities offering service?', a: 'No. It is diligence support: it organises evidence and flags gaps for the parties and their counsel. It performs no securities-offering or broker-dealer function.' },
      { q: 'Can the seller see the raise?', a: 'No. The offering is the sponsor’s own side of the deal. The seller never sees the raise, and investors never see the acquisition negotiation.' },
    ],
  },
  'music-rights': {
    headline: 'Buy the royalties you can prove.',
    subhead:
      'A music catalog is bought for its royalty income, and the diligence fails in checkable ways: a hit with no assignment, splits that add up to 105%, grants authors can terminate during your hold. Pactlab builds the register from statements and registrations, models the income and quantifies the termination exposure.',
    illustrationAlt: 'Illustration of a music catalog: records, a royalty statement and a rights register.',
    pains: [
      { icon: 'FileLock', title: 'Income with no title behind it', body: 'A work earns on every statement, but nothing in the chain of title shows how the seller came to own it.' },
      { icon: 'Hourglass', title: 'Rights that can go home', body: 'Grants made decades ago become terminable under US copyright law, sometimes in the middle of the hold.' },
      { icon: 'Receipt', title: 'Income that is already spent', body: 'An unrecouped advance on the administrator’s ledger takes the royalties before they reach the owner.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The works register, writer splits, chain of title and royalty statements arrive as imports; statements, split sheets, agreements and lien searches are read with their source.' },
      { step: 'Finding', text: 'Deterministic checks draft title gaps, split mismatches, termination exposure, concentration, unrecouped advances, undisclosed liens and missing statement periods, each cited.' },
      { step: 'Review', text: 'Entries read from documents are confirmed or corrected by a person before they count; a reviewer accepts or rejects every finding.' },
      { step: 'Valuation', text: 'A royalty multiple on the trailing, decay-adjusted net income, with the termination exposure as its own line on the bridge.' },
      { step: 'Deal terms', text: 'Title gaps become a holdback, the exposed income a price reduction, and an undisclosed lien an indemnity, each traced to its source.' },
    ],
    findings: [
      { title: 'Hit work with no assignment on record', severity: 'High', evidence: 'The chain of title against the work’s statement income', term: 'Title holdback until the assignment is produced' },
      { title: 'Termination windows inside the hold', severity: 'High', evidence: 'Grant dates against §203 and §304 windows, on trailing income', term: 'Price reduction on the exposed share' },
      { title: 'Unrecouped advance left out of the summary', severity: 'High', evidence: 'The administrator’s ledger against the seller’s summary', term: 'Comes off the price' },
    ],
    deliverables: [
      { icon: 'ClipboardList', title: 'A works and rights register', body: 'Every work with its income, splits, title evidence and termination window.' },
      { icon: 'ChartLine', title: 'An income model', body: 'Trailing income by source and catalog age, with the decay adjustment written out.' },
      { icon: 'Hourglass', title: 'A termination exposure schedule', body: 'Which grants open inside the hold, and how much income stands behind them.' },
    ],
    faq: [
      { q: 'Does Pactlab tell me whether title is good?', a: 'No. It is diligence support, not legal advice: it organises the evidence and flags gaps in the chain of title for you and your counsel. It makes no determination that title is good.' },
      { q: 'Does it decide whether a termination notice is valid?', a: 'No. It computes the §203 and §304 windows from the grant dates, states its conventions and quantifies the income behind them. Whether a notice has been or could be validly served is for counsel.' },
      { q: 'Where do the income figures come from?', a: 'Only from royalty statements, registries and connected sources. A missing statement period is shown as a gap, never estimated.' },
      { q: 'Does growth raise the price?', a: 'No. The multiple applies to decay-adjusted income: declines reduce it and growth is never added. Verified growth and clean title are recorded as confirmed value.' },
    ],
  },
  'energy-generation': {
    headline: 'Price the liabilities before you inherit them.',
    subhead:
      'Plants and oil & gas interests trade on title chains, production and reserve data, contracts — and large, quantifiable obligations. Pactlab builds the asset and interest register, checks production against the reserve report and sets every remediation and retirement estimate against what the seller booked.',
    illustrationAlt: 'Illustration of a power plant, a well site and a liability schedule.',
    pains: [
      { icon: 'ShieldAlert', title: 'Obligations left off the schedule', body: 'An ash-pond closure plan sits in the data room, and the liability schedule books nothing for it.' },
      { icon: 'Hourglass', title: 'Acreage on a clock', body: 'Leases not held by production expire during the hold, and the value goes with them.' },
      { icon: 'Percent', title: 'Decimals that do not add up', body: 'A division order pays a decimal the lease royalty chain does not support, and the operator can claw it back.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Plant and interest registers, leases, production and the liability schedule arrive as imports; reserve reports, title opinions, permits and studies are read with their source.' },
      { step: 'Finding', text: 'Deterministic checks draft unbooked liabilities, ARO shortfalls, decline mismatches, lease expiry, decimal errors, PPA cliffs, title breaks and compliance capex gaps, each cited.' },
      { step: 'Review', text: 'Entries read from reports are confirmed or corrected by a person before they count; a reviewer accepts or rejects every finding.' },
      { step: 'Valuation', text: 'A reserve-based DCF for the interests and $/kW plus contract coverage for the plants, through the standard bridge.' },
      { step: 'Deal terms', text: 'Unbooked remediation becomes a price reduction, the ARO shortfall an escrow and a title break a cure period or holdback, each traced to its source.' },
    ],
    findings: [
      { title: 'Ash-pond closure missing from the liability schedule', severity: 'High', evidence: 'The closure plan’s estimate against the seller’s schedule', term: 'Remediation cost off the price' },
      { title: 'Retirement obligation 40% under-booked', severity: 'High', evidence: 'The decommissioning study against the booked ARO', term: 'Escrow sized at the shortfall' },
      { title: 'A quarter of the acreage expiring inside the hold', severity: 'High', evidence: 'The lease schedule’s terms and production status', term: 'A drag on the exposed share' },
    ],
    deliverables: [
      { icon: 'ClipboardList', title: 'An asset and interest register', body: 'Every plant and interest with its contract, lease, decimal and production.' },
      { icon: 'ChartLine', title: 'A production and reserves view', body: 'Actual decline against the report’s assumption; reserves as the engineers state them.' },
      { icon: 'ShieldAlert', title: 'A liability schedule, checked', body: 'Every remediation and retirement estimate against what the seller booked, with the gap.' },
    ],
    faq: [
      { q: 'Does Pactlab estimate reserves?', a: 'No. Reserve figures come only from the third-party engineering report, cited as such and confirmed by a person. A missing report is shown as a gap, never filled in.' },
      { q: 'Does it tell me whether title is good?', a: 'No. It is diligence support, not legal, engineering or regulatory advice: it organises the evidence and flags breaks in the chain of title for you and your counsel. It makes no title determination.' },
      { q: 'Where do the liability figures come from?', a: 'Only from reports, permits and the seller’s schedule. Pactlab compares the evidence’s estimate with what was booked; it never estimates a liability itself.' },
      { q: 'Does clean title or an over-booked ARO raise the price?', a: 'No. Verified cushions are recorded as confirmed value, never as a price increase.' },
    ],
  },
  'law-firm': {
    headline: 'In most states the buyer cannot own the practice. Check the line the deal depends on.',
    subhead:
      'A PE platform buys a law firm through a management services organization that owns everything except the practice, beside a lawyer-owned professional entity. Pactlab reads the two-entity map, the fee export, the partner register, the conflicts check and the trust records you supply, and checks the economics against the line between the two — documents, rows and arithmetic, never a legal conclusion.',
    illustrationAlt: 'Illustration of a scale of justice between two entities, a falling realization line and a ledger of trust account months.',
    pains: [
      { icon: 'Landmark', title: 'Practice economics on the wrong side of the line', body: 'Lawyers on the management company’s payroll in a state that keeps them with the practice.' },
      { icon: 'Activity', title: 'Growth that hides a falling realization', body: 'Fees rise every year while each hour bills for less, and a single year shows nothing.' },
      { icon: 'UserMinus', title: 'Rainmakers held by a non-compete', body: 'Two originators bring most of the work, and the covenant that is meant to keep them is largely unenforceable against lawyers.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The office register, two-entity map, fees by client and originator, ageing, panel rates, partner register, conflicts check, trust reconciliations and the P&L by year arrive as imports; the management services agreement and malpractice policy are read with their source. Partners appear only by pseudonymous reference.' },
      { step: 'Finding', text: 'Deterministic checks draft practice items on the MSO’s side by state, the MSA fee basis and termination, realization and collection by year, fee mix, carrier concentration and panel rates, origination and retention, open adverse conflicts, trust reconciliation gaps, tail cover and bar records, each cited to the rows or the page.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; whether a structure complies, a covenant holds or a conflict can be waived stays with counsel.' },
      { step: 'Valuation', text: 'Valuation methods apply unchanged, with the latest year’s realization, carrier concentration and origination as scenario inputs.' },
      { step: 'Deal terms', text: 'Structure cures and conflict resolution as closing conditions, retention through MSO equity, compensation commitments or earn-outs, and tail cover bought before closing.' },
    ],
    findings: [
      { title: 'Revenue growing while realization falls, four years running', severity: 'High', evidence: 'Fees billed against the standard value of the time, year by year, every year’s rows cited', term: 'The latest year’s realization in the scenarios' },
      { title: 'Two originators carry most of the work, both over 60, held by non-competes', severity: 'High', evidence: 'Origination from the fee export against the partner register', term: 'MSO equity, a compensation commitment or an earn-out tied to the book' },
      { title: 'Trust account months not reconciled', severity: 'High', evidence: 'The three-way reconciliations, month by month', term: 'The missing reconciliations before signing' },
      { title: 'Lawyers on the MSO’s payroll in a California office', severity: 'High', evidence: 'The two-entity map against the office register', term: 'Moved to the practice as a closing condition' },
    ],
    deliverables: [
      { icon: 'Landmark', title: 'A two-entity map you can rely on', body: 'Every item on its side of the line, with the regime of each office’s state.' },
      { icon: 'Activity', title: 'Revenue quality by year', body: 'Realization, collection, fee mix and carrier panels, each year’s figure cited to its rows.' },
      { icon: 'ShieldCheck', title: 'Compliance records in one place', body: 'Conflicts, trust reconciliations, tail cover and bar standing, with what is missing shown as missing.' },
    ],
    faq: [
      { q: 'Does Pactlab say whether the structure is lawful?', a: 'No. It reads which items sit with the management company and which with the practice, and the regime each office’s state sets as the pack records it — the standard prohibition, Arizona’s alternative business structures or Utah’s sandbox. Whether the structure complies, and how to cure it, is for counsel.' },
      { q: 'Why is a non-compete not treated as retention?', a: 'Most states adopt a version of ABA Model Rule 5.6, which bars agreements restricting a lawyer’s right to practise after leaving, so covenants are largely unenforceable against lawyers. The pack reads what retains a rainmaker economically — MSO equity or a compensation commitment — and drafts a retention case that rests on a covenant alone as a finding.' },
      { q: 'How is people data handled?', a: 'Partners and originators appear only by pseudonymous reference, with age, tenure and bar status from the register; never a name, bar number or pay, and nothing about them reaches a model.' },
      { q: 'How do the findings reach the deal?', a: 'As scenario inputs and adjustments in the valuation, and as closing conditions, retention structures and indemnities in the terms, each linked to its finding and accepted by a person.' },
    ],
  },

  'startup-spv': {
    headline: 'Pool the money on a round that adds up.',
    subhead:
      'An SPV organizer answers to every investor for two things: the startup’s round and the vehicle’s own terms. Pactlab recomputes the cap table with every SAFE converted, checks each deck claim against its evidence, recomputes fee and carry from the operating agreement, and publishes to investors only what you choose to share.',
    illustrationAlt: 'Illustration of a pooled vehicle: several investors joining into one line on a startup’s cap table.',
    pains: [
      { icon: 'Calculator', title: 'A cap table that does not add up', body: 'The round summary forgets that the SAFEs convert, so the vehicle owns less than everyone was told.' },
      { icon: 'Percent', title: 'Terms that changed on the way', body: 'The operating agreement says 20% carry; the summary investors signed up on says 15%.' },
      { icon: 'FileLock', title: 'Side deals and eligibility', body: 'A side letter waives one investor’s fee, and one investor in a 506(c) vehicle was never verified.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The startup’s billing, cap table and cash come in as imports; the round summary, SAFEs, operating agreement, investor summary, side letters and Form D are read with their source.' },
      { step: 'Finding', text: 'Deterministic checks draft cap-table and round-math gaps, contradicted or unsupported claims, fee and carry mismatches, undisclosed side letters, accreditation gaps and a missing Form D, each cited.' },
      { step: 'Review', text: 'A reviewer accepts or rejects every finding; the claims register shows each deck claim as verified, contradicted or unverified.' },
      { step: 'Valuation', text: 'The round’s pre-money recomputed from the price and the share count, and net-of-fees return scenarios on the exit paths you state.' },
      { step: 'Deal terms', text: 'What you publish to investors is a frozen, versioned snapshot: the claims register, the round check, the vehicle economics and the scenarios — nothing else.' },
    ],
    findings: [
      { title: 'Post-round shares miss the SAFE conversion', severity: 'High', evidence: 'The cap table with every SAFE converted against the round summary', term: 'Correct the summary before the vehicle commits' },
      { title: 'Carry differs from the investor summary', severity: 'High', evidence: 'The operating agreement against the summary of terms', term: 'Correct and re-disclose to investors' },
      { title: 'Undisclosed fee waiver in a side letter', severity: 'High', evidence: 'The side letter against the summary’s disclosure', term: 'Disclose to every investor, or withdraw it' },
    ],
    deliverables: [
      { icon: 'Calculator', title: 'A round verification', body: 'Every conversion, the pre-money and the post-round count recomputed, with pro-rata rights per instrument.' },
      { icon: 'Percent', title: 'A vehicle economics check', body: 'Fee load and carry from the operating agreement, set against what investors were told.' },
      { icon: 'EyeOff', title: 'A published investor view', body: 'Versioned and frozen; one investor’s terms never appear in another’s view.' },
    ],
    faq: [
      { q: 'Does Pactlab verify accreditation?', a: 'No. Accreditation is tracked, not determined: you record what a verification specialist found, with a link and an evidence pointer, and the checks flag gaps for you and your counsel.' },
      { q: 'Is this legal or securities advice?', a: 'No. It is diligence support only: Pactlab performs no securities-offering, broker-dealer or investment-adviser function. It organises the evidence and flags gaps for the parties and their counsel.' },
      { q: 'Can investors see each other or the side letters?', a: 'No. Each investor sees their own seat and the investor view you publish; side letters, other investors and your own analysis never enter it. The startup never sees the investor list.' },
      { q: 'Are the return scenarios a forecast?', a: 'No. They are computed from exit paths you state, net of the vehicle’s fees and carry, and labelled as scenarios — never a projection or a promise.' },
    ],
  },
  'small-clinics': {
    headline: 'In a small clinic, the risk sits with one owner, one referrer and one lease.',
    subhead:
      'Small clinics trade on the same evidence as larger provider groups, but the risks concentrate. Pactlab reads the collections, credentials and payer contracts as the healthcare pack does, then recomputes how much the selling owner delivers, where the patients come from and how long the premises are secured — documents, dates and arithmetic, never clinical or legal judgment.',
    illustrationAlt: 'Illustration of a small clinic, a provider schedule in aggregate and a billing report.',
    pains: [
      { icon: 'UserRound', title: 'The owner is the highest-margin service', body: 'The selling owner is the only provider of the most profitable line, and no associate covers it.' },
      { icon: 'Link2', title: 'One referrer sends most of the patients', body: 'More than half the visits come from one hospital or practice; if it stops referring, volume falls.' },
      { icon: 'KeyRound', title: 'A lease that ends soon after closing', body: 'The term runs out a year or so after closing, with no renewal option and the landlord’s consent needed to assign.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'Remittances, collections by clinician, the credentialing and payer contract registers, service lines by provider, visits by referral source, patient volume, the equipment schedule and the P&L by year arrive as imports; the memorandum, the lease, licence verifications and policies are read with their source.' },
      { step: 'Finding', text: 'Deterministic checks draft a service line only the owner delivers, an owner share with no succession on file, a dominant referral source, a short lease without renewal, consent to assign, costs outpacing revenue, coding above policy and aged equipment, each cited to the rows or the page.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; nothing is decided by the software.' },
      { step: 'Valuation', text: 'DCF scenarios, with accepted findings on the purchase-price bridge: owner and referral dependence as haircuts the reviewer prices, relocation risk and equipment replacement as adjustments.' },
      { step: 'Deal terms', text: 'A transition agreement or an earn-out tied to the owner’s line, the landlord’s consent or a new lease as a closing condition, each traced to its source.' },
    ],
    findings: [
      { title: '58% of visits come from one referral source', severity: 'High', evidence: 'Visits by referral source, recomputed from the schedule export', term: 'A haircut on the visits the price assumes' },
      { title: 'The lease ends 14 months after closing with no renewal option', severity: 'High', evidence: 'The lease’s end date and renewal sentence, against the stated closing date', term: 'Relocation or renegotiation risk priced, or a new lease as a closing condition' },
      { title: 'The selling owner is the only provider of the highest-margin service line', severity: 'High', evidence: 'Service lines by provider, with margins after direct costs', term: 'A transition agreement or an earn-out' },
    ],
    deliverables: [
      { icon: 'Users', title: 'The owner, in figures', body: 'The selling owner’s share of visits and collections, and the service lines only they deliver.' },
      { icon: 'KeyRound', title: 'The premises, read from the lease', body: 'Term left after closing, renewal and assignment, each with its quoted sentence.' },
      { icon: 'TrendingUp', title: 'The P&L across every year', body: 'Revenue, margins and supplies, laboratory, clinical staff and occupancy costs against revenue, year by year.' },
    ],
    faq: [
      { q: 'How does this relate to the healthcare pack?', a: 'It is the healthcare pack scaled to a few sites. The remittance, credentialing and payer contract checks run exactly as they do there; the small-clinics pack adds the owner-operator, referral and lease checks.' },
      { q: 'How is provider data handled?', a: 'Providers, including the selling owner, appear only as pseudonymous references such as P01. Their figures stay in deterministic code and are never sent to a model.' },
      { q: 'Does it judge whether a referral arrangement or a lease is lawful?', a: 'No. It reports shares, dates and the sentences the documents contain. Clinical and legal judgment is for your clinicians and counsel.' },
      { q: 'Which clinics does it cover?', a: 'Physician, dental, veterinary and therapy clinics of a few sites.' },
      { q: 'What about a dental practice sold into a DSO?', a: 'Switch on the dental practice variant for the deal. The clinics checks run as they are; the variant adds production by owner, associate and hygiene, the PPO write-off rate and fee-schedule dependence, active patients and hygiene recall across the years, associate concentration against what retains each associate, malpractice cover and board standing, and the two-entity structure: which assets, contracts, staff and economics the DSO holds, which the dentist-owned practice holds, and the services agreement between them, read against each state’s ownership rules as your counsel states them. Pactlab never decides what a state’s law is.' },
    ],
  },

  hospitals: {
    headline: 'A hospital is its cost reports, its payer contracts, its medical staff and its plant.',
    subhead:
      'Hospitals carry evidence no other business does. Pactlab reconciles the filed cost reports against the deck and the financial statements, reads every material payer agreement against the closing, checks the medical staff’s licences and privileges department by department, and sets capex against revenue across every year — documents, dates and arithmetic, never a survey prediction or a view on care.',
    illustrationAlt: 'Illustration of a hospital building, a payer-mix chart and an accreditation certificate.',
    pains: [
      { icon: 'Activity', title: 'A deck the cost reports do not support', body: 'The deck’s occupancy is well above what the filed cost report’s patient days and bed days give.' },
      { icon: 'CalendarRange', title: 'The largest payer’s contract ends after closing', body: 'The agreement behind most of the revenue expires months into the first year of ownership.' },
      { icon: 'Building2', title: 'Deferred capex behind a modern-plant claim', body: 'Capex falls a little every year, so no single year looks wrong, while the deck calls the plant modern.' },
    ],
    walkthrough: [
      { step: 'Evidence', text: 'The filed cost reports, payer mix, the payer contract register, the medical-staff roster and register, census, capex by year and the P&L by year arrive as imports; the deck, accreditation record, payer agreements, credential verifications, facility condition assessment and quality reports are read with their source.' },
      { step: 'Finding', text: 'Deterministic checks draft cost-report claims contradicted or verified, a material payer agreement ending within a year of closing, a department whose privileges lapse together, capex falling against a modern-plant claim and quality claims against the reports, each cited to the rows or the page.' },
      { step: 'Review', text: 'A named reviewer accepts, rejects or asks for support on every finding; the claims register shows each deck claim as verified, contradicted or unverified.' },
      { step: 'Valuation', text: 'Payer-mix-adjusted EBITDA and DCF scenarios, with committed regulatory capex and deferred plant work on the purchase-price bridge.' },
      { step: 'Deal terms', text: 'A payer renewal or re-credentialing as closing conditions, the accreditation application on a change of ownership, and capex escrows, each traced to its source.' },
    ],
    findings: [
      { title: 'The largest payer’s contract ends 7 months after closing', severity: 'High', evidence: 'The payer contract register and the agreement’s own expiry, against the stated closing date', term: 'A rate sensitivity priced, or a renewal as a closing condition' },
      { title: 'Cost report contradicts the deck on occupancy', severity: 'High', evidence: 'Patient days on bed days available from the filed cost report, against the deck’s figure', term: 'Carry the cost report’s figure in the scenarios' },
      { title: 'Orthopaedics: four physicians’ privileges lapsed together', severity: 'High', evidence: 'The medical-staff register and the verification report, by pseudonymous reference', term: 'Re-credentialing as a closing condition' },
    ],
    deliverables: [
      { icon: 'Activity', title: 'A cost-report reconciliation', body: 'Occupancy, payer mix and costs from the filed reports, against the deck and the P&L, year by year.' },
      { icon: 'BadgeCheck', title: 'A medical-staff register', body: 'Licences and privileges by department at the analysis date, with the departments that lapse together.' },
      { icon: 'Coins', title: 'Payer-mix-adjusted EBITDA', body: 'Earnings adjusted for payer mix, with regulatory capex and deferred plant work as remediation.' },
    ],
    faq: [
      { q: 'How does this relate to the healthcare pack?', a: 'It extends it. The medical-staff and payer contract registers are the healthcare pack’s, read at hospital scale; the hospitals pack adds the cost reports, the plant’s capex trend and published quality ratings.' },
      { q: 'Does this involve patient data or judge the quality of care?', a: 'No. The pack works from cost reports, payer, census and register evidence in aggregate, with physicians by pseudonymous reference only. It compares quality ratings with the reports supplied; it never predicts a survey outcome or assesses care.' },
      { q: 'How are regulatory capex and deferred plant work handled?', a: 'As priced findings. Once accepted, they are remediation in the valuation and an escrow or price adjustment in the terms.' },
    ],
  },
};

/** Industries with a story (and so a page). A pack can be defined in `INDUSTRIES` before its page is written (ADR 0008). */
export const WRITTEN_INDUSTRIES = INDUSTRIES.filter((industry) => industry.slug in INDUSTRY_STORIES);

/**
 * The packs on sale (Kumar, 2026-11-01): Software & SaaS and Multifamily, then
 * Venture Raise (2026-11-09), with the others released one at a time after testing (Fintech with its
 * payments and licence checks, T-159, 2026-11-26; Healthcare, T-160; Small clinics with its owner, referral and
 * lease checks, T-161, 2026-11-26; IT & professional services with its realization, concentration and covenant checks, T-167; Telecom & media with its subscriber, rights-window and concentration checks, T-168; Hospitals with its cost-report, payer-contract, medical-staff, plant and quality checks, T-162). Same list as the
 * app's RELEASED_COMPANY_TYPES (packages/domain/src/packs/release.ts).
 */
export const RELEASED_INDUSTRY_SLUGS: readonly string[] = ['software-saas', 'multifamily', 'venture-raise', 'music-rights', 'energy-generation', 'startup-spv', 'fintech', 'healthcare', 'small-clinics', 'pharma-biotech', 'ecommerce-dtc', 'professional-services', 'telecom-media', 'hospitals', 'commercial-property', 'hotels'];

/** An environment's copy of the site (dev, qa) previews every written pack, for testing before release. */
export const PACK_PREVIEW = process.env['NEXT_PUBLIC_PACK_PREVIEW'] === 'true';

/** Industries the site shows: written, and released (or previewed). Index, navigation, footer, sitemap and llms.txt read this. */
export const PUBLISHED_INDUSTRIES = WRITTEN_INDUSTRIES.filter((industry) => PACK_PREVIEW || RELEASED_INDUSTRY_SLUGS.includes(industry.slug));

/** Whether a link may be shown: anything that is not an industry page, or a published industry's page. */
export function isPublishedHref(href: string): boolean {
  const match = /^\/industries\/([^/]+)/.exec(href);
  return !match || PUBLISHED_INDUSTRIES.some((industry) => industry.slug === match[1]);
}
