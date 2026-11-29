/**
 * Seller success (T-196, ADR 0073): the seller's own advocacy layer on a pact the seller holds.
 * Price guidance, the justification pack and the sell-fast posture are seller-confidential: the
 * buyer side (the bidders) never sees them. Registries are `satisfies Record<…>` maps, so a new
 * value fails the build until it has its words; the database CHECK lists mirror them.
 */

export const SELLER_GUIDANCE_ENGINE_VERSION = 'seller-guidance-1';
/** The price-move options under sell fast: their concessions and what each buys. */
export const SELLER_MOVES_VERSION = 'seller-moves-1';

/** How the seller wants to sell this pact: the guidance's recommendation follows it. */
export const SELLER_POSTURES = ['MAXIMIZE_PRICE', 'BALANCED', 'SELL_FAST'] as const;
export type SellerPosture = (typeof SELLER_POSTURES)[number];
export const SELLER_POSTURE_LABELS = {
  MAXIMIZE_PRICE: 'Maximize price',
  BALANCED: 'Balanced',
  SELL_FAST: 'Sell fast',
} as const satisfies Record<SellerPosture, string>;
/** What the guidance recommends asking under each posture. */
export const SELLER_POSTURE_ASK = {
  MAXIMIZE_PRICE: 'TOP',
  BALANCED: 'MIDPOINT',
  SELL_FAST: 'MOVE',
} as const satisfies Record<SellerPosture, 'TOP' | 'MIDPOINT' | 'MOVE'>;

/** A price move under sell fast: the concession it makes and what it is expected to buy. */
export const SELLER_MOVE_KINDS = ['WIDEN_POOL', 'SHORT_EXCLUSIVITY', 'CLEAN_TERMS'] as const;
export type SellerMoveKind = (typeof SELLER_MOVE_KINDS)[number];
export const SELLER_MOVE_LABELS = {
  WIDEN_POOL: 'Ask the midpoint of the range',
  SHORT_EXCLUSIVITY: 'Concede for a short exclusivity',
  CLEAN_TERMS: 'Price the holdbacks in',
} as const satisfies Record<SellerMoveKind, string>;
export const SELLER_MOVE_BUYS = {
  WIDEN_POOL: 'A wider buyer pool: buyers whose own valuation lands nearer the floor stay in the process.',
  SHORT_EXCLUSIVITY: 'Shorter exclusivity: a buyer gets the concession for committing to a short exclusive period.',
  CLEAN_TERMS: 'Cleaner terms elsewhere: the price absorbs the priced pushback, so no escrow or indemnity holdback is offered for it.',
} as const satisfies Record<SellerMoveKind, string>;
/** The short-exclusivity move: this share of the defensible top, for this many days of exclusivity. */
export const SHORT_EXCLUSIVITY_CONCESSION = '0.02';
export const SHORT_EXCLUSIVITY_DAYS = 30;

/** Terms a position puts forward: the asking price first, then what the move gives or asks. */
export const POSITION_TERM_LEVERS = ['ASKING_PRICE', 'EXCLUSIVITY_DAYS', 'NO_HOLDBACK'] as const;
export type PositionTermLever = (typeof POSITION_TERM_LEVERS)[number];
export const POSITION_TERM_LABELS = {
  ASKING_PRICE: 'Asking price',
  EXCLUSIVITY_DAYS: 'Exclusivity (days)',
  NO_HOLDBACK: 'No escrow or indemnity holdback',
} as const satisfies Record<PositionTermLever, string>;

/** Every figure in the guidance and the pack: traced to evidence, or labelled a claim. */
export const SELLER_SUPPORT = ['EVIDENCE', 'CLAIM'] as const;
export type SellerSupport = (typeof SELLER_SUPPORT)[number];
export const SELLER_SUPPORT_LABELS = {
  EVIDENCE: 'Evidence',
  CLAIM: 'Claim',
} as const satisfies Record<SellerSupport, string>;

/** How the guidance answers a likely buyer pushback point. */
export const PUSHBACK_RESPONSES = ['COUNTER_EVIDENCE', 'BOUNDED', 'GAP'] as const;
export type PushbackResponseKind = (typeof PUSHBACK_RESPONSES)[number];
export const PUSHBACK_RESPONSE_LABELS = {
  COUNTER_EVIDENCE: 'Answer with evidence on file',
  BOUNDED: 'Answer with the bounded price',
  GAP: 'Nothing on file answers it yet',
} as const satisfies Record<PushbackResponseKind, string>;

/** The value story's sections, in the order the pack prints them. */
export const PACK_SECTIONS = ['HEADLINE', 'GROWTH', 'QUALITY', 'STRENGTH'] as const;
export type PackSection = (typeof PACK_SECTIONS)[number];
export const PACK_SECTION_LABELS = {
  HEADLINE: 'Headline figures',
  GROWTH: 'Growth',
  QUALITY: 'Quality of earnings',
  STRENGTH: 'Strengths the evidence supports',
} as const satisfies Record<PackSection, string>;

/** The words the pack prints beside every claim: never dressed as evidence. */
export const PACK_CLAIM_LABEL = "Claim: the seller's assertion, not documentary evidence";
export const PACK_CITATION_REMOVED_LABEL = 'Claim: its citation was removed when this text was edited';

export const PACK_ITEM_MAX = 60;
export const PACK_TEXT_MAX = 600;
