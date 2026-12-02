import { magnetDocument, SEGMENT_MAGNET, SEGMENT_SLUGS, type LeadMagnet, type LeadSegment } from '@pactlab/domain';
import type { Feature } from './content';

/**
 * The three audience pages (T-088): /for/pe-firms, /for/corp-dev and /for/founders. Each names the
 * audience's pain, the product truths that answer it (features as they are today, each linked to the page
 * that shows it), one action (Try a sample deal, the synthetic deals at /try), the way to pay (/pricing), and the
 * audience's guide. No customer, logo, result or statistic appears: the posture tests sweep this file.
 * Published with the site's navigation (T-214 item 22); the guide form opens with MARKETING_ENABLED (docs/runbooks/marketing.md).
 */
export interface SegmentTruth extends Feature {
  /** The site page that shows it. */
  readonly href: string;
}

export interface SegmentPage {
  readonly segment: LeadSegment;
  readonly slug: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  readonly painTitle: string;
  readonly pains: readonly Feature[];
  readonly truthTitle: string;
  readonly truths: readonly SegmentTruth[];
  readonly magnet: LeadMagnet;
  /** Why the guide is worth an email address, in one line. */
  readonly magnetPitch: string;
  readonly description: string;
}

export const SEGMENT_PAGES: readonly SegmentPage[] = [
  {
    segment: 'PE',
    slug: SEGMENT_SLUGS.PE,
    eyebrow: 'For private equity firms',
    title: 'Screen out the deals that will not survive diligence, before you pay for it',
    body: 'Run the same screen, the same evidence-to-price rigour and the same register on every deal in the pipeline, whoever on the team runs it.',
    description: 'Pactlab for private equity: a recorded screening verdict before the diligence spend, cited findings a person accepts, and findings that move the price.',
    painTitle: 'Where the diligence budget goes',
    pains: [
      { icon: 'Hourglass', title: 'Deals die late', body: 'A problem that was visible at the teaser is found after the diligence spend, when walking away costs the most.' },
      { icon: 'Users', title: 'Quality depends on who ran it', body: 'Each deal team keeps its own checklist and its own spreadsheet, so two deals are never read the same way.' },
      { icon: 'FileStack', title: 'Findings do not reach the price', body: 'What diligence found sits in a report; how it changed the price lives in someone’s model.' },
    ],
    truthTitle: 'What Pactlab does about it',
    truths: [
      { icon: 'ClipboardCheck', title: 'A screen that ends in a verdict', body: 'Pre-Diligence records the teaser, the headline numbers, your rough range and the red flags, then a Go, No-go or Needs more verdict with a name and a reason. Go carries every red flag forward as a claim to verify.', href: '/product' },
      { icon: 'Target', title: 'Your red lines on every deal', body: 'Write your firm’s standards once; each one is rated Good, Even, Bad or No evidence on every deal, with the evidence beside it.', href: '/product/findings' },
      { icon: 'FileCheck', title: 'Cited findings a person accepts', body: 'AI reads the documents and drafts findings. None is accepted without a citation that resolves to its source and a named reviewer.', href: '/product/findings' },
      { icon: 'Calculator', title: 'Findings that move the price', body: 'An accepted finding becomes an explicit assumption, a valuation scenario and a proposed term: a price reduction, an escrow, an indemnity or a remediation cost.', href: '/product/valuation' },
    ],
    magnet: SEGMENT_MAGNET.PE,
    magnetPitch: 'The screening phase as a checklist: what to write down, which red flags to list, how to rate a deal against your own red lines, and the three verdicts.',
  },
  {
    segment: 'CORP_DEV',
    slug: SEGMENT_SLUGS.CORP_DEV,
    eyebrow: 'For corporate development teams',
    title: 'One register from the first screen to after close',
    body: 'Keep what each deal found in one place, and check after close that the business kept what you bought it for.',
    description: 'Pactlab for corporate development: one record from screening to post-close, a claims register, and post-close registers drawn from diligence.',
    painTitle: 'Where deal knowledge goes',
    pains: [
      { icon: 'Layers', title: 'It scatters', body: 'Diligence knowledge ends up across the data room, email and whoever ran the last deal.' },
      { icon: 'Handshake', title: 'Nobody owns it after close', body: 'The deal team moves on; the reasons you paid what you paid are not checked again.' },
      { icon: 'Hourglass', title: 'Windows close quietly', body: 'Escrow releases and indemnity claim windows pass without anyone watching the date.' },
    ],
    truthTitle: 'What Pactlab does about it',
    truths: [
      { icon: 'ArrowLeftRight', title: 'Three phases, one record', body: 'A deal moves through Pre-Diligence, Diligence and Post-Close. Red flags become claims; accepted findings become post-close items, with no re-entry.', href: '/product' },
      { icon: 'Scale', title: 'Said against observed', body: 'The claims register tests what the seller said against the evidence: unverified, verified or contradicted, each with its source.', href: '/product/findings' },
      { icon: 'ShieldCheck', title: 'Post-close registers from diligence', body: 'Assets to preserve, actions to carry out and items to watch are drawn from accepted findings at close, each with a review rhythm or a date.', href: '/product/close' },
      { icon: 'FileText', title: 'Reports that keep their sources', body: 'Versioned reports carry every figure back to the evidence and the reviewer who accepted it.', href: '/product/reports' },
    ],
    magnet: SEGMENT_MAGNET.CORP_DEV,
    magnetPitch: 'The post-close phase as a guide: the three registers, the review rhythm for each item, and how to read the next deal through what the last one lost.',
  },
  {
    segment: 'FOUNDER',
    slug: SEGMENT_SLUGS.FOUNDER,
    eyebrow: 'For founders raising',
    title: 'See what the investor will find, first',
    body: 'Read your own data room the way an investor will, before the raise, while a gap is still cheap to close.',
    description: 'Pactlab Venture Raise for founders: the investor checklist by investor type, your numbers tied to their sources, and every offer modelled side by side.',
    painTitle: 'Where a raise gets expensive',
    pains: [
      { icon: 'EyeOff', title: 'You are diligenced blind', body: 'You learn what investors think of the cap table and the metrics during the raise, when every surprise costs time or terms.' },
      { icon: 'ListChecks', title: 'Each investor asks for something else', body: 'An angel, an incubator and a venture firm do not ask for the same documents.' },
      { icon: 'ChartPie', title: 'Dilution hides in the terms', body: 'SAFE conversion and the option-pool shuffle change founder ownership more than the headline valuation suggests.' },
    ],
    truthTitle: 'What Venture Raise does about it',
    truths: [
      { icon: 'ClipboardList', title: 'The checklist for the investor in front of you', body: 'The documents each kind of investor asks for, and why, checked against what your data room already holds.', href: '/industries/venture-raise' },
      { icon: 'FileSearch', title: 'Your deck against your records', body: 'The metrics in the deck are tied to the billing export, the cap table to the certificate of incorporation, and runway to the monthly financials.', href: '/guides/prepare-for-vc-due-diligence' },
      { icon: 'Percent', title: 'Every offer modelled', body: 'Each offer’s round is modelled, including SAFE and note conversion and the option-pool shuffle, in shares and percent, side by side. You decide; there is no recommended offer.', href: '/industries/venture-raise' },
    ],
    magnet: SEGMENT_MAGNET.FOUNDER,
    magnetPitch: 'Every document angels, incubators and venture firms ask for, with the reason each one is asked for, and the three checks to run on your own numbers first.',
  },
];

export const segmentPage = (slug: string) => SEGMENT_PAGES.find((page) => page.slug === slug);
export const SEGMENT_ROUTES: readonly string[] = SEGMENT_PAGES.map((page) => `/for/${page.slug}`);
export const segmentMagnet = (page: SegmentPage) => magnetDocument(page.magnet);
