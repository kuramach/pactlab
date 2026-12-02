import { WORKING_LANGUAGES, type WorkingLanguage } from '@pactlab/contracts';
import { DEAL_PHASE_LABELS, formatDate, formatDateTime, QOE_DISCLAIMER, type DealPhase } from '@pactlab/domain';

/**
 * Generated documents in the pact's working language (T-174c, ADR 0067 addendum). One typed catalog
 * per language for the report, the IC pack, the term sheet and the letter of intent; English is the
 * source. A language missing a string fails typecheck (`satisfies`), and the enumeration maps are
 * checked key for key by a test, so nothing falls back to English string by string (ADR 0064).
 *
 * Only Pactlab's own wording is translated. What people entered in the pact (finding titles, notes,
 * claims, names) is printed as written, and every translated document says so, naming its source
 * language. Amounts and dates go through the shared formatter in the language's locale (T-170): money
 * stays in the pact's own currency.
 */
export const DOCUMENT_LANGUAGES = WORKING_LANGUAGES;
export type DocumentLanguage = WorkingLanguage;

/** The language Pactlab's templates are written in; every other catalog is a translation of it. */
export const SOURCE_LANGUAGE: DocumentLanguage = 'en';

const isDocumentLanguage = (value: string): value is DocumentLanguage => (DOCUMENT_LANGUAGES as readonly string[]).includes(value);

/** The first offered language among the candidates, in order (the pact's, the organization's, the reader's), else English. */
export function resolveDocumentLanguage(...candidates: readonly (string | null | undefined)[]): DocumentLanguage {
  for (const candidate of candidates) {
    const language = candidate?.trim().toLowerCase().split(/[-_]/)[0];
    if (language && isDocumentLanguage(language)) return language;
  }
  return SOURCE_LANGUAGE;
}

type Enum = Readonly<Record<string, string>>;

export interface DocumentCopy {
  readonly language: DocumentLanguage;
  /** The formatter's locale; undefined keeps the formatter's own defaults (en-US, en-IN for rupees), so English is unchanged. */
  readonly locale: string | undefined;
  /** A calendar date from an ISO timestamp or date. */
  readonly date: (iso: string) => string;
  /** A timestamp, in UTC. */
  readonly stamp: (date: Date) => string;
  /** The line a translated document carries, naming its source language; null on the source. */
  readonly translatedFrom: string | null;
  /** The line under a customer brand (T-123): the Pactlab icon, then this. */
  readonly preparedWith: string;
  readonly phases: Readonly<Record<DealPhase, string>>;
  readonly stages: Enum;
  readonly termTitles: Enum;
  readonly report: {
    readonly titles: { readonly pact: (pact: string) => string; readonly ic: (pact: string) => string; readonly executive: string; readonly executiveSubtitle: (organization: string) => string };
    readonly sides: { readonly BUYER: string; readonly SELLER: string };
    readonly cover: {
      readonly organization: string;
      readonly version: string;
      readonly dataAsOf: string;
      readonly generated: string;
      readonly generatedBy: (when: string, name: string) => string;
      readonly snapshot: string;
    };
    readonly footer: (input: { title: string; version: number; dataAsOf: string; organization: string; page: number; pages: number }) => string;
    readonly none: string;
    readonly overview: {
      readonly heading: string;
      readonly pact: string;
      readonly target: string;
      readonly parties: string;
      readonly buyer: string;
      readonly seller: string;
      readonly phaseStage: string;
      readonly viewpoint: string;
      readonly baseCurrency: string;
    };
    readonly ic: {
      readonly heading: string;
      readonly decisionAsked: string;
      readonly decisionAskedValue: string;
      readonly findings: string;
      readonly findingsValue: (accepted: number, inReview: number) => string;
      readonly largest: string;
      readonly noneLargest: string;
      readonly blocker: string;
      readonly noBlockers: string;
    };
    readonly committee: {
      readonly heading: string;
      readonly pack: string;
      readonly submitted: string;
      readonly decision: string;
      readonly note: string;
      readonly awaiting: string;
      readonly condition: (status: string, text: string) => string;
      readonly decisions: Enum;
      readonly conditionStatuses: Enum;
    };
    readonly evidence: {
      readonly heading: string;
      readonly document: string;
      readonly dataClass: string;
      readonly intake: string;
      readonly added: string;
      readonly noDocuments: string;
      readonly source: string;
      readonly provider: string;
      readonly records: string;
      readonly lastSync: string;
      readonly noSources: string;
      readonly dataClasses: Enum;
    };
    readonly findings: {
      readonly heading: string;
      readonly finding: string;
      readonly direction: string;
      readonly status: string;
      readonly severity: string;
      readonly impact: string;
      readonly withdrawn: (title: string) => string;
      readonly undecided: string;
      readonly neutral: string;
      readonly confirms: (driver: string) => string;
      readonly empty: string;
      readonly directions: Enum;
      readonly statuses: Enum;
      readonly severities: Enum;
      readonly pricedTypes: Enum;
    };
    readonly claims: { readonly heading: string; readonly claim: string; readonly status: string; readonly source: string; readonly why: string; readonly statuses: Enum };
    readonly valuation: {
      readonly heading: string;
      readonly pricedAs: string;
      readonly scenarioCase: (scenarioCase: string) => string;
      readonly notRun: string;
      readonly method: (method: string, multiple: string | null, ranOn: string) => string;
      readonly bridge: string;
      readonly amount: string;
      readonly equityPurchasePrice: string;
      readonly heldBack: string;
      readonly cashAtClose: string;
      readonly asking: string;
      readonly confirmedValue: string;
      readonly cases: Enum;
      readonly methods: Enum;
      /** Bridge lines Pactlab names itself, by kind; a balance-sheet item's own label is printed as entered. */
      readonly bridgeLines: Enum;
    };
    readonly qoe: {
      readonly heading: string;
      readonly disclaimer: string;
      readonly method: (engine: string) => string;
      readonly schedule: (period: string) => string;
      readonly line: string;
      readonly amount: string;
      readonly source: string;
      readonly imported: (files: string, rows: number, from: string | null, to: string | null) => string;
      readonly revenue: string;
      readonly costOfRevenue: string;
      readonly operatingExpenses: string;
      readonly ebitda: string;
      readonly reported: string;
      readonly reportedConflict: string;
      readonly adjustment: (label: string, category: string) => string;
      readonly addBack: (label: string, status: string, treatment: string) => string;
      readonly adjusted: string;
      readonly adjustedSource: string;
      readonly seller: string;
      readonly sellerSource: string;
      readonly flag: (flag: string) => string;
      readonly register: string;
      readonly registerAddBack: string;
      readonly claimed: string;
      readonly registerStatus: string;
      readonly counted: string;
      readonly rationale: string;
      readonly registerLine: (label: string, period: string, recurring: boolean) => string;
      readonly excluded: string;
      readonly sellerSaid: (rationale: string) => string;
      readonly claimCite: (cite: string) => string;
      readonly verifiedAgainst: (cite: string) => string;
      readonly reviewer: (included: boolean, reason: string) => string;
      readonly noAddBacks: string;
      readonly workingCapital: string;
      readonly periodEnd: string;
      readonly currentAssets: string;
      readonly currentLiabilities: string;
      readonly netWorkingCapital: string;
      readonly average: string;
      readonly seasonalRange: string;
      readonly rangeValue: (low: string, lowOn: string, high: string, highOn: string) => string;
      readonly drivers: string;
      readonly driver: (label: string, range: string) => string;
      readonly peg: string;
      readonly derivation: string;
      readonly pegNote: string;
      readonly page: (document: string, page: number, quote: string) => string;
      readonly document: string;
      readonly categories: Enum;
      readonly statuses: Enum;
    };
    readonly terms: {
      readonly heading: string;
      readonly none: string;
      readonly version: string;
      readonly versionValue: (version: number, agreedOn: string | null) => string;
      readonly term: string;
      readonly amount: string;
      readonly response: string;
      readonly responseValue: (decision: string, counter: string | null) => string;
      readonly decisions: Enum;
    };
    readonly financing: {
      readonly heading: string;
      readonly note: string;
      readonly bidder: string;
      readonly posture: string;
      readonly coverage: string;
      readonly coverageOf: (total: string, price: string, agreed: boolean) => string;
      readonly earnest: string;
      readonly commitmentBy: string;
      readonly source: string;
      readonly amount: string;
      readonly status: string;
      readonly backing: string;
      readonly documented: string;
      readonly attested: string;
      readonly open: (blocker: string) => string;
      readonly kinds: Enum;
      readonly statuses: Enum;
    };
    readonly postClose: { readonly heading: string; readonly action: string; readonly status: string; readonly due: string; readonly statuses: Enum };
    readonly executive: {
      readonly heading: string;
      readonly pacts: string;
      readonly pactsValue: (total: number, pre: number, diligence: number, post: number) => string;
      readonly value: string;
      readonly exposure: string;
      readonly traces: string;
      readonly asBuyer: string;
      readonly asSeller: string;
      readonly pact: string;
      readonly phase: string;
      readonly asking: string;
      readonly priced: string;
      readonly findings: string;
      readonly next: string;
      readonly findingsValue: (risks: number, cushions: number, neutral: number, undecided: number) => string;
      readonly toReview: (count: number) => string;
      readonly awaiting: string;
      readonly active: (on: string) => string;
      readonly topRisks: (pact: string) => string;
      readonly empty: string;
    };
  };
  /** The seller of record when a trust holds the seller's interest (T-122): the party, and the trustee who signs for it. Names are quoted as recorded. */
  readonly sellerOfRecord: {
    readonly trust: (trust: string, trustee: string) => string;
    readonly trusteeSigns: (person: string, trust: string) => string;
  };
  readonly termSheet: {
    readonly title: string;
    readonly documentTitle: (pact: string, version: number) => string;
    readonly buyer: (name: string) => string;
    readonly seller: (name: string) => string;
    readonly agreed: (version: number, on: string) => string;
    readonly terms: string;
    readonly term: (title: string, amount: string, financingBy: string | null) => string;
    readonly notice: string;
    readonly forBuyer: (name: string) => string;
    readonly forSeller: (name: string) => string;
  };
  readonly loi: {
    readonly title: string;
    readonly documentTitle: (version: number) => string;
    readonly versionLine: (version: number, on: string) => string;
    readonly parties: (buyer: string, seller: string, pact: string) => string;
    readonly nonBindingHeading: string;
    readonly nonBindingNote: string;
    readonly bindingHeading: string;
    readonly bindingNote: string;
    readonly forBuyer: (name: string) => string;
    readonly forSeller: (name: string) => string;
    readonly price: string;
    readonly priceLine: (title: string, amount: string, version: number, on: string) => string;
    readonly priceAgreed: (version: number, on: string) => string;
    readonly structure: string;
    readonly otherTerm: (title: string, amount: string, financingBy: string | null, note: string | null) => string;
    readonly noOtherTerms: string;
    readonly diligence: string;
    readonly diligenceLine: (days: number) => string;
    readonly timeline: string;
    readonly timelineBy: (date: string) => string;
    readonly timelineOpen: string;
    readonly conditions: string;
    readonly noObligation: string;
    readonly noObligationLine: string;
    readonly exclusivity: string;
    readonly exclusivityLine: (days: number) => string;
    readonly confidentiality: string;
    readonly confidentialityLine: string;
    readonly governingLaw: string;
    readonly governingLawLine: (law: string) => string;
    readonly toBeFilled: string;
    readonly expenses: string;
    readonly counterparts: string;
    readonly counterpartsLine: string;
    readonly termination: string;
    readonly terminationLine: string;
    readonly signatureNote: string;
    readonly notice: string;
    /** The default wording of the expenses field and the closing conditions, as the drafting side first sees them. */
    readonly defaultExpenses: string;
    readonly defaultConditions: readonly string[];
  };
}

const iso = (value: string) => value.slice(0, 10);
const humanize = (value: string) => value.replace(/_/g, ' ').toLowerCase();

/** The English label of an enumeration value, or the value itself, humanized, when no catalog names it. */
export function enumLabel(map: Enum, value: string): string {
  return map[value] ?? humanize(value);
}

/** Dates in a translated document, in its locale; UTC as stored. */
export function localDates(locale: string): Pick<DocumentCopy, 'date' | 'stamp'> {
  return {
    date: (value) => formatDate(value.length === 10 ? `${value}T00:00:00Z` : value, { locale }),
    stamp: (value) => `${formatDateTime(value, { locale })} UTC`,
  };
}

export const EN_DOCUMENTS = {
  language: 'en',
  locale: undefined,
  date: iso,
  stamp: (date) => `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  translatedFrom: null,
  preparedWith: 'Prepared with Pactlab',
  phases: DEAL_PHASE_LABELS,
  stages: { SCREENING: 'screening', DILIGENCE: 'diligence', NEGOTIATION: 'negotiation', SIGNED: 'signed', CLOSED: 'closed' },
  termTitles: {
    PURCHASE_PRICE: 'Purchase price',
    PRICE_REDUCTION: 'Price reduction',
    REMEDIATION_COST: 'Remediation cost',
    ESCROW: 'Escrow holdback',
    INDEMNITY: 'Specific indemnity',
    RETENTION: 'Retention holdback',
    EARNOUT: 'Earnout',
    SELLER_FINANCING: 'Seller note',
    FINANCING_CONTINGENCY: 'Financing contingency',
    WORKING_CAPITAL_PEG: 'Working-capital peg (target net working capital)',
  },
  report: {
    titles: { pact: (pact) => `Pact report: ${pact}`, ic: (pact) => `Investment committee pack: ${pact}`, executive: 'Executive report', executiveSubtitle: (organization) => `All pacts · ${organization}` },
    sides: { BUYER: 'Buyer side', SELLER: 'Seller side' },
    cover: {
      organization: 'Organization',
      version: 'Report version',
      dataAsOf: 'Data as of',
      generated: 'Generated',
      generatedBy: (when, name) => `${when} by ${name}`,
      snapshot: 'A snapshot: figures are as they stood at "data as of". Later versions never change this one. Projections and valuations are under the stated assumptions, not predictions. Confidential.',
    },
    footer: ({ title, version, dataAsOf, organization, page, pages }) => `${title} · v${version} · Data as of ${dataAsOf} · Confidential: ${organization} · Page ${page} of ${pages}`,
    none: 'None.',
    overview: { heading: 'Overview', pact: 'Pact', target: 'Target', parties: 'Parties', buyer: 'Buyer', seller: 'Seller', phaseStage: 'Phase · stage', viewpoint: 'Viewpoint', baseCurrency: 'Base currency' },
    ic: {
      heading: 'For the investment committee',
      decisionAsked: 'Decision asked',
      decisionAskedValue: 'Approve, approve with conditions, or decline this pact on the terms below.',
      findings: 'Findings',
      findingsValue: (accepted, inReview) => `${accepted} accepted · ${inReview} in review`,
      largest: 'Largest priced risks',
      noneLargest: 'None',
      blocker: 'Open blocker',
      noBlockers: 'No open blockers.',
    },
    committee: {
      heading: 'Investment committee',
      pack: 'Pack',
      submitted: 'Submitted',
      decision: 'Decision',
      note: 'Note and conditions',
      awaiting: 'Awaiting decision',
      condition: (status, text) => `Condition (${status}): ${text}`,
      decisions: { APPROVE: 'Approved', APPROVE_WITH_CONDITIONS: 'Approved with conditions', DECLINE: 'Declined' },
      conditionStatuses: { OPEN: 'open', ADDRESSED: 'addressed', CLEARED: 'cleared' },
    },
    evidence: {
      heading: 'Evidence',
      document: 'Document',
      dataClass: 'Class',
      intake: 'Intake',
      added: 'Added',
      noDocuments: 'No documents.',
      source: 'Connected source',
      provider: 'Provider',
      records: 'Records',
      lastSync: 'Last sync',
      noSources: 'No connected sources.',
      dataClasses: { PUBLIC: 'public', BUSINESS: 'business', FINANCIAL: 'financial', HR: 'hr', COMPENSATION: 'compensation', PERFORMANCE: 'performance', NAMED_CONTRIBUTION: 'named_contribution' },
    },
    findings: {
      heading: 'Findings',
      finding: 'Finding',
      direction: 'Direction',
      status: 'Status',
      severity: 'Severity',
      impact: 'Priced impact / why',
      withdrawn: (title) => `${title} (source withdrawn)`,
      undecided: 'Undecided',
      neutral: 'Neutral',
      confirms: (driver) => `Confirms: ${driver}`,
      empty: 'No findings yet.',
      directions: { '-1': 'Risk', '0': 'Neutral', '1': 'Confirms value' },
      statuses: { DRAFT: 'Draft', IN_REVIEW: 'In review', ACCEPTED: 'Accepted', REJECTED: 'Rejected' },
      severities: { INFO: 'info', LOW: 'low', MEDIUM: 'medium', HIGH: 'high', CRITICAL: 'critical' },
      pricedTypes: { PRICE_REDUCTION: 'price reduction', ESCROW: 'escrow', INDEMNITY: 'indemnity', REMEDIATION_COST: 'remediation cost' },
    },
    claims: { heading: 'Claims register', claim: 'Claim', status: 'Status', source: 'Source', why: 'Why', statuses: { UNVERIFIED: 'unverified', VERIFIED: 'verified', CONTRADICTED: 'contradicted' } },
    valuation: {
      heading: 'Valuation',
      pricedAs: 'Priced as',
      scenarioCase: (scenarioCase) => ` · ${scenarioCase} case`,
      notRun: 'Not run yet.',
      method: (method, multiple, ranOn) => `Method: ${method}${multiple ? ` at ${multiple}x` : ''} · run ${ranOn}`,
      bridge: 'Purchase-price bridge',
      amount: 'Amount',
      equityPurchasePrice: 'Equity purchase price',
      heldBack: 'Held back',
      cashAtClose: 'Cash at close',
      asking: 'Asking',
      confirmedValue: 'Value confirmed, not paid for (buyer only)',
      cases: { BASE: 'base', UPSIDE: 'upside', DOWNSIDE: 'downside' },
      methods: { ARR_MULTIPLE: 'arr multiple', DCF: 'dcf', NOI_CAP_RATE: 'noi cap rate', PAYER_MIX_EBITDA: 'payer mix ebitda', ROUND_PRE_MONEY: 'round pre money' },
      bridgeLines: {
        ENTERPRISE_VALUE: 'Enterprise value',
        CASH: 'Plus cash',
        DEBT: 'Less debt',
        DEBT_LIKE_ITEMS: 'Less debt-like items',
        WORKING_CAPITAL: 'Working-capital adjustment',
        EQUITY_VALUE: 'Equity value',
        EQUITY_PURCHASE_PRICE: 'Equity purchase price',
        PRICE_REDUCTION: 'Price reduction',
        REMEDIATION_COST: 'Remediation cost',
        ESCROW: 'Escrow holdback',
        INDEMNITY: 'Special indemnity holdback',
      },
    },
    qoe: {
      heading: 'Quality of earnings (platform-prepared analysis)',
      disclaimer: QOE_DISCLAIMER,
      method: (engine) => `Every figure cites the page it is stated on. Arithmetic: ${engine}, decimal and deterministic. Unverified add-backs stay out of adjusted EBITDA unless a reviewer explicitly included them.`,
      schedule: (period) => `Adjusted EBITDA schedule · ${period}`,
      line: 'Line',
      amount: 'Amount',
      source: 'Source',
      imported: (files, rows, from, to) => `Imported P&L (${files || 'import'}), ${rows} rows${from ? `, ${from} to ${to}` : ''}`,
      revenue: 'Revenue (imported)',
      costOfRevenue: 'Cost of revenue (imported)',
      operatingExpenses: 'Operating expenses (imported)',
      ebitda: 'EBITDA (imported)',
      reported: 'Reported EBITDA (filed)',
      reportedConflict: 'Reported EBITDA (filed; disagrees with the import)',
      adjustment: (label, category) => `Adjustment: ${label} (${category})`,
      addBack: (label, status, treatment) => `Add-back: ${label} [${status}] — ${treatment}`,
      adjusted: 'Adjusted EBITDA (as analysed)',
      adjustedSource: 'Reported + adjustments + counted add-backs',
      seller: 'Seller-adjusted EBITDA (as claimed)',
      sellerSource: 'Reported + every add-back at the seller’s claimed amount; shown apart, never merged',
      flag: (flag) => `Flag: ${flag}`,
      register: 'Add-back register',
      registerAddBack: 'Add-back',
      claimed: 'Claimed (said)',
      registerStatus: 'Status',
      counted: 'Counted (observed)',
      rationale: 'Seller rationale · evidence',
      registerLine: (label, period, recurring) => `${label} (${period}, ${recurring ? 'recurring' : 'one-off'})`,
      excluded: 'excluded',
      sellerSaid: (rationale) => `Seller: ${rationale}`,
      claimCite: (cite) => `Claim: ${cite}`,
      verifiedAgainst: (cite) => `Verified against: ${cite}`,
      reviewer: (included, reason) => `Reviewer ${included ? 'included' : 'excluded'} it: ${reason}`,
      noAddBacks: 'No add-backs claimed.',
      workingCapital: 'Working capital',
      periodEnd: 'Balance-sheet date',
      currentAssets: 'Current assets',
      currentLiabilities: 'Current liabilities',
      netWorkingCapital: 'Net working capital',
      average: 'Average',
      seasonalRange: 'Seasonal range',
      rangeValue: (low, lowOn, high, highOn) => `${low} (${lowOn}) to ${high} (${highOn})`,
      drivers: 'Main drivers',
      driver: (label, range) => `${label}: swings ${range}`,
      peg: 'Proposed peg',
      derivation: 'Derivation',
      pegNote: 'The peg reaches the pact only as a proposed term (a working-capital true-up); it never moves the purchase-price bridge.',
      page: (document, page, quote) => `${document} p.${page}: “${quote}”`,
      document: 'document',
      categories: {
        OWNER_COMPENSATION: 'owner compensation',
        NON_RECURRING: 'non recurring',
        RELATED_PARTY: 'related party',
        RENT_NORMALIZATION: 'rent normalization',
        PRO_FORMA_ACQUISITION: 'pro forma acquisition',
        PRO_FORMA_LOCATION: 'pro forma location',
        PRO_FORMA_CONTRACT: 'pro forma contract',
        OTHER: 'other',
      },
      statuses: { VERIFIED: 'verified', PARTIALLY_VERIFIED: 'partially verified', UNVERIFIED: 'unverified' },
    },
    terms: {
      heading: 'Terms',
      none: 'No terms proposed yet.',
      version: 'Version',
      versionValue: (version, agreedOn) => `v${version}${agreedOn ? ` · agreed ${agreedOn}` : ' · under negotiation'}`,
      term: 'Term',
      amount: 'Amount',
      response: 'Response',
      responseValue: (decision, counter) => `${decision}${counter ? ` at ${counter}` : ''}`,
      decisions: { ACCEPT: 'accept', REJECT: 'reject', COUNTER: 'counter' },
    },
    financing: {
      heading: 'Buyer financing',
      note: 'Buyer-provided: amounts and statuses are the buyer’s attestation. “Document-backed” means a letter or proof is attached and visible to this side.',
      bidder: 'Bidder',
      posture: 'Posture',
      coverage: 'Coverage',
      coverageOf: (total, price, agreed) => `${total} of ${price} (${agreed ? 'agreed' : 'proposed'} price)`,
      earnest: 'Earnest money',
      commitmentBy: 'Commitment expected by',
      source: 'Source',
      amount: 'Amount',
      status: 'Status',
      backing: 'Backing',
      documented: 'document-backed',
      attested: 'buyer-attested',
      open: (blocker) => `Open: ${blocker}`,
      kinds: { CASH: 'cash', SBA_7A: 'SBA 7(a)', CONVENTIONAL_DEBT: 'conventional debt', SELLER_NOTE: 'seller note', ROLLOVER_EQUITY: 'rollover equity', OTHER: 'other' },
      statuses: {
        NOT_STARTED: 'not started',
        EXPLORING: 'exploring',
        PRE_QUALIFIED: 'pre qualified',
        APPLICATION_SUBMITTED: 'application submitted',
        COMMITMENT_ISSUED: 'commitment issued',
        CLEARED_TO_CLOSE: 'cleared to close',
      },
    },
    postClose: { heading: 'Post-close register', action: 'Action', status: 'Status', due: 'Due', statuses: { OPEN: 'open', DONE: 'done', LAPSED: 'lapsed' } },
    executive: {
      heading: 'Across your pacts',
      pacts: 'Pacts',
      pactsValue: (total, pre, diligence, post) => `${total}: ${pre} pre-diligence, ${diligence} in diligence, ${post} post-close`,
      value: 'Value in diligence',
      exposure: 'Priced risk exposure',
      traces: 'Every total above is the sum of the pacts listed below.',
      asBuyer: 'As buyer',
      asSeller: 'As seller',
      pact: 'Pact',
      phase: 'Phase',
      asking: 'Asking',
      priced: 'Priced (EV)',
      findings: 'Findings',
      next: 'Next',
      findingsValue: (risks, cushions, neutral, undecided) => `${risks} risk · ${cushions} value · ${neutral} neutral${undecided ? ` · ${undecided} undecided` : ''}`,
      toReview: (count) => `${count} to review`,
      awaiting: 'terms awaiting you',
      active: (on) => `active ${on}`,
      topRisks: (pact) => `${pact}: top priced risks`,
      empty: 'No pacts yet.',
    },
  },
  sellerOfRecord: {
    trust: (trust, trustee) => `${trust}, by ${trustee} as trustee`,
    trusteeSigns: (person, trust) => `${person}, as trustee of ${trust}`,
  },
  termSheet: {
    title: 'Term sheet',
    documentTitle: (pact, version) => `${pact} - agreed terms v${version}`,
    buyer: (name) => `Buyer: ${name}`,
    seller: (name) => `Seller: ${name}`,
    agreed: (version, on) => `Agreed version ${version}, ${on}`,
    terms: 'Terms',
    term: (title, amount, financingBy) => `${title}: ${amount}${financingBy ? `, financing in place by ${financingBy}` : ''}`,
    notice: 'This term sheet records the commercial terms agreed on Pactlab. It is not the definitive agreement unless the parties attach and sign one.',
    forBuyer: (name) => `For the buyer: ${name}`,
    forSeller: (name) => `For the seller: ${name}`,
  },
  loi: {
    title: 'Letter of intent',
    documentTitle: (version) => `Letter of intent v${version}`,
    versionLine: (version, on) => `Version ${version}, ${on}`,
    parties: (buyer, seller, pact) => `${buyer} (the buyer) and ${seller} (the seller), regarding ${pact}`,
    nonBindingHeading: 'Non-binding provisions',
    nonBindingNote: 'Statements of present intent only. No obligation to close.',
    bindingHeading: 'Binding provisions',
    bindingNote: 'These provisions bind both parties from countersignature.',
    forBuyer: (name) => `For the buyer: ${name}`,
    forSeller: (name) => `For the seller: ${name}`,
    price: 'Price and consideration',
    priceLine: (title, amount, version, on) => `${title}: ${amount}, as agreed in terms version ${version} on ${on}.`,
    priceAgreed: (version, on) => `As agreed in terms version ${version} on ${on}.`,
    structure: 'Structure and other terms',
    otherTerm: (title, amount, financingBy, note) => `${title}: ${amount}${financingBy ? `, financing in place by ${financingBy}` : ''}${note ? ` (${note})` : ''}`,
    noOtherTerms: 'No other terms were agreed.',
    diligence: 'Diligence',
    diligenceLine: (days) => `The buyer expects to complete confirmatory diligence within ${days} days of countersignature.`,
    timeline: 'Timeline',
    timelineBy: (date) => `The parties aim to sign a definitive agreement by ${date}.`,
    timelineOpen: 'The parties will agree a timetable for the definitive agreement.',
    conditions: 'Conditions to closing',
    noObligation: 'No obligation to close',
    noObligationLine: 'The provisions above are statements of present intent only. They create no obligation on either party to agree, sign or complete any transaction.',
    exclusivity: 'Exclusivity',
    exclusivityLine: (days) => `For ${days} days from countersignature, the seller will not solicit, encourage or negotiate any other proposal to sell the business or its material assets.`,
    confidentiality: 'Confidentiality',
    confidentialityLine: 'Each party keeps this letter and everything exchanged under it confidential, under any confidentiality agreement already between them, or otherwise on these terms.',
    governingLaw: 'Governing law',
    governingLawLine: (law) => `This letter is governed by the laws of ${law}.`,
    toBeFilled: '[to be filled]',
    expenses: 'Expenses',
    counterparts: 'Counterparts and electronic signature',
    counterpartsLine: 'This letter may be signed in counterparts and by electronic signature, each of which is an original.',
    termination: 'Termination',
    terminationLine: 'The binding provisions end when the exclusivity period ends or a definitive agreement is signed, whichever comes first; confidentiality survives.',
    signatureNote: 'By signing, each party agrees to be bound only by the provisions under "Binding provisions". The provisions under "Non-binding provisions" create no legal obligation.',
    notice: 'Generated by Pactlab from the agreed terms. Not legal advice; have your counsel review before signing.',
    defaultExpenses: 'Each party bears its own costs and expenses, including those of its advisers.',
    defaultConditions: ['Confirmatory diligence satisfactory to the buyer', 'A definitive agreement signed by both parties', 'Any approvals the transaction requires'],
  },
} as const satisfies DocumentCopy;
