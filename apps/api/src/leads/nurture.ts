import type { LeadSegment } from '@pactlab/domain';
import type { OutboundEmail } from '../email-login/email-sender';

/**
 * The nurture series (T-088): five emails per audience, sent only after a confirmed sign-up and only once
 * marketing sending is switched on (docs/runbooks/marketing.md). Each teaches one thing the product really
 * does and ends at the same action, "Run a pact" (the synthetic demo at /try). No customer, result or
 * figure appears: the copy describes features, never outcomes. This file is the one source of the copy;
 * docs/growth/nurture.md is the trigger map.
 */
export interface NurtureStep {
  /** Days after the confirmation that this email is due. */
  readonly day: number;
  readonly subject: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
}

/** When each step is due, in days after the confirmation. */
export const NURTURE_DAYS = [0, 3, 7, 12, 18] as const;

const series = (steps: readonly Omit<NurtureStep, 'day'>[]): readonly NurtureStep[] => steps.map((step, index) => ({ ...step, day: NURTURE_DAYS[index] ?? 0 }));

export const NURTURE: Readonly<Record<LeadSegment, readonly NurtureStep[]>> = {
  PE: series([
    {
      subject: 'Your screening checklist, and the one decision it ends in',
      heading: 'A screen ends in a verdict',
      paragraphs: [
        'Thanks for confirming. Your Pre-Diligence Screening Checklist is linked below.',
        'The checklist ends where Pactlab’s Pre-Diligence phase ends: one verdict, recorded with a name and a sentence of rationale. Go starts diligence. No-go archives the deal with its reason. Needs more keeps it in screening with the gaps listed.',
        'The point is that the decision is written down before the spend starts, so the next person can see why a deal went ahead or stopped.',
      ],
    },
    {
      subject: 'Red flags that survive the screen',
      heading: 'Every red flag becomes a claim to verify',
      paragraphs: [
        'At screening you write red flags as short sentences: one customer is a large share of revenue, the founder runs all sales.',
        'In Pactlab, a Go verdict turns each one into a claim on the claims register. A claim is something the seller said, tested against what the evidence shows, and marked verified or contradicted with its source.',
        'Nothing you noticed at the screen is lost between the screen and diligence.',
      ],
    },
    {
      subject: 'Why every finding needs a citation and a reviewer',
      heading: 'AI drafts; a person decides',
      paragraphs: [
        'Pactlab uses AI to read documents, extract figures and draft findings. It never accepts a finding on its own.',
        'A finding cannot be accepted without a source citation that resolves to the page or record it came from, and a named reviewer accepts or rejects it. The audit log keeps who decided and when.',
        'That is what lets the same rigour hold on every deal, whoever runs it.',
      ],
    },
    {
      subject: 'From a finding to a term in the deal',
      heading: 'A finding moves the price, or it does not',
      paragraphs: [
        'An accepted finding can carry a priced risk: a price reduction, an escrow, an indemnity or a remediation cost.',
        'Each one feeds an explicit assumption in the valuation scenario, and from there a proposed deal term. The money is calculated by versioned code from stored inputs, never written by a model.',
        'You can follow any term back to the finding, and the finding back to its source.',
      ],
    },
    {
      subject: 'Your red lines, rated on every deal',
      heading: 'Write your standards once',
      paragraphs: [
        'Deal Criticals are your firm’s red lines, written once as policy: a minimum net revenue retention, a minimum debt service coverage.',
        'Each one is rated on every pact as Good, Even, Bad or No evidence, with the evidence beside the rating. No evidence names the document that would settle it.',
        'This is the last email in the series. The synthetic demo runs every step from screen to term.',
      ],
    },
  ]),
  CORP_DEV: series([
    {
      subject: 'Your post-close guide, and the three registers in it',
      heading: 'What diligence found, carried past close',
      paragraphs: [
        'Thanks for confirming. Your Post-Close Asset Preservation Guide is linked below.',
        'At close, Pactlab draws three registers from diligence with no re-entry: assets to preserve (the reasons you paid what you paid), actions to carry out (priced remediation, and anything still open), and items to watch (escrow and indemnity).',
        'Rejected findings carry nothing forward. Everything else has a place to live after the deal team moves on.',
      ],
    },
    {
      subject: 'One register from the screen to after close',
      heading: 'Three phases, one record',
      paragraphs: [
        'A pact moves through Pre-Diligence, Diligence and Post-Close. The phase follows the pipeline stage, so there is never a second field to keep in sync.',
        'The screen’s red flags become diligence claims; accepted findings become post-close items. The thread from the first teaser to the integration review is one record, not a folder of handovers.',
      ],
    },
    {
      subject: 'Said versus observed',
      heading: 'The claims register',
      paragraphs: [
        'Every deal is a list of things the seller said. The claims register tests each one against what the evidence shows: unverified, verified or contradicted, with the source.',
        'For corporate development the register outlives the deal: what was contradicted in diligence is what integration should watch first.',
      ],
    },
    {
      subject: 'Escrow and indemnity windows close quietly',
      heading: 'Watch items have dates',
      paragraphs: [
        'An escrow has release conditions and a date. An indemnity has a claim window. Both were priced into the deal, and both are easy to forget once the deal team disbands.',
        'In Pactlab each becomes a watch item on the post-close register, tracked against its date, so a claim is made before the window closes.',
      ],
    },
    {
      subject: 'What lapsed is where the next diligence starts',
      heading: 'Read the next deal through the last one',
      paragraphs: [
        'Every post-close item ends open, done or lapsed. A lapsed asset is the signal that integration lost something the deal was priced on.',
        'Recording why it lapsed is what makes the next screen sharper: the gap between what diligence found and what integration kept is where to look first.',
        'This is the last email in the series. The synthetic demo runs the whole loop, from screen to post-close.',
      ],
    },
  ]),
  FOUNDER: series([
    {
      subject: 'Your raise readiness checklist',
      heading: 'See what the investor will find, first',
      paragraphs: [
        'Thanks for confirming. Your Raise Readiness Checklist is linked below.',
        'Angels, incubators and venture firms ask for different things. The checklist lists every item with the reason it is asked for, so you can prepare for the strictest investor you are talking to.',
      ],
    },
    {
      subject: 'The deck is the claim',
      heading: 'Every other document is checked against your deck',
      paragraphs: [
        'Investors read your deck as a set of claims, then check them: revenue against the billing export, the cap table against the certificate of incorporation, runway against the monthly financials.',
        'Venture Raise reads your data room the same way first, so a number that does not tie is something you find and fix, not something you explain on a call.',
      ],
    },
    {
      subject: 'The pool shuffle, in shares and percent',
      heading: 'How much does the option pool really cost you?',
      paragraphs: [
        'An investor may ask for the option pool to be topped up before the round. That top-up comes out of the existing holders, not the new money.',
        'Pactlab models each round, including SAFE and note conversion at cap and discount and the option-pool shuffle, and states the result in shares and percent, so you see founder ownership after the round, not before.',
      ],
    },
    {
      subject: 'Competing offers, side by side',
      heading: 'You decide; the model shows the numbers',
      paragraphs: [
        'Record each offer: pre-money, amount, pool target, liquidation preference, board seats. Pactlab models the round for each and shows price per share and founder ownership side by side.',
        'There is no “recommended” offer. The choice is yours; the numbers come from versioned code, not from a model’s opinion.',
      ],
    },
    {
      subject: 'What an investor’s diligence actually checks',
      heading: 'Run the investor’s pass before they do',
      paragraphs: [
        'Technical diligence reads the same code history you can read first. Legal reads the IP assignments and the 83(b) confirmations. Financial reads the numbers behind the deck.',
        'This is the last email in the series. The synthetic demo shows the whole pass on a fictional company, with every name and figure invented.',
      ],
    },
  ]),
};

export interface NurtureLinks {
  /** The website's /try: "Run a pact". */
  readonly runAPact: string;
  /** The guide's download (the website's /downloads/...). */
  readonly guide: string;
  /** This lead's unsubscribe page (the app's /guides/unsubscribe/<token>). */
  readonly unsubscribe: string;
  /** RFC 8058 one-click: the API's POST /v1/leads/unsubscribe/<token>. */
  readonly oneClick: string;
}

/**
 * One nurture email, ready to send: the step's copy, "Run a pact", the guide on the first email, and the
 * footer every marketing email must carry (why it came, one-click unsubscribe, the postal address).
 */
export function nurtureEmail(to: string, segment: LeadSegment, step: number, input: { links: NurtureLinks; guideTitle: string; postalAddress: string }): OutboundEmail | null {
  const copy = NURTURE[segment][step];
  if (!copy) return null;
  const { links } = input;
  const footer = [`Unsubscribe from these emails: ${links.unsubscribe}`, `Pactlab · ${input.postalAddress}`];
  const guide = step === 0 ? [`${input.guideTitle}: ${links.guide}`] : [];
  return {
    to,
    subject: copy.subject,
    text: [...copy.paragraphs, ...guide, `Run a pact on synthetic data: ${links.runAPact}`, '', ...footer].join('\n'),
    content: {
      heading: copy.heading,
      paragraphs: copy.paragraphs,
      action: { label: 'Run a pact', url: links.runAPact },
      ...(step === 0 ? { links: [{ label: 'Download your guide', url: links.guide, detail: input.guideTitle }] } : {}),
      footnote: footer.join(' · '),
      reason: 'You received this email because you asked for a guide on pactlab.ai and confirmed your address.',
    },
    headers: [
      { name: 'List-Unsubscribe', value: `<${links.oneClick}>` },
      { name: 'List-Unsubscribe-Post', value: 'List-Unsubscribe=One-Click' },
    ],
  };
}
