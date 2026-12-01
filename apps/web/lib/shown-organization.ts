import type { SessionContext } from './session';

/**
 * The organization the shell shows as the person's own (T-213a): a member's active organization; a guest's own
 * organization, with the host named only as the one they are a guest of. A seller or bidder never sees the other firm
 * as theirs.
 */
export function shownOrganization(session: SessionContext): { name: string | null; guestOf: string | null } {
  if (session.kind !== 'signed-in') return { name: null, guestOf: null };
  if (session.guest) return { name: session.homeOrganizationName, guestOf: session.hostOrganizationName };
  return { name: session.organization?.name ?? null, guestOf: null };
}
