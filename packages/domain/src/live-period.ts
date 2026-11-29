/**
 * A pact's live period (T-087, ADR 0025): 12 months from its start, 6 for a sale. After it the
 * pact is read-only (T-087b). A pact with no live period (started before billing) never ends.
 */
export function livePeriodEnded(liveUntil: Date | null | undefined, now: Date = new Date()): boolean {
  return liveUntil instanceof Date && liveUntil.getTime() <= now.getTime();
}
