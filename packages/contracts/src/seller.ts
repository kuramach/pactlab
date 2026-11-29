import { PACK_ITEM_MAX, PACK_SECTIONS, PACK_TEXT_MAX, SELLER_MOVE_KINDS, SELLER_POSTURES, type PackSection, type PositionTermLever, type PushbackResponseKind, type SellerMoveKind, type SellerPosture, type SellerSupport } from '@pactlab/domain';
import { z } from 'zod';

/**
 * Seller success (T-196, ADR 0073): price guidance, the justification pack and the sell-fast
 * posture, on a pact the seller holds. Seller-confidential throughout: the buyer side never
 * sees the guidance, the posture, the moves, the position or the pack drafts.
 */

export const setPostureBodySchema = z.strictObject({ posture: z.enum(SELLER_POSTURES) });
export type SetPostureBody = z.infer<typeof setPostureBodySchema>;

export const chooseMoveBodySchema = z.strictObject({ moveKey: z.enum(SELLER_MOVE_KINDS) });
export type ChooseMoveBody = z.infer<typeof chooseMoveBodySchema>;

const packText = z.string().trim().min(1).max(PACK_TEXT_MAX);
/** The seller's edits to the pack: changed words, removed lines and lines of their own (always claims). */
export const editPackBodySchema = z.strictObject({
  expectedVersion: z.number().int().min(1),
  items: z.array(z.strictObject({ key: z.string().min(1).max(200), text: packText })).max(PACK_ITEM_MAX).default([]),
  removed: z.array(z.string().min(1).max(200)).max(PACK_ITEM_MAX).default([]),
  added: z.array(z.strictObject({ section: z.enum(PACK_SECTIONS), text: packText })).max(20).default([]),
});
export type EditPackBody = z.infer<typeof editPackBodySchema>;

export interface SellerSourceView {
  kind: 'DOCUMENT_PAGE' | 'IMPORT_ROWS' | 'METRIC' | 'FINDING' | 'CLAIM';
  label: string;
  documentId: string | null;
  pageNumber: number | null;
  evidenceItemIds: string[];
}

export interface GuidanceFigureView {
  key: string;
  label: string;
  value: string;
  unit: 'MONEY' | 'RATE';
  currency: string | null;
  support: SellerSupport;
  note: string;
  sources: SellerSourceView[];
  restsOn: string[];
}

export interface PushbackView {
  findingId: string;
  title: string;
  domain: string;
  exposure: GuidanceFigureView | null;
  response: { kind: PushbackResponseKind; text: string; sources: SellerSourceView[] };
}

export interface PriceGuidanceView {
  currency: string;
  top: GuidanceFigureView;
  floor: GuidanceFigureView;
  midpoint: GuidanceFigureView;
  /** What to ask under the current posture; under sell fast, the chosen move's price once one is chosen. */
  recommended: GuidanceFigureView;
  inputs: GuidanceFigureView[];
  strengths: { kind: 'FINDING' | 'CLAIM'; id: string; title: string; domain: string | null; sources: SellerSourceView[] }[];
  pushback: PushbackView[];
}

export interface SellFastMoveView {
  key: SellerMoveKind;
  label: string;
  buys: string;
  concession: GuidanceFigureView;
  price: GuidanceFigureView;
  terms: PositionTermView[];
}

export interface PositionTermView {
  lever: PositionTermLever;
  value: string | null;
  currency: string | null;
  note: string;
}

/** The seller-facing position: the terms the seller puts forward, stamped with the posture and move they came from. */
export interface SellerPositionView {
  id: string;
  version: number;
  posture: SellerPosture;
  moveKey: SellerMoveKind;
  guidanceRunId: string;
  terms: PositionTermView[];
  bridge: { kind: string; label: string; amount: { amount: string; currency: string } }[];
  createdByName: string | null;
  createdAt: string;
}

export interface PackItemView {
  key: string;
  section: PackSection;
  text: string;
  anchor: string | null;
  support: SellerSupport;
  sources: SellerSourceView[];
  citationRemoved: boolean;
  edited: boolean;
}

export interface SellerPackView {
  id: string;
  version: number;
  guidanceRunId: string;
  items: PackItemView[];
  createdByName: string | null;
  createdAt: string;
}

export interface SellerView {
  engineVersion: string;
  posture: { posture: SellerPosture; setByName: string | null; setAt: string } | null;
  /** The stored guidance: refreshed only when the seller re-runs it. */
  run: { id: string; runAt: string; runByName: string | null; stale: boolean; derivedFrom: { scenarioId: string; scenarioName: string; runId: string; ranAt: string }[] } | null;
  guidance: PriceGuidanceView | null;
  /** Why there is no guidance yet, when there is none. */
  unavailable: 'NOT_RUN' | 'NO_VALUATION_RUN' | 'NO_RUN_IN_CURRENCY' | null;
  moves: SellFastMoveView[];
  position: SellerPositionView | null;
  pack: SellerPackView | null;
  canEdit: boolean;
}
