/**
 * Staged disclosure (T-200, ADR 0078 §4): verification and forensics read the full pulled data from the
 * moment it arrives; what the buyer sees grows with the pact's stage, and the seller controls every
 * release beyond the stage's default. These are the rules; the API applies them server-side, never the UI.
 *
 * TEASER: aggregates only (revenue by year, concentration percentages) and the trust badges.
 * NDA:    pseudonymised detail ("Customer A: 12% of revenue"), account numbers masked to the last 4.
 * LOI:    names and line-level detail released by the seller, item by item or all at once.
 */

export const DISCLOSURE_STAGES = ['TEASER', 'NDA', 'LOI'] as const;
export type DisclosureStage = (typeof DISCLOSURE_STAGES)[number];

export const DISCLOSURE_STAGE_RANK = { TEASER: 0, NDA: 1, LOI: 2 } as const satisfies Record<DisclosureStage, number>;

export function stageAtLeast(stage: DisclosureStage, required: DisclosureStage): boolean {
  return DISCLOSURE_STAGE_RANK[stage] >= DISCLOSURE_STAGE_RANK[required];
}

/** What the stage is derived from: existing records, never typed. */
export interface StageFacts {
  /** The bid's NDA acceptance (seller-led), or the seller-recorded NDA (buyer-led). */
  readonly ndaAt: Date | null;
  /** A letter of intent countersigned by both sides. */
  readonly loiCountersignedAt: Date | null;
  /** Its exclusivity end; past it the stage falls back to NDA. */
  readonly exclusivityEndsAt: Date | null;
  readonly now: Date;
}

export function disclosureStage(facts: StageFacts): DisclosureStage {
  const exclusive = facts.loiCountersignedAt !== null && facts.loiCountersignedAt <= facts.now && (facts.exclusivityEndsAt === null || facts.exclusivityEndsAt > facts.now);
  if (exclusive) return 'LOI';
  if (facts.ndaAt !== null && facts.ndaAt <= facts.now) return 'NDA';
  // A countersigned letter implies an NDA was in place; once exclusivity lapses the buyer keeps NDA detail.
  if (facts.loiCountersignedAt !== null && facts.loiCountersignedAt <= facts.now) return 'NDA';
  return 'TEASER';
}

/** A seller release: names and detail for everyone on the buyer side, or for the clean team only (slice 5). */
export const RELEASE_AUDIENCES = ['BUYER', 'CLEAN_TEAM'] as const;
export type ReleaseAudience = (typeof RELEASE_AUDIENCES)[number];

export type ReleaseScope = { readonly kind: 'ALL' } | { readonly kind: 'RECORDS'; readonly recordIds: readonly string[] };

export interface DisclosureRelease {
  readonly audience: ReleaseAudience;
  readonly scope: ReleaseScope;
  readonly withdrawnAt: Date | null;
}

/** Released names count only at LOI: nothing is released by the stage alone, and a release before LOI waits. */
export function isNameReleased(stage: DisclosureStage, recordId: string, releases: readonly DisclosureRelease[], audience: ReleaseAudience = 'BUYER'): boolean {
  if (stage !== 'LOI') return false;
  return releases.some(
    (release) => release.withdrawnAt === null && release.audience === audience && (release.scope.kind === 'ALL' || release.scope.recordIds.includes(recordId)),
  );
}

export * from './clean-team';
export * from './confirmations';

/** Spreadsheet-style letters: A…Z, AA, AB… */
export function pseudonymLetter(index: number): string {
  if (!Number.isInteger(index) || index < 0) throw new Error('Pseudonym index must be a non-negative integer');
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/**
 * Stable pseudonyms per pact and counterparty: letters already given keep their letter; new records
 * take the next letters in size order (largest first) at first disclosure. `key` is an opaque per-pact
 * HMAC of the record's id, so the map never holds the provider's own ids.
 */
export function assignPseudonyms(existing: ReadonlyMap<string, string>, records: readonly { readonly key: string; readonly size: string }[]): Map<string, string> {
  const map = new Map(existing);
  const used = new Set(map.values());
  const fresh = records
    .filter((record) => !map.has(record.key))
    .sort((a, b) => compareDecimalStrings(b.size, a.size) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  let next = 0;
  for (const record of fresh) {
    while (used.has(pseudonymLetter(next))) next += 1;
    const letter = pseudonymLetter(next);
    map.set(record.key, letter);
    used.add(letter);
  }
  return map;
}

/** Account and routing numbers never travel in full: the last four characters at most. */
export function maskAccountNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const visible = value.replaceAll(/[^0-9A-Za-z]/g, '').slice(-4);
  return visible ? `••••${visible}` : null;
}

function compareDecimalStrings(a: string, b: string): number {
  const [ai = '0', af = ''] = a.replace(/^-/, '').split('.');
  const [bi = '0', bf = ''] = b.replace(/^-/, '').split('.');
  const an = a.startsWith('-');
  const bn = b.startsWith('-');
  if (an !== bn) return an ? -1 : 1;
  const sign = an ? -1 : 1;
  const ai2 = ai.replace(/^0+(?=\d)/, '');
  const bi2 = bi.replace(/^0+(?=\d)/, '');
  if (ai2.length !== bi2.length) return sign * (ai2.length - bi2.length);
  if (ai2 !== bi2) return sign * (ai2 < bi2 ? -1 : 1);
  const width = Math.max(af.length, bf.length);
  const afp = af.padEnd(width, '0');
  const bfp = bf.padEnd(width, '0');
  return afp === bfp ? 0 : sign * (afp < bfp ? -1 : 1);
}
