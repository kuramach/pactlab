/**
 * The trust ladder (T-200, ADR 0078 §1): where a figure came from, computed, never typed.
 *
 * 1 typed by hand (a claim, never evidence) · 2 an uploaded spreadsheet or export · 3 a document
 * rinsed and fingerprinted by Rinse · 4 a direct server-to-server pull from the system of record ·
 * 5 triangulated: two or more independent systems agree within a stated tolerance.
 *
 * Levels 1–4 follow from the record's own source. Level 5 is never stored on a row: it is derived from
 * current triangulation results, so a later mismatch takes it away. The level says where a figure came
 * from; it never changes a finding's direction or a price by itself.
 */

export const TRUST_LEVELS = [1, 2, 3, 4, 5] as const;
export type TrustLevel = (typeof TRUST_LEVELS)[number];

export const TRUST_LEVEL_NAMES = {
  1: 'Typed',
  2: 'Uploaded',
  3: 'Rinsed',
  4: 'Pulled',
  5: 'Triangulated',
} as const satisfies Record<TrustLevel, string>;

/** Connection origin: a verified source is one the seller granted, pulled server to server. */
export const CONNECTION_ORIGINS = ['STANDARD', 'VERIFIED_SOURCE'] as const;
export type ConnectionOrigin = (typeof CONNECTION_ORIGINS)[number];

/** Upload providers: a person handed Pactlab a file, so its rows are level 2. */
const UPLOAD_PROVIDERS = new Set(['billing_upload', 'pack_upload', 'external-agent']);

/**
 * Answered directly by the counterparty (T-200h, ADR 0078 §3e): a bank or customer replies to the buyer on
 * Pactlab's own form, bypassing the seller. With its recorded response it is level 4, as a system pull is.
 */
export const THIRD_PARTY_CONFIRMATION_PROVIDER = 'third-party-confirmation';

/** What a record's level is computed from. */
export type TrustSource =
  | { readonly kind: 'claim' }
  | { readonly kind: 'evidence'; readonly provider: string; readonly origin: ConnectionOrigin; readonly providerPullId: string | null; readonly rinsed: boolean }
  | { readonly kind: 'document'; readonly rinsed: boolean };

/**
 * Levels 1–4 of one record. A verified-source pull counts as level 4 only when it names the provider
 * response it came from; a rinsed document is 3; everything a person handed over is 2; a claim is 1.
 */
export function trustLevelOf(source: TrustSource): Exclude<TrustLevel, 5> {
  switch (source.kind) {
    case 'claim':
      return 1;
    case 'document':
      return source.rinsed ? 3 : 2;
    case 'evidence':
      if (source.origin === 'VERIFIED_SOURCE' && source.providerPullId) return 4;
      if (source.provider === THIRD_PARTY_CONFIRMATION_PROVIDER && source.providerPullId) return 4;
      if (source.rinsed) return 3;
      if (UPLOAD_PROVIDERS.has(source.provider)) return 2;
      // Any other connector (Stripe, GitHub…) without a recorded provider response is read as uploaded:
      // it was not granted by the seller as a verified source, so it never reads as a system pull.
      return 2;
  }
}

/** The level stored on a record when it has a valid one (1–4); otherwise the level its source gives. */
export function storedTrustLevel(stored: number | null, source: TrustSource): Exclude<TrustLevel, 5> {
  return stored !== null && Number.isInteger(stored) && stored >= 1 && stored <= 4 ? (stored as Exclude<TrustLevel, 5>) : trustLevelOf(source);
}

/** A figure takes its weakest source; with no source it has no level. */
export function figureTrustLevel(levels: Iterable<TrustLevel>): TrustLevel | null {
  let lowest: TrustLevel | null = null;
  for (const level of levels) if (lowest === null || level < lowest) lowest = level;
  return lowest;
}

/**
 * Where independent source sets offer the same figure, the highest level is read and the rest are
 * shown beside it. Ties keep the first offered. Disagreement beyond tolerance is a triangulation
 * mismatch, never a silent pick: callers compare the sets before choosing.
 */
export function preferHighest<T extends { readonly trustLevel: TrustLevel | null }>(sets: readonly T[]): { readonly chosen: T | null; readonly others: readonly T[] } {
  let chosen: T | null = null;
  for (const set of sets) {
    if (set.trustLevel === null) continue;
    if (chosen === null || (chosen.trustLevel ?? 0) < set.trustLevel) chosen = set;
  }
  return { chosen, others: sets.filter((set) => set !== chosen) };
}

/** The badge words for a level, with the basis a level 5 states. */
export function trustBadgeLabel(level: TrustLevel, basis?: string): string {
  const name = TRUST_LEVEL_NAMES[level];
  return level === 5 && basis ? `${name}: ${basis}` : `Level ${level} · ${name}`;
}
