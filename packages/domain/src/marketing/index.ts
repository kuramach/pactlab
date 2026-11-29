import { CRITICAL_RATING_LABELS, CRITICAL_RATINGS } from '../criticals/registry';
import { DEAL_PHASE_LABELS, POST_CLOSE_KINDS, REVIEW_CADENCES, type PostCloseKind } from '../deal-phases';
import { COUNTERPARTY_LABELS, COUNTERPARTY_TYPES, READINESS_ITEMS } from '../packs/venture';

/**
 * Marketing (T-088, ADR 0077): the three audiences the website speaks to, the guide (lead magnet) each one
 * is offered, and that guide's text. The guides are built from the product's own rules (screening,
 * post-close registers, the Venture Raise investor checklist), so they cannot promise more than the
 * product does. No customer, result or number appears in them.
 */
export const LEAD_SEGMENTS = ['PE', 'CORP_DEV', 'FOUNDER'] as const;
export type LeadSegment = (typeof LEAD_SEGMENTS)[number];

export const LEAD_MAGNETS = ['PRE_DILIGENCE_SCREENING', 'POST_CLOSE_PRESERVATION', 'RAISE_READINESS'] as const;
export type LeadMagnet = (typeof LEAD_MAGNETS)[number];

/** The landing page of each audience, under /for/ on the website. */
export const SEGMENT_SLUGS: Readonly<Record<LeadSegment, string>> = { PE: 'pe-firms', CORP_DEV: 'corp-dev', FOUNDER: 'founders' };
export const SEGMENT_LABELS: Readonly<Record<LeadSegment, string>> = { PE: 'Private equity firms', CORP_DEV: 'Corporate development teams', FOUNDER: 'Founders raising' };
/** Each audience's guide. */
export const SEGMENT_MAGNET: Readonly<Record<LeadSegment, LeadMagnet>> = { PE: 'PRE_DILIGENCE_SCREENING', CORP_DEV: 'POST_CLOSE_PRESERVATION', FOUNDER: 'RAISE_READINESS' };

export interface MagnetItem {
  readonly label: string;
  readonly detail: string;
}
export interface MagnetSection {
  readonly heading: string;
  readonly intro: string;
  readonly items: readonly MagnetItem[];
}
export interface MagnetDocument {
  readonly magnet: LeadMagnet;
  readonly title: string;
  readonly subtitle: string;
  /** The PDF's name on the website, under /downloads/. */
  readonly file: string;
  readonly sections: readonly MagnetSection[];
  /** The last line: what to do next, in the product. */
  readonly next: string;
}

export const isLeadSegment = (value: string): value is LeadSegment => (LEAD_SEGMENTS as readonly string[]).includes(value);
export const isLeadMagnet = (value: string): value is LeadMagnet => (LEAD_MAGNETS as readonly string[]).includes(value);

const RUN_A_PACT = 'Run a pact on the synthetic HealthyCo data at pactlab.ai/try: every step above, on a fictional company.';
const cadences = REVIEW_CADENCES.map((cadence) => cadence.toLowerCase()).join(', ');
const ratings = CRITICAL_RATINGS.map((rating) => CRITICAL_RATING_LABELS[rating]).join(', ');

const POST_CLOSE_REGISTER: Readonly<Record<PostCloseKind, MagnetItem>> = {
  ASSET: { label: 'Assets to preserve', detail: 'Every accepted finding that held value up (a cushion in the price) becomes an asset to preserve, reviewed quarterly by default: the reason you paid what you paid, checked while it still matters.' },
  ACTION: { label: 'Actions to carry out', detail: 'Priced remediation becomes an action with an owner. Any finding still open at close becomes one too: resolve it or accept the risk in writing; nothing is left silently open.' },
  WATCH: { label: 'Items to watch', detail: 'Escrow and indemnity become watch items: the escrow’s release conditions and date, and the indemnity’s claim window, so a claim is made before the window closes.' },
};

const MAGNETS: Readonly<Record<LeadMagnet, MagnetDocument>> = {
  PRE_DILIGENCE_SCREENING: {
    magnet: 'PRE_DILIGENCE_SCREENING',
    title: 'The Pre-Diligence Screening Checklist',
    subtitle: `Decide whether a deal is worth diligence before you spend on it. The ${DEAL_PHASE_LABELS.PRE} phase of a pact, as a checklist.`,
    file: 'pre-diligence-screening-checklist.pdf',
    sections: [
      {
        heading: '1. Write down what the seller says',
        intro: 'Screening is directional, never a finding or a valuation. Capture the teaser or CIM in a few lines before anyone forms a view.',
        items: [
          { label: 'The teaser in a few lines', detail: 'What the business does, who buys it, and what the seller says makes it worth buying.' },
          { label: 'Headline revenue, with its currency', detail: 'Last year’s figure as the seller states it. It is a claim to test, not a number to rely on.' },
          { label: 'Your rough range of value', detail: 'A low and a high. The asking price is then read against it: below, inside, or above your range.' },
        ],
      },
      {
        heading: '2. List the red flags, one per line',
        intro: 'Each red flag is a short sentence. If the deal goes ahead, every one becomes a claim to verify in diligence, so the questions are not lost between phases.',
        items: [
          { label: 'Concentration', detail: 'Does one customer, channel or supplier carry a large share of revenue?' },
          { label: 'Key people', detail: 'Does the founder or one person run sales, the product or the main relationships alone?' },
          { label: 'Numbers that do not tie', detail: 'Do the deck’s metrics differ from what the billing or financials suggest?' },
          { label: 'Ownership and rights', detail: 'Is there any doubt the company owns its code, its brand or its contracts?' },
        ],
      },
      {
        heading: '3. Rate the deal against your own red lines',
        intro: `Write your firm’s red lines once, as policy (for example, a minimum net revenue retention). Each one is rated on every deal as ${ratings}. “No evidence” is its own answer: it names the document that would settle it.`,
        items: [
          { label: 'Written once, used on every deal', detail: 'The same standard on every screen, whoever runs it.' },
          { label: 'Evidence shown beside each rating', detail: 'A rating is only as good as the figure or the page it came from.' },
        ],
      },
      {
        heading: '4. Record a verdict, with a reason',
        intro: 'A screen ends in one of three verdicts, recorded with the name of the person who decided and a sentence saying why.',
        items: [
          { label: 'Go', detail: 'Diligence starts, and every red flag is carried forward as a claim to verify.' },
          { label: 'No-go', detail: 'The deal is archived with its rationale, so the next person sees why it stopped.' },
          { label: 'Needs more', detail: 'The deal stays in screening with the gaps listed: what is missing before a decision can be made.' },
        ],
      },
    ],
    next: RUN_A_PACT,
  },
  POST_CLOSE_PRESERVATION: {
    magnet: 'POST_CLOSE_PRESERVATION',
    title: 'The Post-Close Asset Preservation Guide',
    subtitle: `What your diligence found, carried into the ${DEAL_PHASE_LABELS.POST} phase: the registers that check the deal kept what it was bought for.`,
    file: 'post-close-asset-preservation-guide.pdf',
    sections: [
      {
        heading: '1. Start from diligence, not from a blank page',
        intro: 'At close, the post-close registers are drawn from diligence output with no re-entry. Rejected findings carry nothing forward; everything else lands on one of three registers.',
        items: POST_CLOSE_KINDS.map((kind) => POST_CLOSE_REGISTER[kind]),
      },
      {
        heading: '2. Give every item a review rhythm',
        intro: `Each register item can be reviewed ${cadences}. Pick the rhythm that matches how fast the thing can be lost.`,
        items: [
          { label: 'Quarterly for what you paid for', detail: 'Assets to preserve are reviewed quarterly by default: the customers, contracts and people the price assumed would stay.' },
          { label: 'Dates for what expires', detail: 'Escrow releases and indemnity windows are tracked against their dates, not a rhythm.' },
          { label: 'An owner for every action', detail: 'An action without an owner is a wish. Name the person who carries it out.' },
        ],
      },
      {
        heading: '3. Mark what happened, honestly',
        intro: 'Each item is open, done, or lapsed. A lapsed item is not a failure to hide: it is the signal that the integration lost something the deal was priced on.',
        items: [
          { label: 'Open', detail: 'Still being preserved, carried out or watched.' },
          { label: 'Done', detail: 'Carried out, or the window closed with nothing to claim.' },
          { label: 'Lapsed', detail: 'Lost: the asset did not hold, or the window closed before a claim. Record why.' },
        ],
      },
      {
        heading: '4. Read the next deal through the last one',
        intro: 'Corporate development owns the outcome of integration. What lapsed after the last close is the first thing to test on the next screen.',
        items: [
          { label: 'What diligence found against what integration kept', detail: 'Compare the assets you preserved with the ones you priced. The gap is where the next diligence should look first.' },
        ],
      },
    ],
    next: RUN_A_PACT,
  },
  RAISE_READINESS: {
    magnet: 'RAISE_READINESS',
    title: 'The Raise Readiness Checklist',
    subtitle: 'See what the investor will find, first. The documents each kind of investor asks for, and why they ask.',
    file: 'raise-readiness-checklist.pdf',
    sections: [
      {
        heading: '1. Know who is asking',
        intro: 'Investors do not all ask for the same things. Angels move on trust and speed, incubators run a fixed program list, and venture firms run the full institutional pass. Prepare for the strictest one you are talking to.',
        items: COUNTERPARTY_TYPES.map((type) => ({
          label: COUNTERPARTY_LABELS[type],
          detail: `${READINESS_ITEMS.filter((item) => item.counterparties.includes(type)).length} items on the checklist.`,
        })),
      },
      {
        heading: '2. The checklist',
        intro: 'Every item below, with the reason an investor asks for it. Tick each one when it is in your data room.',
        items: READINESS_ITEMS.map((item) => ({
          label: `${item.label} (${item.counterparties.length === COUNTERPARTY_TYPES.length ? 'every investor' : item.counterparties.map((type) => COUNTERPARTY_LABELS[type]).join(', ')})`,
          detail: item.why,
        })),
      },
      {
        heading: '3. Check your numbers tie before they do',
        intro: 'The deck is the claim; every other item is checked against it. Read your own data room the way the investor will.',
        items: [
          { label: 'Deck metrics against billing', detail: 'Revenue and growth in the deck should tie to the billing export.' },
          { label: 'Cap table against incorporation', detail: 'Shares issued should match what the certificate of incorporation authorises, including SAFEs and the option pool.' },
          { label: 'Runway against monthly financials', detail: 'Cash and burn should support the runway you state.' },
        ],
      },
    ],
    next: 'Start a Venture Raise pact at pactlab.ai, or first run a pact on the synthetic HealthyCo data at pactlab.ai/try.',
  },
};

/** A guide's full text. */
export const magnetDocument = (magnet: LeadMagnet): MagnetDocument => MAGNETS[magnet];

/** Every line of a guide as plain text, in order (the PDF, its tests and the posture checks read this). */
export function magnetText(magnet: LeadMagnet): string[] {
  const doc = MAGNETS[magnet];
  return [doc.title, doc.subtitle, ...doc.sections.flatMap((section) => [section.heading, section.intro, ...section.items.flatMap((item) => [item.label, item.detail])]), doc.next];
}
