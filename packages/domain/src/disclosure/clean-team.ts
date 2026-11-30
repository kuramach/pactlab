/**
 * The clean team (T-200h, ADR 0078 §4, decision 9): for a strategic or competitor buyer, a few people on the
 * buyer's side read what the seller marks competitively sensitive. A member is active only once both the
 * seller's party and the buyer's deal lead approved them; either side may end it. The API and RLS apply this.
 */

export const CLEAN_TEAM_STATUSES = ['AWAITING_SELLER', 'AWAITING_BUYER', 'ACTIVE', 'ENDED'] as const;
export type CleanTeamStatus = (typeof CLEAN_TEAM_STATUSES)[number];

export interface CleanTeamApprovals {
  readonly sellerApprovedAt: Date | null;
  readonly buyerApprovedAt: Date | null;
  readonly endedAt: Date | null;
}

export function cleanTeamStatus(member: CleanTeamApprovals): CleanTeamStatus {
  if (member.endedAt !== null) return 'ENDED';
  if (member.sellerApprovedAt === null) return 'AWAITING_SELLER';
  if (member.buyerApprovedAt === null) return 'AWAITING_BUYER';
  return 'ACTIVE';
}

/** Which approval the caller can still give: the seller's party for the seller, the deal lead for the buyer. */
export function approvalOwed(member: CleanTeamApprovals, caller: { readonly sellerParty: boolean; readonly buyerDealLead: boolean }): 'SELLER' | 'BUYER' | null {
  const status = cleanTeamStatus(member);
  if (status === 'AWAITING_SELLER' && caller.sellerParty) return 'SELLER';
  if (status === 'AWAITING_BUYER' && caller.buyerDealLead) return 'BUYER';
  return null;
}
