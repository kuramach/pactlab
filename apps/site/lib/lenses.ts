import { PACKS, PACK_LENSES, type PackLensDefinition } from '@pactlab/domain';

/**
 * The pack lenses the site describes (T-261, ADR 0083). The registry holds a lens only once the task that builds it has
 * merged (each pack task adds its own entry), so every available lens is named on its industry page, with no list to keep
 * by hand. A hand-kept list broke main whenever a pack task merged before its line was added (T-217, 2026-12-06).
 * The words are the registry's own introduction, never copied.
 */

/** The landed lenses of the pack behind an industry page (its slug), in registry order. */
export function landedLensesFor(industrySlug: string): PackLensDefinition[] {
  const pack = Object.values(PACKS).find((entry) => entry.slug === industrySlug);
  if (!pack) return [];
  return Object.values(PACK_LENSES).filter((lens) => lens.companyType === pack.id && lens.available);
}
